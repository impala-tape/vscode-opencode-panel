/**
 * Pure parsers for OpenCode CLI output and config files.
 */

import { normalizeDirectory } from "./urls";

/** `opencode service status` prints the service URL on its own line when running. */
export function parseServiceStatus(stdout: string): string | undefined {
  const match = stdout.match(/^(https?:\/\/\S+)\s*$/m);
  return match ? match[1].replace(/\/+$/, "") : undefined;
}

/** `opencode serve` prints `server listening on http://127.0.0.1:PORT`. */
export function parseServeUrl(line: string): string | undefined {
  const match = line.match(/server listening on (https?:\/\/\S+)/);
  return match ? match[1].replace(/\/+$/, "") : undefined;
}

/** `opencode serve` prints `server password <password>`. */
export function parseServePassword(line: string): string | undefined {
  const match = line.match(/server password (\S+)/);
  return match ? match[1] : undefined;
}

/** `opencode pair` prints a one-time link containing `/auth/connect/<token>`. */
export function parsePairPath(stdout: string): string | undefined {
  const match = stdout.match(/(\/auth\/connect\/[A-Za-z0-9_-]+)/);
  return match ? match[1] : undefined;
}

/**
 * OpenCode config directory: $OPENCODE_CONFIG_DIR, else $XDG_CONFIG_HOME/opencode,
 * else ~/.config/opencode.
 */
export function resolveConfigDir(env: Record<string, string | undefined>, homeDir: string): string {
  if (env.OPENCODE_CONFIG_DIR) return env.OPENCODE_CONFIG_DIR;
  const xdg = env.XDG_CONFIG_HOME;
  if (xdg) return `${xdg.replace(/\/+$/, "")}/opencode`;
  return `${homeDir.replace(/\/+$/, "")}/.config/opencode`;
}

/** Reads the background service password from `<configDir>/service.json`. */
export function parseServicePassword(json: string): string | undefined {
  try {
    const value: unknown = JSON.parse(json);
    if (value && typeof value === "object" && "password" in value) {
      const password = (value as { password?: unknown }).password;
      if (typeof password === "string" && password.length > 0) return password;
    }
  } catch {
    /* corrupt file: fall through to the pairing fallback */
  }
  return undefined;
}

export interface SessionLike {
  id: string;
  location?: { directory?: string } | null;
  time?: { created?: number; updated?: number };
}

/**
 * Picks the most recent session stored for `directory` (exact folder match).
 * `sessions` may be unsorted; ties break by creation time.
 */
export function pickSession(sessions: SessionLike[], directory: string): SessionLike | undefined {
  const want = normalizeDirectory(directory);
  const matches = sessions.filter((s) => {
    const dir = s.location?.directory;
    return typeof dir === "string" && normalizeDirectory(dir) === want;
  });
  matches.sort((a, b) => {
    const au = a.time?.updated ?? a.time?.created ?? 0;
    const bu = b.time?.updated ?? b.time?.created ?? 0;
    if (bu !== au) return bu - au;
    const ac = a.time?.created ?? 0;
    const bc = b.time?.created ?? 0;
    return bc - ac;
  });
  return matches[0];
}
