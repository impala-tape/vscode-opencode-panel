/**
 * Process runner backed by node:child_process. Kept separate from the VS Code
 * glue so tests (and the integration suite) can drive the real CLI.
 */

import { spawn, execFile } from "node:child_process";
import type { Runner, SpawnedProcess } from "./server";

export class NodeRunner implements Runner {
  exec(file: string, args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
    return new Promise((resolve, reject) => {
      execFile(file, args, { timeout: 20000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
        if (error && (error as NodeJS.ErrnoException).code === "ENOENT") {
          reject(error);
          return;
        }
        resolve({ code: error ? 1 : 0, stdout: stdout ?? "", stderr: stderr ?? "" });
      });
    });
  }

  spawn(file: string, args: string[], opts: { cwd: string }): SpawnedProcess {
    const child = spawn(file, args, { cwd: opts.cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    return {
      onStdoutLine(listener) {
        let buffer = "";
        child.stdout?.on("data", (chunk: Buffer) => {
          buffer += chunk.toString();
          let index = buffer.indexOf("\n");
          while (index >= 0) {
            listener(buffer.slice(0, index));
            buffer = buffer.slice(index + 1);
            index = buffer.indexOf("\n");
          }
        });
      },
      onExit(listener) {
        child.on("exit", (code) => listener(code, stderr));
        child.on("error", (err) => listener(null, `${stderr}\n${err.message}`));
      },
      kill() {
        if (!child.killed) child.kill();
      },
    };
  }
}
