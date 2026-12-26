const test = require("node:test");
const assert = require("node:assert/strict");
const {renderIcon} = require("../scripts/render-icon");

test("launcher and tray use the in-app Karvix mark", async () => {
  const icon = await renderIcon();
  assert.ok(icon.matches, "Run node scripts/render-icon.js after changing KarvixMark");
  assert.ok(icon.transparent);
});
