import test from "node:test";
import assert from "node:assert/strict";
import {
  parsePairPath,
  parseServePassword,
  parseServeUrl,
  parseServicePassword,
  parseServiceStatus,
  pickSession,
  resolveConfigDir,
} from "../src/parsers";

test("parseServiceStatus finds the URL line", () => {
  assert.equal(parseServiceStatus("http://127.0.0.1:49374\n"), "http://127.0.0.1:49374");
  assert.equal(parseServiceStatus("some warning\nhttp://localhost:4096\n"), "http://localhost:4096");
  assert.equal(parseServiceStatus("service is not running\n"), undefined);
  assert.equal(parseServiceStatus(""), undefined);
});

test("parseServeUrl / parseServePassword read `opencode serve` stdout", () => {
  assert.equal(parseServeUrl("server listening on http://127.0.0.1:41999"), "http://127.0.0.1:41999");
  assert.equal(parseServeUrl("noise"), undefined);
  assert.equal(parseServePassword("server password EkyAV8a8tB5Swncs"), "EkyAV8a8tB5Swncs");
  assert.equal(parseServePassword("noise"), undefined);
});

test("parsePairPath extracts the one-time connect path", () => {
  const stdout = `Open a link to connect. Links work once and expire in 5 minutes.\n\n  http://127.0.0.1:49374/auth/connect/d3wkTzC-xz0UtIprwyUh9Q\n`;
  assert.equal(parsePairPath(stdout), "/auth/connect/d3wkTzC-xz0UtIprwyUh9Q");
  assert.equal(parsePairPath("nothing"), undefined);
});

test("resolveConfigDir honors OPENCODE_CONFIG_DIR and XDG_CONFIG_HOME", () => {
  assert.equal(resolveConfigDir({ OPENCODE_CONFIG_DIR: "/custom/opencode" }, "/home/u"), "/custom/opencode");
  assert.equal(resolveConfigDir({ XDG_CONFIG_HOME: "/home/u/.config" }, "/home/u"), "/home/u/.config/opencode");
  assert.equal(resolveConfigDir({}, "/home/u"), "/home/u/.config/opencode");
  assert.equal(resolveConfigDir({}, "/home/u/"), "/home/u/.config/opencode");
});

test("parseServicePassword reads service.json and tolerates garbage", () => {
  assert.equal(parseServicePassword(`{"password":"abc"}`), "abc");
  assert.equal(parseServicePassword(`{}`), undefined);
  assert.equal(parseServicePassword(`not json`), undefined);
  assert.equal(parseServicePassword(`{"password":""}`), undefined);
});

test("pickSession selects the newest session of the exact directory", () => {
  const sessions = [
    { id: "old", location: { directory: "/ws" }, time: { created: 1, updated: 1 } },
    { id: "other", location: { directory: "/ws2" }, time: { created: 9, updated: 9 } },
    { id: "new", location: { directory: "/ws/" }, time: { created: 5, updated: 7 } },
    { id: "noloc", time: { created: 99, updated: 99 } },
  ];
  assert.equal(pickSession(sessions, "/ws")?.id, "new");
  assert.equal(pickSession(sessions, "/ws/")?.id, "new");
  assert.equal(pickSession(sessions, "/nope"), undefined);
});

test("pickSession breaks ties by creation time", () => {
  const sessions = [
    { id: "a", location: { directory: "/ws" }, time: { created: 2, updated: 5 } },
    { id: "b", location: { directory: "/ws" }, time: { created: 3, updated: 5 } },
  ];
  assert.equal(pickSession(sessions, "/ws")?.id, "b");
});
