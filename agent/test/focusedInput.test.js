const test = require("node:test");
const assert = require("node:assert/strict");
const a11y = require("../dist/main/agent/a11y/provider.js");
const { typeIntoFocused } = require("../dist/main/agent/ui.js");

const editor = { path: "1.0", title: "Practice notes - Editor", app: "Editor", active: true };
const field = { path: "1.0.3", name: "Notes", role: "text" };

function helper(t, windows, element = field) {
  const requests = [];
  t.mock.method(a11y, "runA11y", async (request) => {
    requests.push(request);
    if (request.cmd === "windows") return { ok: true, windows };
    if (request.cmd === "focused_editable") return { ok: true, element };
    return { ok: true };
  });
  return requests;
}

test("accessibility typing binds the edit to the focused intended frame", async (t) => {
  const requests = helper(t, [editor]);
  assert.equal((await typeIntoFocused("A note", "Practice notes")).ok, true);
  assert.deepEqual(requests.map(({ cmd }) => cmd), ["windows", "focused_editable", "act"]);
  assert.equal(requests[1].frame_path, editor.path);
  assert.equal(requests[2].frame_path, editor.path);
  assert.equal(requests[2].path, field.path);
  assert.equal(requests[2].text, "A note");
});

test("accessibility typing refuses mismatched, ambiguous, terminal and permission windows", async (t) => {
  const other = { path: "2.0", title: "Other", app: "Other", active: true };
  for (const windows of [
    [other], [editor, other], [],
    [{ ...editor, app: "gnome-terminal" }],
    [{ ...editor, app: "xdg-desktop-portal-gnome" }],
  ]) {
    await t.test(JSON.stringify(windows), async (subtest) => {
      const requests = helper(subtest, windows);
      assert.equal((await typeIntoFocused("A note", "Practice notes")).ok, false);
      assert.deepEqual(requests.map(({ cmd }) => cmd), ["windows"]);
    });
  }
});

test("accessibility typing refuses an editable field outside the verified frame", async (t) => {
  const requests = helper(t, [editor], { ...field, path: "2.0.3" });
  assert.equal((await typeIntoFocused("A note", "Practice notes")).ok, false);
  assert.deepEqual(requests.map(({ cmd }) => cmd), ["windows", "focused_editable"]);
});
