import test from "node:test";
import assert from "node:assert/strict";
import { authToken, baseName, homeUrl, normalizeDirectory, normalizeServerUrl, originOf, serverKey, sessionUrl, withAuthToken } from "../src/urls";

test("serverKey is unpadded base64url of the server origin", () => {
  // value observed from the real web UI route /server/<key>/session/<id>
  assert.equal(serverKey("http://127.0.0.1:41999"), "aHR0cDovLzEyNy4wLjAuMTo0MTk5OQ");
  assert.equal(serverKey("http://127.0.0.1:41999/"), "aHR0cDovLzEyNy4wLjAuMTo0MTk5OQ");
  // url-safe alphabet, no padding
  const key = serverKey("https://example.com:8080");
  assert.match(key, /^[A-Za-z0-9_-]+$/);
  assert.equal(key.endsWith("="), false);
});

test("authToken is standard base64 of opencode:<password>", () => {
  assert.equal(authToken("secret"), Buffer.from("opencode:secret").toString("base64"));
  assert.equal(authToken("secret"), "b3BlbmNvZGU6c2VjcmV0");
});

test("withAuthToken adds and replaces the token", () => {
  const once = withAuthToken("http://127.0.0.1:1234/", "pw");
  assert.equal(once, `http://127.0.0.1:1234/?auth_token=${encodeURIComponent(authToken("pw"))}`);
  const twice = withAuthToken(once, "pw2");
  const url = new URL(twice);
  assert.equal(url.searchParams.get("auth_token"), authToken("pw2"));
  assert.equal(url.searchParams.getAll("auth_token").length, 1);
});

test("sessionUrl builds the web UI deep link", () => {
  const url = sessionUrl("http://127.0.0.1:41999", "ses_123", "pw");
  assert.equal(
    url,
    `http://127.0.0.1:41999/server/aHR0cDovLzEyNy4wLjAuMTo0MTk5OQ/session/ses_123?auth_token=${encodeURIComponent(authToken("pw"))}`,
  );
});

test("homeUrl points at the app root with a token", () => {
  const url = homeUrl("http://127.0.0.1:41999/", "pw");
  assert.equal(url, `http://127.0.0.1:41999/?auth_token=${encodeURIComponent(authToken("pw"))}`);
});

test("normalize helpers", () => {
  assert.equal(normalizeDirectory("/a/b/"), "/a/b");
  assert.equal(normalizeDirectory("/"), "/");
  assert.equal(normalizeDirectory("/a//"), "/a");
  assert.equal(normalizeDirectory("C:\\ws\\"), "C:\\ws");
  assert.equal(normalizeServerUrl("http://x:1//"), "http://x:1");
  assert.equal(originOf("http://127.0.0.1:41999/server/abc/session/x?y=1"), "http://127.0.0.1:41999");
});

test("baseName tolerates POSIX and Windows separators", () => {
  assert.equal(baseName("/home/u/proj"), "proj");
  assert.equal(baseName("/home/u/proj/"), "proj");
  assert.equal(baseName("C:\\Users\\u\\proj"), "proj");
  assert.equal(baseName("C:\\Users\\u\\proj\\"), "proj");
  assert.equal(baseName("/"), "/");
});
