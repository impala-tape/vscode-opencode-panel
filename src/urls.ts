/**
 * Pure URL/token helpers for talking to an OpenCode v2 server and deep-linking
 * its web UI. Everything here is deterministic and unit-tested.
 */

/** Strips a trailing slash (keeps "/" as is) so directory comparisons match. */
export function normalizeDirectory(dir: string): string {
  if (dir.length > 1 && dir.endsWith("/")) return dir.replace(/\/+$/, "") || "/";
  return dir;
}

/** Normalizes a server base url: no trailing slash. */
export function normalizeServerUrl(url: string): string {
  return url.replace(/\/+$/, "");
}

/**
 * The web UI identifies a server connection by a "serverKey" embedded in its
 * session route: `/server/<serverKey>/session/<id>`. The key is the unpadded
 * base64url encoding of the server origin as seen by the browser.
 */
export function serverKey(serverUrl: string): string {
  return Buffer.from(normalizeServerUrl(serverUrl), "utf8").toString("base64url");
}

/**
 * The web UI accepts a one-shot `auth_token` query parameter on first load:
 * standard base64 of `opencode:<password>` (the same value it would put into
 * a Basic auth header).
 */
export function authToken(password: string): string {
  return Buffer.from(`opencode:${password}`, "utf8").toString("base64");
}

/** Appends (or replaces) the auth_token query parameter on a URL. */
export function withAuthToken(url: string, password: string): string {
  const u = new URL(url);
  u.searchParams.set("auth_token", authToken(password));
  return u.toString();
}

/** Deep link to a concrete session of the workspace directory. */
export function sessionUrl(serverUrl: string, sessionId: string, password: string): string {
  const base = normalizeServerUrl(serverUrl);
  return withAuthToken(`${base}/server/${serverKey(base)}/session/${encodeURIComponent(sessionId)}`, password);
}

/** Deep link to the OpenCode home screen (project/session list). */
export function homeUrl(serverUrl: string, password: string): string {
  return withAuthToken(`${normalizeServerUrl(serverUrl)}/`, password);
}

/** Origin (`scheme://host:port`) of a URL — what the iframe will see as its own origin. */
export function originOf(url: string): string {
  const u = new URL(url);
  return `${u.protocol}//${u.host}`;
}
