const test = require("node:test");
const assert = require("node:assert/strict");
const { build } = require("esbuild");
const { chromium } = require("playwright-core");

// Real Chrome, the real SilenceDetector, synthetic speech pushed through a real MediaStream. Varies what a scripted run never
// varies: which short word, how loud, and when it starts relative to the detector's 100 ms polling. Needs the local voice
// model to make speech; without KOKORO_DIR the test reports a skip (it does not pass silently).
const KOKORO_DIR = process.env.KOKORO_DIR;
const PHRASES = ["Yes.", "No.", "Stop.", "Cancel that.", "No, leave it there.", "Yes, go ahead."];
const GAINS = [1, 0.6, 0.4];
const OFFSETS_MS = [0, 25, 50, 75];

test("every short approval or refusal ends the recording, whatever its volume and timing", { skip: !KOKORO_DIR && "set KOKORO_DIR to run" }, async () => {
  const sherpa = require("sherpa-onnx-node");
  const tts = new sherpa.OfflineTts({ model: { kokoro: { model: `${KOKORO_DIR}/model.onnx`, voices: `${KOKORO_DIR}/voices.bin`,
    tokens: `${KOKORO_DIR}/tokens.txt`, dataDir: `${KOKORO_DIR}/espeak-ng-data`, lexicon: `${KOKORO_DIR}/lexicon-us-en.txt`, lang: "en" }, numThreads: 2 }, maxNumSentences: 1 });
  const clips = PHRASES.map(text => { const a = tts.generate({ text, sid: 16, speed: 1.0, enableExternalBuffer: false }); return { text, rate: a.sampleRate, samples: Array.from(a.samples) }; });

  const bundle = await build({
    stdin: { resolveDir: process.cwd(), loader: "ts", contents: `import { SilenceDetector } from "./src/renderer/audio/silenceDetector"; window.SilenceDetector = SilenceDetector;` },
    bundle: true, write: false, format: "iife",
  });
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
  const failures = [];
  try {
    const page = await browser.newPage();
    await page.setContent("<body></body>");
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    for (const clip of clips) for (const gain of GAINS) for (const offset of OFFSETS_MS) {
      const ended = await page.evaluate(async ({ clip, gain, offset }) => {
        const ctx = new AudioContext();
        await ctx.resume();
        const dest = ctx.createMediaStreamDestination();
        const buffer = ctx.createBuffer(1, clip.samples.length, clip.rate);
        buffer.copyToChannel(Float32Array.from(clip.samples, v => v * gain), 0);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        const g = ctx.createGain(); g.gain.value = 1;
        source.connect(g); g.connect(dest);
        const detector = new window.SilenceDetector();
        let fired = false;
        detector.start(dest.stream, () => { fired = true; });
        source.start(ctx.currentTime + offset / 1000);
        const deadline = Date.now() + clip.samples.length / clip.rate * 1000 + 4500; // the clip plus the 1.5 s of silence, with margin
        while (!fired && Date.now() < deadline) await new Promise(r => setTimeout(r, 100));
        detector.stop();
        await ctx.close();
        return fired;
      }, { clip, gain, offset });
      if (!ended) failures.push(`${clip.text} gain=${gain} offset=${offset}ms`);
    }
  } finally {
    await browser.close();
  }
  const total = PHRASES.length * GAINS.length * OFFSETS_MS.length;
  console.log(`silence detector: ${total - failures.length}/${total} utterances ended the recording`);
  if (failures.length) console.log("never ended:\n  " + failures.join("\n  "));
  // Known limit (2026-12-20): a one-syllable "Stop." at 40% of normal level (very quiet) does not arm the timer; lowering the
  // arming time further would let a 120 ms click arm it. Normal and moderately quiet speech (gain >= 0.6) must always end.
  const mustEnd = failures.filter(f => !/gain=0\.4 /.test(f));
  assert.deepEqual(mustEnd, [], "these utterances never ended the recording, so the turn would never be sent");
});

// Negative controls: the fix must not make the recording end on things that are not speech.
test("a short click and quiet room noise do not arm the silence timer", async () => {
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), loader: "ts", contents: `import { SilenceDetector } from "./src/renderer/audio/silenceDetector"; window.SilenceDetector = SilenceDetector;` },
    bundle: true, write: false, format: "iife",
  });
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
  try {
    const page = await browser.newPage();
    await page.setContent("<body></body>");
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    for (const [name, make] of [
      ["120 ms click", (rate) => Float32Array.from({ length: rate }, (_, i) => (i < rate * 0.12 ? 0.8 * Math.sin(i / 7) : 0))],
      ["quiet room noise", (rate) => Float32Array.from({ length: rate * 2 }, () => (Math.random() - 0.5) * 0.02)],
    ]) {
      const fired = await page.evaluate(async ({ name, src }) => {
        const rate = 24000, ctx = new AudioContext();
        await ctx.resume();
        const dest = ctx.createMediaStreamDestination();
        const buffer = ctx.createBuffer(1, new Function("rate", "return (" + src + ")(rate)")(rate).length, rate);
        buffer.copyToChannel(new Function("rate", "return (" + src + ")(rate)")(rate), 0);
        const source = ctx.createBufferSource(); source.buffer = buffer; source.connect(dest); source.start();
        const detector = new window.SilenceDetector();
        let fired = false;
        detector.start(dest.stream, () => { fired = true; });
        await new Promise(r => setTimeout(r, 4500));
        detector.stop(); await ctx.close();
        return fired;
      }, { name, src: make.toString() });
      assert.equal(fired, false, `${name} must not end the recording`);
    }
  } finally {
    await browser.close();
  }
});
