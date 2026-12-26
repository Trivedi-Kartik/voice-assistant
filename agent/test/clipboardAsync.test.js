// node:test isolates each test file. Replace Electron before loading either
// module so the test never reads or changes the desktop's real clipboard.
const test = require("node:test");
const assert = require("node:assert/strict");
const clipboard = { readText: test.mock.fn(async () => "  sample  "), writeText: test.mock.fn(async () => {}) };
const electron = require.resolve("electron");
require.cache[electron] = { id: electron, filename: electron, loaded: true, exports: { clipboard } };
const { readClipboardTool } = require("../dist/main/tools/readClipboard.js");
const { SKILLS } = require("../dist/main/agent/skills.js");

test("PC clipboard needs consent before any read, then bounds the resolved text", async () => {
  const action = { name: "clipboard_read", args: {} };
  assert.equal((await SKILLS.clipboard_read(action)).needsConfirmation.kind, "clipboard");
  assert.equal(clipboard.readText.mock.callCount(), 0);
  clipboard.readText.mock.mockImplementationOnce(async () => "x".repeat(20001));
  const result = await SKILLS.clipboard_read({ ...action, confirmed: true });
  assert.equal(result.data.text, "x".repeat(20000));
});

test("regular clipboard tool trims, rejects blank text and truncates the resolved value", async () => {
  assert.equal(readClipboardTool.riskLevel, "medium");
  assert.equal((await readClipboardTool.execute({})).message, "sample");
  clipboard.readText.mock.mockImplementationOnce(async () => "  ");
  assert.equal((await readClipboardTool.execute({})).ok, false);
  clipboard.readText.mock.mockImplementationOnce(async () => "x".repeat(4001));
  assert.equal((await readClipboardTool.execute({})).message, "x".repeat(4000) + "… (truncated)");
});

test("a rejected clipboard write cannot report success", async () => {
  clipboard.writeText.mock.mockImplementationOnce(async () => { throw new Error("fixture denied"); });
  await assert.rejects(SKILLS.clipboard_write({ args: { text: "sample" } }), /fixture denied/);
});
