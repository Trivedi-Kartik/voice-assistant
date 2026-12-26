const test = require("node:test");
const assert = require("node:assert/strict");
const {build} = require("esbuild");
const vm = require("node:vm");

test("desktop replies use only local Kokoro and report missing or corrupt speech", async () => {
  const bundle = await build({entryPoints:["src/renderer/audio/ttsPlayback.ts"], bundle:true, write:false, format:"cjs"});
  const calls = [];
  let audio = null;
  const jarvis = { platform:"linux", tts:{speak:()=>calls.push("system"), stop(){}},
    voice:{ synthesize:async (text, language) => { calls.push(language); return audio; } } };
  const module = {exports:{}};
  vm.runInNewContext(bundle.outputFiles[0].text, {
    module, window:{jarvis}, setTimeout, clearTimeout, atob, console,
    AudioContext: class {
      async decodeAudioData(data) {
        if (!data.byteLength || new Uint8Array(data)[0] !== 1) throw Error("invalid");
        return {};
      }
      createBufferSource() {
        return {connect(){}, start(){ calls.push("play"); this.onended(); }, stop(){}};
      }
    },
  });
  const voice = module.exports.createTtsEngine();
  await assert.rejects(voice.speak("Hallo", "de"));
  audio = "AA==";
  await assert.rejects(voice.speak("Bad audio", "en"));
  audio = "AQ==";
  await voice.speak("Hello", "en");
  assert.deepEqual(calls, ["de", "en", "en", "play"]);
  const pending = voice.speak("Interrupted", "en");
  voice.stop();
  await pending;
  assert.equal(calls.filter(c => c === "play").length, 1);
});
