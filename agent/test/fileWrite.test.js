const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");

let home;
const electron = require.resolve("electron");
require.cache[electron] = { id: electron, filename: electron, loaded: true, exports: { app: { getPath: () => home } } };
const { SKILLS } = require("../dist/main/agent/skills.js");
const target = () => path.join(home, "note.txt");
const write = (content, mode, confirmed, path = "note.txt", task = "task1") =>
  SKILLS.file_write({ args: { path, content, mode }, confirmed }, task);

test.beforeEach(async () => { home = await fs.mkdtemp(path.join(os.tmpdir(), "write-check-")); });
test.afterEach(async () => { await fs.rm(home, { recursive: true, force: true }); });

async function verified(result, expected) {
  assert.equal(result.ok, true);
  assert.deepEqual(result.data, { writeVerified: true });
  assert.equal(await fs.readFile(target(), "utf8"), expected);
}

test("create, approve replacement, truncate and verify empty text", async () => {
  await verified(await write("हैलो 🌐"), "हैलो 🌐");
  assert.equal((await write("oops", "create", true)).ok, false);
  assert.equal((await write("a", "overwrite")).needsConfirmation.kind, "overwrite");
  assert.equal(await fs.readFile(target(), "utf8"), "हैलो 🌐");
  await verified(await write("a", "overwrite", true), "a");
  assert.equal((await write("", "overwrite")).needsConfirmation.kind, "overwrite");
  await verified(await write("", "overwrite", true), "");
});

for (const change of ["task", "text", "edited", "deleted", "replaced", "no prompt", "replayed"]) {
  test("overwrite refuses stale approval after " + change, async () => {
    await fs.writeFile(target(), "original");
    if (change !== "no prompt") assert.equal((await write("new", "overwrite")).needsConfirmation.kind, "overwrite");
    if (change === "edited") await fs.appendFile(target(), " new edits");
    if (change === "deleted") await fs.unlink(target());
    if (change === "replaced") {
      await fs.rename(target(), target() + ".old");
      await fs.writeFile(target(), "different");
    }
    if (change === "replayed") await verified(await write("new", "overwrite", true), "new");
    const before = await fs.readFile(target(), "utf8").catch(() => null);
    const result = await write(change === "text" ? "another" : "new", "overwrite", true, "note.txt", change === "task" ? "task2" : "task1");
    assert.equal(result.ok, false);
    if (before === null) await assert.rejects(fs.stat(target()), { code: "ENOENT" });
    else assert.equal(await fs.readFile(target(), "utf8"), before);
  });
}

test("append to missing file, repeated text, LF and multibyte offsets", async () => {
  await verified(await write("猫", "append"), "猫");
  await verified(await write("猫\n", "append"), "猫\n猫\n");
  await verified(await write("😀", "append"), "猫\n猫\n😀");
});

test("invalid content, mode or approval cannot replace the document", async () => {
  await fs.writeFile(target(), "keep");
  for (const args of [[null, "overwrite", true], ["oops", "invalid", true], ["oops", "overwrite", "false"], ["\ud800", "overwrite", true]]) {
    assert.equal((await write(...args)).ok, false);
  }
  assert.equal((await write("oops", "create", false, "run.js")).ok, false);
  await assert.rejects(write("oops", "create", false, ".hidden"));
  assert.equal(await fs.readFile(target(), "utf8"), "keep");
});

function onOpen(t, hook) {
  const open = fs.open;
  t.mock.method(fs, "open", async (...args) => {
    const handle = await open(...args);
    hook(handle);
    return handle;
  });
}

test("append reads only the previous byte and the new range", async t => {
  const old = "x".repeat(1_000_000);
  await fs.writeFile(target(), old);
  let bytes = 0;
  onOpen(t, handle => {
    const read = handle.read.bind(handle);
    t.mock.method(handle, "read", async (...args) => {
      const result = await read(...args);
      bytes += result.bytesRead;
      return result;
    });
  });
  const result = await write("猫", "append");
  assert.equal(bytes, 5);
  await verified(result, old + "\n猫");
});

for (const fault of ["dropped", "wrong bytes", "extra bytes", "missing", "replaced", "read error"]) {
  test("no proof when append encounters " + fault, async t => {
    await fs.writeFile(target(), "secret\n");
    onOpen(t, handle => {
      const save = handle.writeFile.bind(handle);
      t.mock.method(handle, "writeFile", async data => {
        if (fault === "dropped") return;
        await save(fault === "wrong bytes" ? "abcdef" : data);
        if (fault === "extra bytes") await save("!");
        if (fault === "missing") await fs.unlink(target());
        if (fault === "replaced") {
          await fs.rename(target(), target() + ".old");
          await fs.writeFile(target(), "secret\nsecret");
        }
        if (fault === "read error") t.mock.method(handle, "read", async () => { throw Error("secret"); });
      });
    });
    const result = await write("secret", "append");
    assert.equal(result.ok, false);
    assert.equal(result.data, undefined);
    assert.doesNotMatch(result.message, /secret/);
  });
}

test("a racing creator cannot be overwritten without approval", async t => {
  const open = fs.open;
  t.mock.method(fs, "open", async (...args) => {
    await fs.writeFile(target(), "keep");
    return open(...args);
  });
  assert.equal((await write("oops", "overwrite")).ok, false);
  assert.equal(await fs.readFile(target(), "utf8"), "keep");
});

test("a dangling symlink cannot redirect a write", { skip: process.platform === "win32" }, async () => {
  const other = path.join(home, ".private");
  await fs.symlink(other, target());
  assert.equal((await write("oops", "append")).ok, false);
  await assert.rejects(fs.stat(other), { code: "ENOENT" });
});

test("an edit in a previously read chunk invalidates verification", async t => {
  onOpen(t, handle => {
    const read = handle.read.bind(handle);
    t.mock.method(handle, "read", async (...args) => {
      const result = await read(...args);
      if (args[3] === 0) {
        await handle.write(Buffer.from("!"), 0, 1, 0);
        await handle.utimes(1, 1);
      }
      return result;
    });
  });
  const result = await write("x".repeat(100_000));
  assert.equal(result.ok, false);
  assert.equal(result.data, undefined);
});
