/**
 * End-to-end test against a real OpenCode CLI (skipped when the binary is absent).
 *
 * It exercises exactly the flow the extension uses in "dedicated" mode:
 *   spawn `opencode serve` in a temp dir  ->  parse url+password from stdout
 *   ->  create a session for that directory over the HTTP API
 *   ->  build the webview iframe URL and verify the web UI serves it (HTTP 200, HTML)
 *   ->  verify the auth token actually authenticates (and that no token => 401-ish redirect page)
 */

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { OpencodeApi } from "../src/api";
import { webviewHtml } from "../src/html";
import { pickSession } from "../src/parsers";
import { NodeRunner } from "../src/runner";
import { ServerManager } from "../src/server";
import { originOf, serverKey, sessionUrl } from "../src/urls";

const here = path.dirname(fileURLToPath(import.meta.url));

/** Resolves a usable OpenCode v2 CLI; undefined when missing or a v1 binary. */
function opencodeBinary(): string | undefined {
  for (const candidate of [process.env.OPENCODE_BIN, "opencode"]) {
    if (!candidate) continue;
    try {
      const version = execFileSync(candidate, ["--version"], { timeout: 10000 }).toString();
      // v1 CLIs have a different `serve` contract; the panel targets v2
      if (/v?2\./.test(version)) return candidate;
    } catch {
      /* not usable */
    }
  }
  return undefined;
}

const binary = opencodeBinary();

test(
  "dedicated server + API + deep link round trip",
  { skip: binary ? false : "opencode v2 CLI not available", timeout: 60000 },
  async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oc-panel-it-"));
    fs.writeFileSync(path.join(dir, "hello.txt"), "hi\n");
    // project-scoped MCP server (v2 layout: mcp.servers.*) to prove the panel's
    // server picks up local MCP config exactly like the TUI/desktop app does
    fs.writeFileSync(
      path.join(dir, "opencode.json"),
      JSON.stringify(
        {
          mcp: {
            servers: {
              it_echo: {
                type: "local",
                command: ["python3", path.join(here, "fixtures", "mcp_echo_server.py")],
                enabled: true,
              },
            },
          },
        },
        null,
        2,
      ),
    );
    let createdSessionId: string | undefined;

    const manager = new ServerManager({
      runner: new NodeRunner(),
      readText: () => undefined,
      env: process.env,
      homeDir: os.homedir(),
      log: () => {},
      dedicatedTimeoutMs: 30000,
    });

    let server: Awaited<ReturnType<ServerManager["ensure"]>> | undefined;
    let api: OpencodeApi | undefined;

    try {
      server = await manager.ensure({ workspaceDir: dir, mode: "dedicated", executable: binary!, dedicatedPort: 0 });
      assert.match(server.url, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
      assert.equal(server.kind, "dedicated");
      assert.ok(server.password.length > 8);

      api = new OpencodeApi(server.url, server.password);
      assert.equal(await api.healthy(), true);

      // no session for this fresh dir yet
      assert.equal(pickSession(await api.listSessions(), dir), undefined);

      const session = await api.createSession(dir);
      createdSessionId = session.id;
      assert.equal(session.location?.directory, dir);

      // and now the picker finds it
      const sessions = await api.listSessions();
      assert.equal(pickSession(sessions, dir)?.id, session.id);

      // MCP servers from the project config connect lazily once a session exists:
      // this is the same server-side lifecycle the panel relies on
      let mcp: { name: string; status: { status: string } }[] = [];
      for (let i = 0; i < 30; i++) {
        mcp = await api.mcpStatus();
        if (mcp.some((m) => m.name === "it_echo" && m.status.status === "connected")) break;
        await new Promise((r) => setTimeout(r, 500));
      }
      assert.equal(mcp.find((m) => m.name === "it_echo")?.status.status, "connected");

      // wrong credentials are rejected
      const bad = new OpencodeApi(server.url, "wrong-password");
      assert.equal(await bad.healthy(), false);

      // the exact URL the webview iframe loads must serve the app, authenticated
      const iframeSrc = sessionUrl(server.url, session.id, server.password);
      const res = await fetch(iframeSrc);
      assert.equal(res.status, 200);
      assert.match(res.headers.get("content-type") ?? "", /text\/html/);
      const html = await res.text();
      assert.match(html, /<title data-sm>OpenCode<\/title>|<title>OpenCode<\/title>/);

      // the session route key matches what the web UI computes for this origin
      assert.ok(iframeSrc.includes(`/server/${serverKey(originOf(server.url))}/session/${session.id}`));

      // the webview document references exactly that URL and locks the CSP to its origin
      const webview = webviewHtml(iframeSrc, "it");
      assert.ok(webview.includes(iframeSrc));
      assert.ok(webview.includes(`frame-src ${originOf(server.url)};`));
    } finally {
      // the session store is global: remove what the test created
      if (api && createdSessionId) {
        await api.deleteSession(createdSessionId).catch(() => {});
      }
      manager.dispose();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
);
