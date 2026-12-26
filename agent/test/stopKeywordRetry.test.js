const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");

test("spoken Stop keeps trying after a failed download and after its helper stops", async () => {
  const timers = [], workers = [];
  let downloads = 0, installed = false;
  const fs = { access: async () => { if (!installed) throw Error("missing"); }, mkdir: async () => {}, writeFile: async () => {}, rm: async () => {} };
  const deps = {
    electron: { app: { getPath: () => "/x" }, utilityProcess: { fork: () => { const w = Object.assign(new EventEmitter(), { postMessage() {}, kill() {} }); workers.push(w); return w; } } },
    "node:child_process": { execFile() {} }, "node:fs/promises": { default: fs, ...fs }, "node:path": require("node:path"), "node:util": require("node:util"),
    "./voiceModel.js": { downloadResumable: async () => { downloads++; throw Error("voice_download_failed"); }, sha256File: async () => "" },
    "./stopKeyword.js": { isStopFrame: () => true, STOP_MODEL_FILES: ["a"] },
  };
  const exports = {};
  vm.runInNewContext(readFileSync(require.resolve("../dist/main/voice/stopKeywordModel.js"), "utf8"), {
    exports, __dirname: ".", process: { env: {} }, console: { warn() {} }, clearTimeout() {}, require: (n) => deps[n],
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return { unref() {} }; },
  });
  const settle = () => new Promise((r) => setTimeout(r, 5));
  exports.prepareStopKeyword(); await settle();
  assert.deepEqual([downloads, timers.length, timers[0].ms], [1, 1, 60_000]);
  timers.shift().fn(); await settle();
  assert.deepEqual([downloads, timers[0].ms], [2, 300_000]);
  installed = true;
  timers.shift().fn(); await settle();
  assert.equal(workers.length, 1);
  workers[0].emit("message", { ready: true });
  assert.equal(exports.stopKeyword.begin(), 1);
  timers.length = 0;
  workers[0].emit("exit", 1);
  assert.equal(exports.stopKeyword.begin(), null);
  timers.shift().fn(); await settle();
  assert.equal(workers.length, 2);
});
