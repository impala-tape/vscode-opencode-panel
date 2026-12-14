/**
 * Minimal typed client for the OpenCode v2 HTTP API (the same API the web UI uses).
 */

import type { SessionLike } from "./parsers";

export interface SessionSummary extends SessionLike {
  projectID?: string;
  title?: string;
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export class OpencodeApi {
  constructor(
    readonly baseUrl: string,
    private readonly password: string,
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  private headers(): Record<string, string> {
    return {
      Authorization: `Basic ${Buffer.from(`opencode:${this.password}`, "utf8").toString("base64")}`,
      "Content-Type": "application/json",
    };
  }

  private url(path: string): string {
    return `${this.baseUrl.replace(/\/+$/, "")}${path}`;
  }

  /** Cheap authenticated probe used to validate credentials. */
  async healthy(): Promise<boolean> {
    try {
      const res = await this.fetchImpl(this.url("/api/info"), { headers: this.headers() });
      return res.ok;
    } catch {
      return false;
    }
  }

  /** Root sessions, most recently updated first (same shape the web UI requests). */
  async listSessions(limit = 100): Promise<SessionSummary[]> {
    const res = await this.fetchImpl(this.url(`/api/session?limit=${limit}&order=desc&parentID=null`), {
      headers: this.headers(),
    });
    if (!res.ok) throw new Error(`OpenCode API /api/session failed: ${res.status}`);
    const body = (await res.json()) as { data?: SessionSummary[] };
    return body.data ?? [];
  }

  /** Creates an empty session rooted at `directory`. */
  async createSession(directory: string): Promise<SessionSummary> {
    const res = await this.fetchImpl(this.url("/api/session"), {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ location: { directory } }),
    });
    if (!res.ok) throw new Error(`OpenCode API POST /api/session failed: ${res.status}`);
    const body = (await res.json()) as { data?: SessionSummary };
    if (!body.data) throw new Error("OpenCode API POST /api/session returned no session");
    return body.data;
  }

  /** MCP server statuses for the server's default directory (populated per session). */
  async mcpStatus(): Promise<{ name: string; status: { status: string } }[]> {
    const res = await this.fetchImpl(this.url("/api/mcp"), { headers: this.headers() });
    if (!res.ok) throw new Error(`OpenCode API /api/mcp failed: ${res.status}`);
    const body = (await res.json()) as { data?: { name: string; status: { status: string } }[] };
    return body.data ?? [];
  }

  /** Deletes a session (used to keep tests from leaking into the session store). */
  async deleteSession(id: string): Promise<void> {
    const res = await this.fetchImpl(this.url(`/api/session/${encodeURIComponent(id)}`), {
      method: "DELETE",
      headers: this.headers(),
    });
    if (!res.ok && res.status !== 404) throw new Error(`OpenCode API DELETE /api/session failed: ${res.status}`);
  }
}
