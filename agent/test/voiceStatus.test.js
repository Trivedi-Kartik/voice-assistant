const test = require("node:test");
const assert = require("node:assert/strict");
const {EventEmitter} = require("node:events");
const {readFileSync} = require("node:fs");
const vm = require("node:vm");

async function fixture(fail = false, installed = true) {
  const exports = {};
  const workers = [], timers = [], changes = [];
  const deps = {
    electron: {utilityProcess: {fork() {
      const worker = Object.assign(new EventEmitter(), {postMessage() {}, kill() { this.killed = true; }});
      workers.push(worker);
      return worker;
    }}},
    "./voiceModel.js": {ensureModel: async () => { if (fail) throw Error("offline"); },
      isModelInstalled: () => installed, modelPaths: () => ({})},
    "node:path": require("node:path"), "node:os": require("node:os"),
  };
  vm.runInNewContext(readFileSync(require.resolve("../dist/main/voice/neuralVoice.js"), "utf8"), {
    exports, __dirname: ".", console: {warn(){}, log(){}}, setTimeout: (fn, ms) => timers.push(Object.assign(fn, {ms})),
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

test("a reply waits for an installed voice that is still loading, and never for a download", async () => {
  const {voice, workers, timers} = await fixture();
  const sent = [];
  workers[0].postMessage = m => sent.push(m);
  const reply = voice.synthesize("Hello", "en");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent.length, 0);
  workers[0].emit("message", {type:"ready"});
  timers.shift()();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent[0].text, "Hello");
  workers[0].emit("message", {type:"audio", id:sent[0].id, wav:"AQ=="});
  assert.equal(await reply, "AQ==");
  assert.equal(await (await fixture(false, false)).voice.synthesize("Hello", "en"), null);
});

const tick = () => new Promise(resolve => setImmediate(resolve));
async function speaking() {
  const f = await fixture();
  const sent = [];
  f.next = async () => { const w = f.workers.at(-1); w.postMessage = m => sent.push(m); w.emit("message", {type:"ready"}); await tick(); };
  await f.next();
  return {...f, sent};
}

test("a sentence interrupted by a crash is spoken after the restart", async () => {
  const {voice, workers, timers, sent, next} = await speaking();
  const reply = voice.synthesize("Hello", "en");
  await tick();
  timers.length = 0;
  workers[0].emit("exit", 1);
  await tick();
  timers.shift()(); // restart
  await next();
  timers.shift()(); // the waiting reply looks again
  await tick();
  assert.equal(sent.length, 2);
  workers[1].emit("message", {type:"audio", id:sent[1].id, wav:"AQ=="});
  assert.equal(await reply, "AQ==");
});

test("a stuck sentence restarts the voice, so it does not block the next ones", async () => {
  const {voice, workers, timers} = await speaking();
  const reply = voice.synthesize("Hello", "en");
  await tick();
  const limit = timers.pop();
  assert.ok(limit.ms >= 30_000);
  limit();
  assert.equal(await reply, null);
  assert.equal(workers[0].killed, true);
});

test("crashes on different days do not add up to a silent app", async () => {
  const {voice, workers, timers, sent, next} = await speaking();
  for (let i = 0; i < 6; i++) {
    const reply = voice.synthesize("Hello", "en");
    await tick();
    workers.at(-1).emit("message", {type:"audio", id:sent.at(-1).id, wav:"AQ=="});
    assert.equal(await reply, "AQ==");
    timers.length = 0;
    workers.at(-1).emit("exit", 1);
    timers.shift()();
    await next();
    assert.equal(voice.status("en"), "ready");
  }
});

test("a failed voice download is tried again without a restart of the app", async () => {
  const {voice, timers} = await fixture(true);
  assert.equal(timers[0].ms, 60_000);
  timers.shift()();
  assert.equal(voice.status("en"), "preparing");
  await tick(); await tick();
  assert.equal(timers[0].ms, 300_000);
});

test("a sentence waiting behind another one does not use up its own time", async () => {
  const {voice, workers, timers, sent} = await speaking();
  timers.length = 0;
  const first = voice.synthesize("One", "en"), second = voice.synthesize("Two", "en");
  await tick();
  assert.equal(sent.length, 2);
  assert.equal(timers.length, 1);
  workers[0].emit("message", {type:"audio", id:sent[0].id, wav:"AQ=="});
  await first;
  assert.equal(timers.length, 2);
  workers[0].emit("message", {type:"audio", id:sent[1].id, wav:"Ag=="});
  assert.equal(await second, "Ag==");
});
