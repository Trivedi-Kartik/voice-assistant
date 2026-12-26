const test = require("node:test");
const assert = require("node:assert");
const { isDeviceTakenResponse } = require("../dist/main/auth/deviceConflict.js");

// A shared PC keeps one device id; when another account used it, the server refuses (409). The app must then get a fresh
// id and retry, instead of showing the user a raw error (found 2026-12-12 with the real frontend test).
test("a 409 device_belongs_to_another_account is a device conflict", () => {
  assert.strictEqual(isDeviceTakenResponse(409, { error: "device_belongs_to_another_account" }), true);
});

test("other errors and successes are not device conflicts", () => {
  assert.strictEqual(isDeviceTakenResponse(401, { error: "invalid_credentials" }), false);
  assert.strictEqual(isDeviceTakenResponse(409, { error: "something_else" }), false);
  assert.strictEqual(isDeviceTakenResponse(200, {}), false);
  assert.strictEqual(isDeviceTakenResponse(409, null), false);
});
