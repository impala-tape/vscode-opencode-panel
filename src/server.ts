/**
 * Finds or starts an OpenCode v2 server and reports how to authenticate to it.
 *
 * Two kinds of server are supported:
 *  - "service":   the shared background service (`opencode service start`), the same
 *                 one the desktop app and the TUI connect to. Sessions created here
 *                 are immediately visible everywhere else.
 *  - "dedicated": a private `opencode serve` child process rooted at the workspace
 *                 folder; it dies with the VS Code window.
 *
 * The extension never patches or wraps OpenCode itself: it only runs the installed
 * CLI and speaks its public HTTP API, so OpenCode updates cannot break the contract
 * any more than they break the TUI.
 */

import {
  parsePairPath,
  parseServePassword,
  parseServeUrl,
  parseServicePassword,
  parseServiceStatus,
  resolveConfigDir,
} from "./parsers";
import { normalizeServerUrl } from "./urls";

export type ServerMode = "auto" | "service" | "dedicated";

export interface ServerInfo {
  /** e.g. http://127.0.0.1:49374 — no trailing slash */
  url: string;
  /** server password used for Basic auth / auth_token */
  password: string;
  kind: "service" | "dedicated";
}

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface SpawnedProcess {
  onStdoutLine(listener: (line: string) => void): void;
  onExit(listener: (code: number | null, stderr: string) => void): void;
  kill(): void;
}

export interface Runner {
  exec(file: string, args: string[]): Promise<ExecResult>;
  spawn(file: string, args: string[], opts: { cwd: string }): SpawnedProcess;
}

export interface ServerManagerDeps {
  runner: Runner;
  /** read a text file; undefined when missing/unreadable */
  readText(path: string): string | undefined;
  env: Record<string, string | undefined>;
  homeDir: string;
  log(message: string): void;
  fetchImpl?: (url: string) => Promise<Response>;
  /** ms to wait for a dedicated server to print its listening line */
  dedicatedTimeoutMs?: number;
}

export interface EnsureOptions {
  workspaceDir: string;
  mode: ServerMode;
  executable: string;
  dedicatedPort: number;
}

export class ServerManager {
  private dedicated: { proc: SpawnedProcess; info: ServerInfo } | undefined;

  constructor(private readonly deps: ServerManagerDeps) {}

  /** Resolves a server for the workspace according to `mode`. */
  async ensure(opts: EnsureOptions): Promise<ServerInfo> {
    if (opts.mode !== "dedicated") {
      const service = await this.serviceInfo(opts);
      if (service) return service;
      if (opts.mode === "service") {
        throw new Error("The OpenCode background service is not running and could not be started.");
      }
    }
    if (this.dedicated) return this.dedicated.info;
    return this.startDedicated(opts);
  }

  /** Stops a dedicated server started by this manager (no-op for the shared service). */
  dispose(): void {
    if (this.dedicated) {
      this.deps.log("stopping dedicated OpenCode server");
      this.dedicated.proc.kill();
      this.dedicated = undefined;
    }
  }

  /** Restarts the server this window relies on, then returns the new info. */
  async restart(opts: EnsureOptions): Promise<ServerInfo> {
    if (this.dedicated) {
      this.dedicated.proc.kill();
      this.dedicated = undefined;
      return this.startDedicated(opts);
    }
    if (opts.mode !== "dedicated") {
      await this.deps.runner.exec(opts.executable, ["service", "restart"]);
      const service = await this.serviceInfo(opts);
      if (service) return service;
    }
    return this.ensure(opts);
  }

  /** Status probe; in "service" mode also tries to start the service once. */
  private async serviceInfo(opts: EnsureOptions): Promise<ServerInfo | undefined> {
    let url = await this.serviceStatus(opts.executable);
    if (!url && opts.mode === "service") {
      this.deps.log("starting OpenCode background service");
      await this.deps.runner.exec(opts.executable, ["service", "start"]);
      url = await this.serviceStatus(opts.executable);
    }
    if (!url) return undefined;

    const password = await this.servicePassword(url, opts.executable);
    if (!password) {
      this.deps.log("service is running but no password could be resolved");
      return undefined;
    }
    return { url: normalizeServerUrl(url), password, kind: "service" };
  }

  private async serviceStatus(executable: string): Promise<string | undefined> {
    try {
      const status = await this.deps.runner.exec(executable, ["service", "status"]);
      return parseServiceStatus(status.stdout) ?? parseServiceStatus(status.stderr);
    } catch {
      return undefined;
    }
  }

  /** `<configDir>/service.json` first; a one-time pairing link as a fallback. */
  private async servicePassword(url: string, executable: string): Promise<string | undefined> {
    const configDir = resolveConfigDir(this.deps.env, this.deps.homeDir);
    const raw = this.deps.readText(`${configDir.replace(/\/+$/, "")}/service.json`);
    if (raw) {
      const password = parseServicePassword(raw);
      if (password) return password;
    }
    return this.pairToken(url, executable);
  }

  /** Exchanges a one-time `opencode pair` link for a long-lived token. */
  async pairToken(url: string, executable: string): Promise<string | undefined> {
    try {
      const pair = await this.deps.runner.exec(executable, ["pair"]);
      const path = parsePairPath(pair.stdout);
      if (!path) return undefined;
      const fetchImpl = this.deps.fetchImpl ?? fetch;
      const res = await fetchImpl(`${normalizeServerUrl(url)}${path}`);
      if (!res.ok) return undefined;
      const body = (await res.json()) as { token?: string };
      return body.token;
    } catch {
      return undefined;
    }
  }

  private startDedicated(opts: EnsureOptions): Promise<ServerInfo> {
    const timeoutMs = this.deps.dedicatedTimeoutMs ?? 20000;
    return new Promise<ServerInfo>((resolve, reject) => {
      const proc = this.deps.runner.spawn(opts.executable, ["serve", "--port", String(opts.dedicatedPort)], {
        cwd: opts.workspaceDir,
      });
      let url: string | undefined;
      let password: string | undefined;
      let stderr = "";
      let settled = false;

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        proc.kill();
        reject(new Error(`Timed out waiting for \`opencode serve\` in ${opts.workspaceDir}. ${stderr}`.trim()));
      }, timeoutMs);

      const finish = (): void => {
        if (settled || !url || !password) return;
        settled = true;
        clearTimeout(timer);
        const info: ServerInfo = { url: normalizeServerUrl(url), password, kind: "dedicated" };
        this.dedicated = { proc, info };
        proc.onExit((code, err) => {
          if (this.dedicated?.proc === proc) {
            this.deps.log(`dedicated OpenCode server exited (code ${code}): ${err.trim()}`);
            this.dedicated = undefined;
          }
        });
        resolve(info);
      };

      proc.onStdoutLine((line) => {
        url = url ?? parseServeUrl(line);
        password = password ?? parseServePassword(line);
        finish();
      });
      proc.onExit((code, err) => {
        stderr = err;
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error(`\`opencode serve\` exited early (code ${code}): ${err.trim() || "no output"}`));
      });
    });
  }
}
