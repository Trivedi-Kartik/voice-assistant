const test = require("node:test");
const assert = require("node:assert");
const { clientFeatures, normalizeBeta } = require("../dist/main/agent/pcAgentBeta.js");

// docs/plans/2026-12-12-restore-computer-use-default.md: the beta is on by default since 2026-12-24 (owner: most users never open Settings), and "assistant_audio"
// must be sent with every client_hello (the server sets supportsServerAudio from it on each hello).
test("beta off: local speech retains the screen-denial signal", () => {
  assert.deepStrictEqual(clientFeatures(false), ["assistant_audio", "local_tts"]);
});

test("beta on: pc_agent is announced alongside assistant_audio", () => {
  assert.deepStrictEqual(clientFeatures(true).sort(), ["assistant_audio", "local_tts", "pc_agent", "write_preview"]);
});

test("a setting never chosen is on; switched off or corrupt stays off", () => {
  assert.strictEqual(normalizeBeta(undefined), true);
  assert.strictEqual(normalizeBeta(true), true);
  for (const v of [null, "true", 1, {}, false, "false"]) {
    assert.strictEqual(normalizeBeta(v), false, `value ${JSON.stringify(v)}`);
  }
});

const { screenPermissionOn, clientFeatures: features2 } = require("../dist/main/agent/pcAgentBeta.js");

test("only explicit true grants screen permission", () => {
  for (const value of [undefined, null, false, "false", "true", {}, 1]) {
    assert.strictEqual(screenPermissionOn(value), false);
  }
  assert.strictEqual(screenPermissionOn(true), true);
});

test("hello carries screen_ok only with screen permission", () => {
  assert.ok(features2(false, true).includes("screen_ok"));
  assert.ok(!features2(false, false).includes("screen_ok"));
  assert.deepStrictEqual(features2(false, false), ["assistant_audio", "local_tts"]);
  assert.deepStrictEqual(features2(true, true).sort(), ["assistant_audio", "local_tts", "pc_agent", "screen_ok", "write_preview"]);
});
