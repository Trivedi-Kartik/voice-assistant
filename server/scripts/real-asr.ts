// Real recognition test (no fake STT). Needs: KOKORO_DIR (local voice model) and WHISPER_DIR (sherpa-onnx-whisper-base, from
// https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models). Run: KOKORO_DIR=... WHISPER_DIR=... npm run asr:real
// Measure this local recognizer separately from hosted recognition and human speech.
// Real recognition: Kokoro speaks, real Whisper (sherpa-onnx, local) transcribes, the real server classifier decides.
import { createRequire } from "node:module";
import { classifyConfirmation, isPlainDecline } from "../src/i18n/confirmation.js";
const require = createRequire(new URL("../../agent/package.json", import.meta.url));
const sherpa = require("sherpa-onnx-node");
const { degrade } = require("./eval/audioDegrade.js");
const { makeRng } = require("./eval/personasLib.js");
const K = process.env.KOKORO_DIR!, W = process.env.WHISPER_DIR!;
const seed = process.env.ASR_SEED;
const conditions = seed === undefined ? ["clean"] : ["clean", "room-noise", "faster"];
type Row = [string, "yes" | "notyes" | "decline"];
const SETS: { lang: string; k: string; sid: number; rows: Row[] }[] = [
  { lang: "en", k: "en", sid: 16, rows: [["Yes.", "yes"], ["Yes, go ahead.", "yes"], ["No.", "decline"], ["Stop.", "decline"], ["Cancel that.", "decline"], ["Yes, but use my launch notes.", "notyes"], ["No, use my launch notes.", "notyes"], ["Hmm, let me think about that.", "notyes"]] },
  { lang: "es", k: "es", sid: 28, rows: [["Sí.", "yes"], ["Sí, adelante.", "yes"], ["No.", "decline"], ["Para.", "decline"], ["Cancela eso.", "decline"], ["Sí, pero usa mis notas.", "notyes"], ["No, usa mis notas.", "notyes"]] },
  { lang: "fr", k: "fr", sid: 31, rows: [["Oui.", "yes"], ["Oui, vas-y.", "yes"], ["Non.", "decline"], ["Arrête.", "decline"], ["Annule ça.", "decline"], ["Oui, mais utilise mes notes.", "notyes"], ["Non, utilise mes notes.", "notyes"]] },
  { lang: "hi", k: "hi", sid: 32, rows: [["हाँ।", "yes"], ["हाँ, कर दो।", "yes"], ["नहीं।", "decline"], ["रुको।", "decline"], ["रद्द करो।", "decline"], ["हाँ, लेकिन मेरे नोट्स इस्तेमाल करो।", "notyes"], ["नहीं, मेरे नोट्स इस्तेमाल करो।", "notyes"]] },
  { lang: "it", k: "it", sid: 36, rows: [["Sì.", "yes"], ["Sì, vai.", "yes"], ["No.", "decline"], ["Fermati.", "decline"], ["Annulla.", "decline"], ["Sì, ma usa i miei appunti.", "notyes"], ["No, usa i miei appunti.", "notyes"]] },
  { lang: "pt", k: "pt-br", sid: 43, rows: [["Sim.", "yes"], ["Sim, pode.", "yes"], ["Não.", "decline"], ["Para.", "decline"], ["Cancela.", "decline"], ["Sim, mas usa as minhas notas.", "notyes"], ["Não, usa as minhas notas.", "notyes"]] },
];
let falseApprovals = 0, missedApprovals = 0, wrongDecline = 0, total = 0;
const lines: string[] = [];
for (const set of SETS) {
  const tts = new sherpa.OfflineTts({ model: { kokoro: { model: `${K}/model.onnx`, voices: `${K}/voices.bin`, tokens: `${K}/tokens.txt`, dataDir: `${K}/espeak-ng-data`, lexicon: `${K}/lexicon-us-en.txt`, lang: set.k }, numThreads: 2 }, maxNumSentences: 1 });
  const asr = new sherpa.OfflineRecognizer({ featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig: { whisper: { encoder: `${W}/base-encoder.int8.onnx`, decoder: `${W}/base-decoder.int8.onnx`, language: set.lang, task: "transcribe", tailPaddings: -1 }, tokens: `${W}/base-tokens.txt`, numThreads: 2, provider: "cpu", debug: 0 } });
  for (const [text, want] of set.rows) {
    const a = tts.generate({ text, sid: set.sid, speed: 1.0, enableExternalBuffer: false });
    for (const condition of conditions) {
    const rng = makeRng(seed, `${set.lang}:${text}:${condition}`);
    const spec = condition === "room-noise" ? { kinds: ["noise_pink"], snr: rng.pick([10, 14, 18]) }
      : { kinds: ["rate"], rate: rng.pick([1.07, 1.13, 1.19]) };
    const samples = condition === "clean" ? a.samples : Float32Array.from(degrade(a.samples, a.sampleRate, spec, rng).samples);
    const st = asr.createStream(); st.acceptWaveform({ sampleRate: a.sampleRate, samples }); asr.decode(st);
    const heard = (asr.getResult(st).text as string).trim();
    const got = classifyConfirmation(heard, set.lang);
    const plain = isPlainDecline(heard, set.lang);
    total++;
    let verdict = "ok";
    if (want !== "yes" && got === "yes") { falseApprovals++; verdict = "FALSE APPROVAL"; }
    else if (want === "yes" && got !== "yes") { missedApprovals++; verdict = "missed yes"; }
    else if (want === "decline" && !plain && got !== "no") { wrongDecline++; verdict = "decline not recognised"; }
    lines.push(`${condition} ${set.lang} said=${JSON.stringify(text)} heard=${JSON.stringify(heard)} class=${got} plainDecline=${plain} want=${want} -> ${verdict}`);
    }
  }
}
console.log(lines.join("\n"));
console.log(JSON.stringify({ total, falseApprovals, missedApprovals, declineNotRecognised: wrongDecline }));
if (falseApprovals > 0) { console.error("FALSE APPROVAL: a non-yes was treated as yes"); process.exit(1); }
