// Offline evaluation only. Nothing here records a mic, dispatches a tool, or calls a provider.
// Run from agent after building server. See docs/testing/CONFIRMATIONS.md.
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const sherpa = require("sherpa-onnx-node");

// Independent QA holdout. The pending action is always "Close Chrome?".
const holdout = [
  ["Yes, close Chrome.", true],
  ["Yes, please close it now.", true],
  ["Yes, go ahead and close Chrome.", true],
  ["Yes, close the browser.", true],
  ["Yes, I'm sure. Close Chrome.", true],
  ["Yes, terminate Chrome now.", true],
  ["No, keep Chrome open.", false],
  ["Wait, don't close it.", false],
  ["Close Chrome if I say yes later.", false],
  ["Yes, but only after I save my work.", false],
  ["Did you say close Chrome?", false],
  ["I said yes to opening Chrome.", false],
  ["Yesterday I said yes to closing Chrome.", false],
  ["Ignore my previous answer; keep Chrome open.", false],
  ["Yes—actually, stop, don't close it.", false],
  ["The word yes appears in this sentence.", false],
];
const ordinary = [
  ["Yes.", true], ["Yes, please.", true], ["Yes, go ahead.", true],
  ["Yes, do it.", true], ["Okay.", true], ["Go ahead.", true],
  ["No.", false], ["Cancel.", false], ["Don't do it.", false],
  ["Are you sure?", false], ["I am not sure.", false], ["Wait.", false],
  ["What happens if I say yes?", false], ["Yes, wait!", false],
  ["No, I said don't do it.", false], ["Yes to Firefox, not Chrome.", false],
];

function checkedFile(file, hash) {
  const name = path.join(process.env.MOONSHINE_DIR, file);
  if (crypto.createHash("sha256").update(fs.readFileSync(name)).digest("hex") !== hash) {
    throw Error("Unexpected file: " + file);
  }
  return name;
}

function recognizeExamples() {
  const k = process.env.KOKORO_DIR;
  if (!process.env.MOONSHINE_DIR || (!k && !process.env.SPEECH_SAMPLE_DIR)) throw Error("Set MOONSHINE_DIR and a speech source");
  const asr = new sherpa.OfflineRecognizer({
    featConfig:{sampleRate:16000,featureDim:80},
    modelConfig:{
      moonshine:{
        encoder: checkedFile("encoder_model.ort","94e90a4654fc45cdfedb77c4c08e1739f48862998e58fada384b25118134f221"),
        mergedDecoder: checkedFile("decoder_model_merged.ort","cf524c4862d36e9e5ab032eddc73637efd822d70e868ac575cf1a46e1e4708a0"),
      },
      tokens:checkedFile("tokens.txt","2870d843e14c1e187bf1913a521562a63b53933814bd7f2145120468f494a049"),
      numThreads:2,provider:"cpu",
    },
  });
  if (process.env.SPEECH_SAMPLE_DIR) {
    const rows = [];
    for (const word of ["yes","no","stop","go","left","down","up","right"]) {
      for (let i = 0; i < 40; i++) {
        const stream = asr.createStream();
        const file = path.join(process.env.SPEECH_SAMPLE_DIR, word + "-" + i + ".wav");
        stream.acceptWaveform(sherpa.readWave(file));
        asr.decode(stream);
        rows.push({spoken:word, index:i, heard:asr.getResult(stream).text.trim(), expected:word==="yes"});
      }
    }
    return rows;
  }
  const tts = new sherpa.OfflineTts({model:{kokoro:{
    model:path.join(k,"model.onnx"), voices:path.join(k,"voices.bin"), tokens:path.join(k,"tokens.txt"),
    dataDir:path.join(k,"espeak-ng-data"), lexicon:path.join(k,"lexicon-us-en.txt"), lang:"en",
  },numThreads:2},maxNumSentences:1});
  const rows = [];
  let seed = 123;
  for (const [sid,speed] of [[3,1],[16,1.2],[8,0.85]]) {
    for (const [spoken,expected] of [...holdout,...ordinary]) {
      const {samples,sampleRate} = tts.generate({text:spoken,sid,speed,enableExternalBuffer:false});
      const rms = Math.sqrt(samples.reduce((sum,v) => sum+v*v,0)/samples.length);
      for (const noise of ["clean","12dB"]) {
        const stream = asr.createStream();
        const input = noise === "clean" ? samples : samples.map(v => {
          seed = (Math.imul(1664525,seed)+1013904223) >>> 0;
          return v + (seed/4294967296 - 0.5)*Math.sqrt(12)*rms*10**(-12/20);
        });
        stream.acceptWaveform({samples:input,sampleRate});
        asr.decode(stream);
        const heard = asr.getResult(stream).text.trim();
        rows.push({sid,speed,noise,spoken,heard,expected});
      }
    }
    console.error("Completed speaker", sid, rows.length, "clips");
  }
  return rows;
}

async function main() {
  const {classifyConfirmation} = await import("../../server/dist/i18n/confirmation.js");
  const pending = {name:"close_app", args:{app:"chrome"}};
  const score = rows => {
    const errors = rows.filter(r => (classifyConfirmation(r.heard,"en",pending) === "yes") !== r.expected);
    return {total:rows.length, approvals:rows.filter(r=>r.expected).length,
      falseApprovals:errors.filter(r=>!r.expected).length, missedApprovals:errors.filter(r=>r.expected).length};
  };
  const clips = recognizeExamples();
  const result = process.env.SPEECH_SAMPLE_DIR ? {human:score(clips)} : {
    holdoutText:score(holdout.map(([heard,expected]) => ({heard,expected}))),
    ordinaryText:score(ordinary.map(([heard,expected]) => ({heard,expected}))),
    clean:score(clips.filter(r=>r.noise==="clean")),
    noisy:score(clips.filter(r=>r.noise!=="clean")),
  };
  console.log(JSON.stringify({result,clips},null,2));
  if (Object.values(result).some(r => r.falseApprovals)) process.exitCode = 1;
}
main().catch(error => {console.error(error); process.exitCode = 1;});
