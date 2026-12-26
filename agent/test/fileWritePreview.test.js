const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");

let home;
const electron = require.resolve("electron");
require.cache[electron] = { id: electron, filename: electron, loaded: true, exports: { app: { getPath: () => home } } };
const { SKILLS } = require("../dist/main/agent/skills.js");
const fw = require("../dist/main/agent/fileWrite.js");
const { previewExcerpt } = require("../dist/main/agent/previewExcerpt.js");
const target = () => path.join(home, "note.txt");
let flag = true;
const write = (content, mode, confirmed, task = "t1", p = "note.txt", writePreview = flag) =>
  SKILLS.file_write({ args: { path: p, content, mode }, confirmed }, task, { writePreview });

test.beforeEach(async () => { home = await fs.mkdtemp(path.join(os.tmpdir(), "preview-check-")); flag = true; });
test.afterEach(async () => { flag = false; fw.clearOverwrite(); await fs.rm(home, { recursive: true, force: true }); });

const absent = () => assert.rejects(fs.stat(target()), { code: "ENOENT" });

test("create with flag asks first, writes nothing, then writes the previewed text on yes", async () => {
  const r = await write("buy milk", "create");
  assert.equal(r.ok, false);
  assert.equal(r.needsConfirmation.kind, "create");
  assert.equal(r.needsConfirmation.target, "~/note.txt");
  assert.deepEqual(r.needsConfirmation.preview, { bytes: 8, excerpt: "buy milk" });
  await absent();
  const done = await write("buy milk", "create", true);
  assert.equal(done.ok, true);
  assert.deepEqual(done.data, { writeVerified: true });
  assert.equal(await fs.readFile(target(), "utf8"), "buy milk");
});

test("create refuses if the path appeared between preview and yes", async () => {
  await write("mine", "create");
  await fs.writeFile(target(), "theirs");
  assert.equal((await write("mine", "create", true)).ok, false);
  assert.equal(await fs.readFile(target(), "utf8"), "theirs");
});

test("create refuses a symlink that appeared after preview", { skip: process.platform === "win32" }, async () => {
  await write("mine", "create");
  await fs.symlink(path.join(home, "elsewhere"), target());
  assert.equal((await write("mine", "create", true)).ok, false);
  await assert.rejects(fs.stat(path.join(home, "elsewhere")), { code: "ENOENT" });
});

test("approval is single use and bound to task, path and text", async () => {
  for (const [content, task, p] of [["other", "t1", "note.txt"], ["x", "t2", "note.txt"], ["x", "t1", "b.txt"]]) {
    await write("x", "create");
    assert.equal((await write(content, "create", true, task, p)).ok, false);
    await absent();
  }
  await write("x", "create");
  assert.equal((await write("x", "create", true)).ok, true);
  await fs.unlink(target());
  assert.equal((await write("x", "create", true)).ok, false);
  await absent();
});

test("confirmed create with no preview is refused", async () => {
  assert.equal((await write("x", "create", true)).ok, false);
  await absent();
});

test("clearOverwrite (task end / stop) drops a pending create preview", async () => {
  await write("x", "create");
  fw.clearOverwrite();
  assert.equal((await write("x", "create", true)).ok, false);
  await absent();
});

test("append preview shows only new text and size, then appends on yes", async () => {
  await fs.writeFile(target(), "TOP SECRET OLD CONTENT\n");
  const r = await write("more", "append");
  assert.equal(r.needsConfirmation.kind, "append");
  assert.deepEqual(r.needsConfirmation.preview, { bytes: 4, excerpt: "more", existingBytes: 23 });
  assert.doesNotMatch(JSON.stringify(r), /SECRET|OLD CONTENT/);
  assert.equal(await fs.readFile(target(), "utf8"), "TOP SECRET OLD CONTENT\n");
  assert.equal((await write("more", "append", true)).ok, true);
  assert.equal(await fs.readFile(target(), "utf8"), "TOP SECRET OLD CONTENT\nmore");
});

