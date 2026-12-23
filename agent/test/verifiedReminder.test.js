const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "karvix-reminder-"));
const disk = path.join(dir, "reminders.json");
const electron = require.resolve("electron");
require.cache[electron] = { id: electron, filename: electron, loaded: true, exports: {
  app: { getPath: () => dir, getVersion: () => "1.0.0" },
  ipcMain: { on() {} },
} };
const Store = require("electron-store");
const { setReminderTool } = require("../dist/main/tools/setReminder.js");
const { listPending } = require("../dist/main/reminders/reminderStore.js");
const args = { text: "読み直す ☕", delayMinutes: 20 };
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
test.beforeEach(() => fs.writeFileSync(disk, '{"reminders":[]}'));

test("persist and verify two identical requests as separate scheduler entries", async t => {
  t.mock.method(Date, "now", () => 1000);
  for (let i = 0; i < 2; i++) {
    const result = await setReminderTool.execute(args);
    assert.equal(result.ok, true);
    assert.deepEqual(result.data, { reminderVerified: true });
  }
  const pending = listPending();
  assert.equal(pending.length, 2);
  assert.notEqual(pending[0].id, pending[1].id);
  assert.deepEqual(JSON.parse(fs.readFileSync(disk, "utf8")).reminders, pending);
  for (const entry of pending) assert.deepEqual([entry.text, entry.fireAt], [args.text, 1201000]);
});

for (const fault of ["dropped", "time", "text", "id", "duplicate", "fired", "io"]) {
  test("reports uncertainty after " + fault, async t => {
    const set = Store.prototype.set;
    await setReminderTool.execute(args);
    t.mock.method(Store.prototype, "set", function (key, rows) {
      if (fault === "io") throw Error("private detail");
      if (fault === "dropped") return;
      const actual = rows.at(-1);
      if (fault === "duplicate") rows.push({ ...actual });
      else if (fault === "fired") actual.firedAt = 1;
      else if (fault === "time") actual.fireAt++;
      else if (fault === "text") actual.text += " changed";
      else actual.id = "other";
      set.call(this, key, rows);
    });
    assert.deepEqual(await setReminderTool.execute(args), {
      ok: false, message: "I couldn't confirm the reminder was saved. Please check before trying again.",
    });
  });
}
