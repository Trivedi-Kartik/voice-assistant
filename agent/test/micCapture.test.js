const assert = require("node:assert/strict");
const test = require("node:test");
const { runInNewContext } = require("node:vm");
const { buildSync } = require("esbuild");

const bundle = buildSync({
  entryPoints: ["src/renderer/audio/micCapture.ts"],
  write: false,
  format: "cjs",
}).outputFiles[0].text;

function fakeStream() {
  const track = { released: false, stop() { this.released = true; } };
  return { track, getTracks: () => [track] };
}

function makeCapture(getUserMedia = async () => fakeStream()) {
  const module = { exports: {} };
  const sent = [];
  const recorders = [];
  const reads = [];
  runInNewContext(bundle, {
    module,
    window: { jarvis: { audio: {
      sendChunk: (data) => sent.push(data),
      sendEnd: () => sent.push("end"),
    } } },
    navigator: { mediaDevices: { getUserMedia } },
    MediaRecorder: class {
      static isTypeSupported() { return true; }
      constructor(stream) {
        this.stream = stream;
        recorders.push(this);
      }
      start() { this.state = "recording"; }
      stop() { this.state = "inactive"; }
      chunk(value) { this.ondataavailable({ data: { value, size: value.length } }); }
      complete() { this.onstop?.(); }
    },
    FileReader: class {
      readAsDataURL(data) {
        reads.push(() => {
          this.result = "data:audio/webm;base64," + data.value;
          this.onloadend();
        });
      }
    },
    DOMException,
  });
  const capture = new module.exports.MicCapture();
  return {
    capture,
    // Before discard was added, ending the session used the normal flush path.
    discard: () => (capture.discard ?? capture.stop).call(capture),
    sent,
    recorders,
    reads,
  };
}

const settle = () => new Promise(setImmediate);
const noPermissionError = () => assert.fail("unexpected microphone denial");

test("silence sends every nonempty chunk in order before the end signal", async () => {
  const { capture, sent, recorders, reads } = makeCapture();
  await capture.start(noPermissionError);
  const [recorder] = recorders;
  recorder.chunk("first");
  capture.stop();
  recorder.chunk("");
  recorder.chunk("final");
  recorder.complete();

  await settle();
  assert.deepEqual(sent, []);
  assert.equal(reads.length, 1);
  reads.shift()();
  await settle();
  assert.deepEqual(sent, ["first"]);
  assert.equal(reads.length, 1);
  reads.shift()();
  await settle();
  assert.deepEqual(sent, ["first", "final", "end"]);
  assert.equal(recorder.stream.track.released, true);
});

test("Stop releases the mic immediately and drops queued and final recorder events", async () => {
  const { capture, discard, sent, recorders, reads } = makeCapture();
  await capture.start(noPermissionError);
  const [recorder] = recorders;
  recorder.chunk("old");
  await settle();
  assert.equal(reads.length, 1);

  discard();
  const releasedOnStop = recorder.stream.track.released;
  recorder.chunk("final");
  recorder.complete();
  reads.shift()();
  await settle();
  while (reads.length) {
    reads.shift()();
    await settle();
  }
  assert.deepEqual(sent, []);
  assert.equal(releasedOnStop, true);
});

test("Stop during a normal drain leaves a new recording and its track alone", async () => {
  const { capture, discard, sent, recorders, reads } = makeCapture();
  await capture.start(noPermissionError);
  const [oldRecorder] = recorders;
  oldRecorder.chunk("old");
  await settle();
  capture.stop();
  discard();

  await capture.start(noPermissionError);
  const current = recorders[1];
  oldRecorder.complete();
  reads.shift()();
  await settle();
  assert.deepEqual(sent, []);
  assert.equal(current.stream.track.released, false);
  assert.equal(capture.getStream(), current.stream);

  current.chunk("new");
  capture.stop();
  current.complete();
  await settle();
  reads.shift()();
  await settle();
  assert.deepEqual(sent, ["new", "end"]);
});

test("Stop suppresses audio end even when the recorder stop event already fired", async () => {
  const { capture, discard, sent, recorders, reads } = makeCapture();
  await capture.start(noPermissionError);
  const [recorder] = recorders;
  recorder.chunk("sent");
  await settle();
  reads.shift()();
  await settle();
  assert.deepEqual(sent, ["sent"]);

  capture.stop();
  recorder.chunk("queued");
  recorder.complete();
  await settle();
  discard();
  reads.shift()();
  await settle();
  assert.deepEqual(sent, ["sent"]);
});

test("Stop releases late mic permission and ignores stale permission errors", async () => {
  let grant;
  let reject;
  const { capture, discard, recorders, sent } = makeCapture(() => new Promise((resolve, fail) => {
    grant = resolve;
    reject = fail;
  }));
  const delayedGrant = capture.start(noPermissionError);
  discard();
  const stream = fakeStream();
  grant(stream);
  await delayedGrant;
  assert.equal(stream.track.released, true);
  assert.deepEqual(recorders, []);

  const delayedDenial = capture.start(noPermissionError);
  discard();
  reject(new DOMException("denied", "NotAllowedError"));
  await delayedDenial;
  assert.deepEqual(sent, []);
});
