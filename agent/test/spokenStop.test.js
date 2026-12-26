const test = require("node:test");
const assert = require("node:assert/strict");
const { StopKeyword } = require("../dist/main/voice/stopKeyword.js");

test("only bounded audio from the active reply can stop playback", () => {
  const decoded = [];
  const detector = new StopKeyword(() => (samples, rate) => {
    decoded.push([samples.length, rate]);
    return samples[0] === 0.5;
  });
  const ordinary = new Float32Array(4096);
  const stop = Float32Array.of(0.5);
  const first = detector.begin();
  assert.equal(detector.accept(first, ordinary, 48000), false);
  detector.end(first);
  const second = detector.begin();
  assert.notEqual(first, second);
  assert.equal(detector.accept(first, stop, 48000), false);
  detector.end(first);
  assert.equal(detector.accept(second, "malformed", 48000), false);
  assert.equal(detector.accept(second, new Float32Array(4097), 48000), false);
  assert.equal(detector.accept(second, stop, 0), false);
  assert.equal(detector.accept(second, Float32Array.of(NaN), 48000), false);
  assert.equal(detector.accept(second, ordinary, 48000), false);
  assert.equal(detector.accept(second, stop, 44100), false);
  assert.equal(detector.accept(second, stop, 48000), true);
  assert.equal(detector.accept(second, stop, 48000), false);
  assert.deepEqual(decoded, [[4096, 48000], [4096, 48000], [1, 48000]]);
});

test("model absence or a failed decoder keeps manual Stop available", () => {
  const absent = new StopKeyword(() => undefined);
  assert.equal(absent.begin(), null);
  const failed = new StopKeyword(() => () => { throw new Error("decode failed"); });
  const id = failed.begin();
  assert.equal(failed.accept(id, Float32Array.of(0), 16000), false);
});

if (process.env.KARVIX_TEST_STOP_MODEL_DIR && process.env.KOKORO_DIR) {
  test("the native keyword model recognizes synthesized Stop and ignores unrelated speech", () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const { openStopSpotter } = require("../dist/main/voice/stopKeyword.js");
    const { OfflineTts } = require("sherpa-onnx-node");
    const modelDir = process.env.KARVIX_TEST_STOP_MODEL_DIR;
    fs.writeFileSync(path.join(modelDir, "karvix-stop.txt"), "▁ST O P @STOP\n");
    const model = openStopSpotter(modelDir);
    const voiceDir = process.env.KOKORO_DIR;
    const voice = new OfflineTts({ model: { kokoro: {
      model: path.join(voiceDir, "model.onnx"),
      voices: path.join(voiceDir, "voices.bin"),
      tokens: path.join(voiceDir, "tokens.txt"),
      dataDir: path.join(voiceDir, "espeak-ng-data"),
      lexicon: path.join(voiceDir, "lexicon-us-en.txt"),
      lang: "en",
    }, numThreads: 2 } });

    function keyword(text) {
      const { samples, sampleRate } = voice.generate({ text, sid: 16, speed: 1, enableExternalBuffer: false });
      const stream = model.createStream();
      const audio = new Float32Array(samples.length + sampleRate);
      audio.set(samples);
      for (let offset = 0; offset < audio.length; offset += 4096) {
        stream.acceptWaveform({ samples: audio.subarray(offset, offset + 4096), sampleRate });
        while (model.isReady(stream)) {
          model.decode(stream);
          const result = model.getResult(stream).keyword;
          if (result) return result;
        }
      }
      return "";
    }

    assert.equal(keyword("The greenhouse opens at sunrise."), "");
    assert.equal(keyword("Stop."), "STOP");
  });
}
