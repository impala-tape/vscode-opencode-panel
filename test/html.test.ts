import test from "node:test";
import assert from "node:assert/strict";
import { webviewHtml } from "../src/html";

test("webviewHtml embeds the iframe with a locked-down CSP", () => {
  const src = "http://127.0.0.1:41999/server/abc/session/ses_1?auth_token=xxx%3D";
  const html = webviewHtml(src, "My Project");
  assert.match(html, /<iframe src="http:\/\/127\.0\.0\.1:41999\/server\/abc\/session\/ses_1\?auth_token=xxx%3D"/);
  assert.match(html, /frame-src http:\/\/127\.0\.0\.1:41999;/);
  assert.match(html, /default-src 'none'/);
  assert.match(html, /title="My Project"/);
  // no scripts in the parent document at all
  assert.equal(html.includes("<script"), false);
});

test("webviewHtml escapes hostile attributes", () => {
  const html = webviewHtml('http://127.0.0.1:1/" onload="alert(1)', 'a"b<c>');
  assert.equal(html.includes('onload="alert'), false);
  assert.match(html, /title="a&quot;b&lt;c&gt;"/);
});
