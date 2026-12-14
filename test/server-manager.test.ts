import test from "node:test";
import assert from "node:assert/strict";
import { ServerManager, type Runner, type SpawnedProcess, type ServerManagerDeps } from "../src/server";

interface FakeProc extends SpawnedProcess {
  emitLine(line: string): void;
  emitExit(code: number | null, stderr: string): void;
  killed: boolean;
  args: string[];
  cwd: string;
}

function fakeProc(args: string[], cwd: string): FakeProc {
  const lineListeners: ((line: string) => void)[] = [];
  const exitListeners: ((code: number | null, stderr: string) => void)[] = [];
  return {
    args,
    cwd,
    killed: false,
    onStdoutLine(listener) {
      lineListeners.push(listener);
    },
    onExit(listener) {
      exitListeners.push(listener);
    },
    emitLine(line) {
      for (const l of lineListeners) l(line);
    },
    emitExit(code, stderr) {
      for (const l of exitListeners) l(code, stderr);
    },
    kill() {
      this.killed = true;
    },
  };
}

interface Harness {
  manager: ServerManager;
  execCalls: { file: string; args: string[] }[];
  spawned: FakeProc[];
  proc: FakeProc | undefined;
}

function harness(opts: {
  serviceStatus?: { code: number; stdout: string; stderr?: string };
  serviceJson?: string;
  pairStdout?: string;
  pairToken?: string;
} = {}): Harness {
  const execCalls: { file: string; args: string[] }[] = [];
  const spawned: FakeProc[] = [];
  const h: Harness = { manager: undefined as never, execCalls, spawned, proc: undefined };

  const runner: Runner = {
    async exec(file, args) {
      execCalls.push({ file, args });
      if (args[0] === "service" && args[1] === "status") {
        const st = opts.serviceStatus;
        return st ? { code: st.code, stdout: st.stdout, stderr: st.stderr ?? "" } : { code: 1, stdout: "service is not running\n", stderr: "" };
      }
      if (args[0] === "service" && args[1] === "start") return { code: 0, stdout: "", stderr: "" };
      if (args[0] === "service" && args[1] === "restart") return { code: 0, stdout: "", stderr: "" };
      if (args[0] === "pair") return { code: 0, stdout: opts.pairStdout ?? "", stderr: "" };
      return { code: 0, stdout: "", stderr: "" };
    },
    spawn(file, args, spawnOpts) {
      const proc = fakeProc(args, spawnOpts.cwd);
      spawned.push(proc);
      h.proc = proc;
      return proc;
    },
  };

  const deps: ServerManagerDeps = {
    runner,
    readText: (path) => (path.endsWith("service.json") ? opts.serviceJson : undefined),
    env: { HOME: "/home/u" },
    homeDir: "/home/u",
    log: () => {},
    fetchImpl: async (url) => {
      if (url.includes("/auth/connect/")) {
        return new Response(JSON.stringify({ token: opts.pairToken ?? "paired-token" }), { status: 200 });
      }
      return new Response("", { status: 404 });
    },
    dedicatedTimeoutMs: 500,
  };
  h.manager = new ServerManager(deps);
  return h;
}

const base = { workspaceDir: "/ws", mode: "auto" as const, executable: "opencode", dedicatedPort: 0 };

test("auto mode reuses a running service with the service.json password", async () => {
  const h = harness({
    serviceStatus: { code: 0, stdout: "http://127.0.0.1:49374\n" },
    serviceJson: `{"password":"svc-pw"}`,
  });
  const info = await h.manager.ensure(base);
  assert.deepEqual(info, { url: "http://127.0.0.1:49374", password: "svc-pw", kind: "service" });
  assert.equal(h.spawned.length, 0);
});

test("auto mode falls back to pairing when service.json is unreadable", async () => {
  const h = harness({
    serviceStatus: { code: 0, stdout: "http://127.0.0.1:49374\n" },
    pairStdout: "  http://127.0.0.1:49374/auth/connect/abc-123\n",
    pairToken: "long-lived",
  });
  const info = await h.manager.ensure(base);
  assert.equal(info.password, "long-lived");
  assert.equal(info.kind, "service");
});

test("auto mode starts a dedicated server when no service runs", async () => {
  const h = harness();
  const pending = h.manager.ensure(base);
  // let the spawn happen
  await new Promise((r) => setImmediate(r));
  assert.equal(h.spawned.length, 1);
  assert.deepEqual(h.proc?.args, ["serve", "--port", "0"]);
  assert.equal(h.proc?.cwd, "/ws");
  h.proc?.emitLine("server listening on http://127.0.0.1:51234");
  h.proc?.emitLine("server password ded-pw");
  const info = await pending;
  assert.deepEqual(info, { url: "http://127.0.0.1:51234", password: "ded-pw", kind: "dedicated" });
  // second ensure reuses the child
  const again = await h.manager.ensure(base);
  assert.equal(again.url, info.url);
  assert.equal(h.spawned.length, 1);
});

test("dedicated server that exits early rejects with stderr", async () => {
  const h = harness();
  const pending = h.manager.ensure({ ...base, mode: "dedicated" });
  await new Promise((r) => setImmediate(r));
  h.proc?.emitExit(1, "boom: port busy");
  await assert.rejects(pending, /boom: port busy/);
});

test("dedicated server that never prints times out and is killed", async () => {
  const h = harness();
  const pending = h.manager.ensure({ ...base, mode: "dedicated" });
  await assert.rejects(pending, /Timed out/);
  assert.equal(h.proc?.killed, true);
});

test("service mode starts the service when it is stopped", async () => {
  const h = harness({
    serviceStatus: { code: 0, stdout: "http://127.0.0.1:49374\n" },
    serviceJson: `{"password":"svc-pw"}`,
  });
  // first status call reports stopped, later ones report running
  let calls = 0;
  const realExec = (h.manager as never as { deps: ServerManagerDeps }).deps.runner.exec;
  (h.manager as never as { deps: ServerManagerDeps }).deps.runner.exec = async (file, args) => {
    if (args[0] === "service" && args[1] === "status") {
      calls += 1;
      if (calls === 1) return { code: 1, stdout: "not running\n", stderr: "" };
    }
    return realExec(file, args);
  };
  const info = await h.manager.ensure({ ...base, mode: "service" });
  assert.equal(info.kind, "service");
  assert.ok(h.execCalls.some((c) => c.args.join(" ") === "service start"));
});

test("service mode without a reachable service throws", async () => {
  const h = harness({ serviceStatus: { code: 1, stdout: "not running\n" } });
  // service start does not help: status still empty
  await assert.rejects(h.manager.ensure({ ...base, mode: "service" }), /background service/);
});

test("dispose kills only the dedicated child", async () => {
  const h = harness();
  const pending = h.manager.ensure({ ...base, mode: "dedicated" });
  await new Promise((r) => setImmediate(r));
  h.proc?.emitLine("server listening on http://127.0.0.1:51234");
  h.proc?.emitLine("server password pw");
  await pending;
  h.manager.dispose();
  assert.equal(h.proc?.killed, true);
  // after dispose a new ensure spawns a fresh child
  const pending2 = h.manager.ensure({ ...base, mode: "dedicated" });
  await new Promise((r) => setImmediate(r));
  assert.equal(h.spawned.length, 2);
  h.proc?.emitLine("server listening on http://127.0.0.1:51235");
  h.proc?.emitLine("server password pw2");
  const info = await pending2;
  assert.equal(info.url, "http://127.0.0.1:51235");
});