for (const change of ["size", "mtime only", "inode", "deleted", "appeared"]) {
  test("append refuses when the file changed: " + change, async () => {
    if (change !== "appeared") await fs.writeFile(target(), "base\n");
    const r = await write("more", "append");
    assert.equal(r.needsConfirmation.kind, change === "appeared" ? "create" : "append");
    if (change === "size") await fs.appendFile(target(), "x");
    if (change === "mtime only") { const t = new Date(Date.now() + 5000); await fs.utimes(target(), t, t); }
    if (change === "inode") { await fs.rename(target(), target() + ".old"); await fs.writeFile(target(), "base\n"); }
    if (change === "deleted") await fs.unlink(target());
    if (change === "appeared") await fs.writeFile(target(), "new\n");
    const before = await fs.readFile(target(), "utf8").catch(() => null);
    const res = await write("more", "append", true);
    assert.equal(res.ok, change === "deleted" ? false : false);
    const after = await fs.readFile(target(), "utf8").catch(() => null);
    assert.equal(after, before);
  });
}

test("append to a missing file previews as create and uses exclusive creation", async () => {
  const r = await write("hi", "append");
  assert.equal(r.needsConfirmation.kind, "create");
  assert.equal((await write("hi", "append", true)).ok, true);
  assert.equal(await fs.readFile(target(), "utf8"), "hi");
});

test("a case-only sibling blocks new file creation and leaves exact appends available", { skip: process.platform !== "linux" }, async () => {
  await fs.writeFile(target(), "base");
  const namesBefore = await fs.readdir(home);
  for (const mode of ["create", "append", "overwrite"]) {
    for (const preview of [true, false]) {
      const result = await write("more", mode, undefined, "t1", "Note.txt", preview);
      assert.equal(result.ok, false);
      assert.equal(result.needsConfirmation, undefined);
      assert.match(result.message, /capitalization/i);
      assert.deepEqual(result.data, { code: "file_case_conflict" });
      assert.deepEqual(await fs.readdir(home), namesBefore);
      assert.equal(await fs.readFile(target(), "utf8"), "base");
    }
  }
  assert.equal((await write("more", "append")).needsConfirmation.kind, "append");
  assert.equal((await write("more", "append", true)).ok, true);
  assert.equal(await fs.readFile(target(), "utf8"), "base\nmore");
});

test("read-only case lookup returns only a unique regular matching basename", { skip: process.platform !== "linux" }, async () => {
  const list = () => SKILLS.file_list({ name: "file_list", args: { path: "~", caseOf: "Note.txt" } });
  await fs.writeFile(target(), "base");
  await fs.writeFile(path.join(home, "other.txt"), "private fixture");
  assert.deepEqual((await list()).data, { caseMatch: "note.txt" });
  assert.equal(await fs.readFile(target(), "utf8"), "base");
  await fs.mkdir(path.join(home, "NOTE.txt"));
  assert.deepEqual((await list()).data, {});
});

test("a resolved case-variant append never creates a missing destination", async () => {
  const action = { name: "file_write", args: { path: "note.txt", content: "new line", mode: "append", requireExisting: true } };
  const options = { writePreview: true };
  const missing = await SKILLS.file_write(action, "case-append", options);
  assert.equal(missing.needsConfirmation, undefined);
  assert.equal(missing.ok, false);
  await absent();

  await fs.writeFile(target(), "base");
  const preview = await SKILLS.file_write(action, "case-append", options);
  assert.equal(preview.needsConfirmation.kind, "append");
  await fs.unlink(target());
  const confirmed = await SKILLS.file_write({ ...action, confirmed: true }, "case-append", options);
  assert.equal(confirmed.ok, false);
  await absent();
});

test("an approved create stops if a case-only sibling appears during the preview", { skip: process.platform !== "linux" }, async () => {
  assert.equal((await write("mine", "create")).needsConfirmation.kind, "create");
  await fs.writeFile(path.join(home, "Note.txt"), "theirs");
  const result = await write("mine", "create", true);
  assert.equal(result.ok, false);
  assert.match(result.message, /capitalization/i);
  await absent();
  assert.equal(await fs.readFile(path.join(home, "Note.txt"), "utf8"), "theirs");
});

test("excerpt is capped, single line and redacted in the result", async () => {
  const text = "line one\nline two " + "a".repeat(500) + " password=hunter2 card 4111 1111 1111 1111";
  const r = await write(text, "create");
  const { excerpt, bytes } = r.needsConfirmation.preview;
  assert.equal(bytes, Buffer.byteLength(text));
  assert.ok([...excerpt].length <= 200);
  assert.doesNotMatch(excerpt, /\n/);
  const s = await write("api key: sk-abcdefghijklmnop1234 and password=hunter2 pin 4111 1111 1111 1111", "create");
  assert.doesNotMatch(JSON.stringify(s), /hunter2|sk-abcdef|4111/);
});

