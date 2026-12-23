const test = require("node:test");
const assert = require("node:assert/strict");
const {EventEmitter} = require("node:events");
const {readFileSync} = require("node:fs");
const vm = require("node:vm");

async function fixture(fail = false) {
  const exports = {};
  const workers = [], timers = [], changes = [];
  const deps = {
    electron: {utilityProcess: {fork() {
      const worker = Object.assign(new EventEmitter(), {postMessage() {}});
      workers.push(worker);
      return worker;
    }}},
    "./voiceModel.js": {ensureModel: async () => { if (fail) throw Error("offline"); },
      isModelInstalled: () => true, modelPaths: () => ({})},
    "node:path": require("node:path"), "node:os": require("node:os"),
  };
  vm.runInNewContext(readFileSync(require.resolve("../dist/main/voice/neuralVoice.js"), "utf8"), {
    exports, __dirname: ".", console: {warn(){}, log(){}}, setTimeout: fn => timers.push(fn),
    clearTimeout(){}, require: name => deps[name],
  });
  const voice = exports.neuralVoice;
  voice.start(() => changes.push(voice.status("en")));
  await new Promise(resolve => setImmediate(resolve));
  return {voice, workers, changes, timers};
}

test("voice reports readiness, unsupported languages and bounded worker recovery", async () => {
  const {voice, workers, changes, timers} = await fixture();
  assert.equal(voice.status("en"), "preparing");
  for (const code of ["de", "th", "constructor", "xx"]) assert.equal(voice.status(code), "unsupported");
  workers[0].emit("message", {type:"ready"});
  for (const code of ["en","hi","es","fr","pt","it"]) assert.equal(voice.status(code), "ready");
  for (let i = 0; i < 3; i++) {
    workers[i].emit("exit", 1);
    assert.equal(voice.status("en"), "preparing");
    timers.shift()();
    workers[i+1].emit("message", {type:"ready"});
  }
  workers[3].emit("exit", 1);
  assert.equal(voice.status("en"), "unavailable");
  assert.equal(timers.length, 0);
  assert.deepEqual(changes, ["ready","preparing","ready","preparing","ready","preparing","ready","unavailable"]);
});

test("local voice reports setup and worker initialization failures", async () => {
  assert.equal((await fixture(true)).voice.status("en"), "unavailable");
  const {voice, workers} = await fixture();
  workers[0].emit("message", {type:"error",message:"init failed"});
  assert.equal(voice.status("en"), "unavailable");
});
