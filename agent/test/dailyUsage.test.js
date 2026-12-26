const test = require("node:test");
const assert = require("node:assert/strict");
const {parseDailyUsage} = require("../dist/shared/dailyUsage.js");

test("daily usage accepts only a valid UTC date and nonnegative counts and strips extra fields", () => {
  const row = {day:"2026-12-19",turnCount:1,groqSttSeconds:2,groqTokensIn:3,groqTokensOut:0};
  assert.deepEqual(parseDailyUsage({...row, userId:"private", text:"secret"}), row);
  for (const invalid of [null, {}, {...row, day:"2026-02-30"}, {...row, turnCount:-1},
    {...row, groqSttSeconds:0.5}, {...row, groqTokensIn:"0"}, {...row, groqTokensOut:undefined}]) {
    assert.throws(() => parseDailyUsage(invalid), /invalid_usage/);
  }
});