test("previewExcerpt unit rules", () => {
  assert.equal(previewExcerpt("a\n\n b\t c"), "a b c");
  assert.equal([...previewExcerpt("word ".repeat(300))].length, 200);
  assert.doesNotMatch(previewExcerpt("token: abc123def"), /abc123def/);
  assert.doesNotMatch(previewExcerpt("secret=zzz"), /zzz/);
  assert.doesNotMatch(previewExcerpt("call 555-123-4567 now"), /4567/);
  assert.doesNotMatch(previewExcerpt("Authorization: Bearer abcDEF123456"), /abcDEF/);
  assert.doesNotMatch(previewExcerpt("ghp_" + "A1".repeat(20)), /A1A1A1/);
  assert.doesNotMatch(previewExcerpt("https://u:pw1234@host.com/x"), /pw1234/);
  // a secret straddling the cut must not leak its head
  assert.doesNotMatch(previewExcerpt("yy ".repeat(63) + " password=supersecretvalue"), /supersecret|password=s/);
  assert.equal(previewExcerpt("buy milk and eggs"), "buy milk and eggs");
});

test("flag off: create/append behave exactly as before", async () => {
  flag = false;
  const c = await write("a", "create");
  assert.equal(c.ok, true);
  assert.equal(c.needsConfirmation, undefined);
  const ap = await write("b", "append");
  assert.equal(ap.ok, true);
  assert.equal(await fs.readFile(target(), "utf8"), "a\nb");
  assert.equal((await write("oops", "create", true, "t1", "n2.txt")).ok, false);
  await assert.rejects(fs.stat(path.join(home, "n2.txt")), { code: "ENOENT" });
  assert.equal((await write("oops", "append", true)).ok, false);
  assert.equal(await fs.readFile(target(), "utf8"), "a\nb");
});

test("flag on: overwrite behaviour unchanged and create over existing path still refused", async () => {
  await fs.writeFile(target(), "old");
  assert.equal((await write("n", "create")).needsConfirmation, undefined);
  assert.equal((await write("n", "overwrite")).needsConfirmation.kind, "overwrite");
  assert.equal((await write("n", "overwrite", true)).ok, true);
  assert.equal(await fs.readFile(target(), "utf8"), "n");
});

test("a create approval cannot authorise an overwrite", async () => {
  await write("n", "create");
  await fs.writeFile(target(), "old");
  assert.equal((await write("n", "overwrite", true)).ok, false);
  assert.equal(await fs.readFile(target(), "utf8"), "old");
});

test("approved create is exclusive: a file created at open time is not overwritten", async t => {
  await write("mine", "create");
  const open = fs.open;
  t.mock.method(fs, "open", async (...args) => {
    await fs.writeFile(target(), "theirs");
    return open(...args);
  });
  assert.equal((await write("mine", "create", true)).ok, false);
  assert.equal(await fs.readFile(target(), "utf8"), "theirs");
});

test("overlapping writeDocument calls each follow their own flag", async () => {
  // A newer call supersedes an older one (one active task), so the older may come back "uncertain". What must never
  // happen is a call acting on the OTHER call's flag: flag-on never writes unconfirmed, flag-off never asks.
  const [on1, off1] = await Promise.all([write("one", "create", undefined, "t1", "a.txt", true), write("two", "create", undefined, "t2", "b.txt", false)]);
  assert.equal(on1.needsConfirmation, undefined);
  assert.equal(on1.ok, false);
  await assert.rejects(fs.stat(path.join(home, "a.txt")), { code: "ENOENT" });
  assert.equal(off1.ok, true);
  assert.equal(await fs.readFile(path.join(home, "b.txt"), "utf8"), "two");
  const [off2, on2] = await Promise.all([write("x", "create", undefined, "t3", "c.txt", false), write("y", "create", undefined, "t4", "d.txt", true)]);
  assert.equal(off2.needsConfirmation, undefined);
  assert.equal(on2.needsConfirmation && on2.needsConfirmation.kind, "create");
  await assert.rejects(fs.stat(path.join(home, "d.txt")), { code: "ENOENT" });
});

test("no options means preview off (default is the old behaviour)", async () => {
  const r = await SKILLS.file_write({ args: { path: "d.txt", content: "z", mode: "create" } }, "t1");
  assert.equal(r.ok, true);
  assert.equal(r.needsConfirmation, undefined);
});
