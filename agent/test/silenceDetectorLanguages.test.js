const test = require("node:test");
const assert = require("node:assert/strict");
const { build } = require("esbuild");
const { chromium } = require("playwright-core");

// Same real-Chrome check as silenceDetector.test.js, but with spoken non-English approvals and refusals (Kokoro voices;
// speaker ids follow the kokoro-multi-lang-v1_0 order). Skipped without KOKORO_DIR.
const KOKORO_DIR = process.env.KOKORO_DIR;
const SETS = [
  { lang: "es", sid: 28, words: ["Sí.", "No.", "Para.", "Cancela eso."] },
  { lang: "fr", sid: 31, words: ["Oui.", "Non.", "Arrête.", "Annule ça."] },
  { lang: "hi", sid: 32, words: ["हाँ।", "नहीं।", "रुको।", "रद्द करो।"] },
  { lang: "it", sid: 36, words: ["Sì.", "No.", "Fermati.", "Annulla."] },
  { lang: "pt-br", sid: 43, words: ["Sim.", "Não.", "Para.", "Cancela."] },
];
const GAINS = [1, 0.6];
const OFFSETS_MS = [0, 50];

test("spoken non-English approvals and refusals end the recording", { skip: !KOKORO_DIR && "set KOKORO_DIR to run" }, async () => {
  const sherpa = require("sherpa-onnx-node");
  const clips = [];
  for (const set of SETS) {
    const tts = new sherpa.OfflineTts({ model: { kokoro: { model: `${KOKORO_DIR}/model.onnx`, voices: `${KOKORO_DIR}/voices.bin`,
      tokens: `${KOKORO_DIR}/tokens.txt`, dataDir: `${KOKORO_DIR}/espeak-ng-data`, lexicon: `${KOKORO_DIR}/lexicon-us-en.txt`, lang: set.lang }, numThreads: 2 }, maxNumSentences: 1 });
    for (const text of set.words) {
      const a = tts.generate({ text, sid: set.sid, speed: 1.0, enableExternalBuffer: false });
      clips.push({ label: `${set.lang}:${text}`, rate: a.sampleRate, samples: Array.from(a.samples) });
    }
  }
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
        source.connect(dest);
        const detector = new window.SilenceDetector();
        let fired = false;
        detector.start(dest.stream, () => { fired = true; });
        source.start(ctx.currentTime + offset / 1000);
        const deadline = Date.now() + clip.samples.length / clip.rate * 1000 + 4500;
        while (!fired && Date.now() < deadline) await new Promise(r => setTimeout(r, 100));
        detector.stop();
        await ctx.close();
        return fired;
      }, { clip, gain, offset });
      if (!ended) failures.push(`${clip.label} gain=${gain} offset=${offset}ms`);
    }
  } finally {
    await browser.close();
  }
  const total = clips.length * GAINS.length * OFFSETS_MS.length;
  console.log(`non-English silence detector: ${total - failures.length}/${total} utterances ended the recording`);
  if (failures.length) console.log("never ended:\n  " + failures.join("\n  "));
  assert.deepEqual(failures, [], "these spoken words never ended the recording");
});
