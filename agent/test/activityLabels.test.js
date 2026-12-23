const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { TOOL_NAMES } = require("../dist/shared/toolContract.js");

// Every action name the server can put in Activity needs a label in every language. Without this
// guard a new tool would silently show as "Other action". Server side: server/src/tasks/activity.ts.
const source = readFileSync("src/renderer/i18n/activityCopy.ts", "utf8");
const keys = [...source.match(/const actionKeys = \[([\s\S]*?)\] as const/)[1].matchAll(/"([a-z_]+)"/g)].map(m => m[1]);

test("Activity labels cover every tool name, the server-only actions and the fallback", () => {
  assert.deepEqual(keys, [...TOOL_NAMES, "remember_preference", "pc_task", "computer_use_task", "other"]);
});

test("every language has one label per action", () => {
  const block = source.match(/const actionLabels[^=]*= \{([\s\S]*?)\n\};/)[1];
  const languages = [...block.matchAll(/^  ([a-z]{2}): \[([\s\S]*?)\],?$/gm)];
  assert.deepEqual(languages.map(m => m[1]), ["en", "hi", "es", "fr", "de", "it", "pt", "th"]);
  for (const [, language, body] of languages) {
    assert.equal([...body.matchAll(/"[^"]+"/g)].length, keys.length, language);
  }
});
