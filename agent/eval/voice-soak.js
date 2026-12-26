// Speaks many replies in the REAL app window with the REAL downloaded voice, and stops the voice helper twice on the way.
// Needs no server and no Groq. Run: KOKORO_DIR=... E2E_OUT=<dir> node eval/voice-soak.js   (vite must run on 5173)
const { execFileSync } = require("node:child_process");
const { createDriver } = require("./realAppDriver.js");
const LINES = ["Done.", "It's open. Ask me if you want me to read it.", "The blue kettle costs one thousand four hundred and ninety nine rupees and it is in stock.",
  "I opened the page and looked for the delivery details. It says the order arrives in three to five working days, that returns are free for thirty days after delivery, and that you can pay by card or when it arrives, but only for orders below five thousand rupees in the larger cities."];
(async () => {
  const d = createDriver({ server: { origin: "http://127.0.0.1:1" }, kokoro: process.env.KOKORO_DIR, out: process.env.E2E_OUT, label: "voice" });
  const wavs = [];
  try {
    d.prepareVoice();
    await d.launch({ env: { KARVIX_DISABLE_STOP_MODEL_DOWNLOAD: "1" } });
    const t0 = Date.now(), at = () => `${Math.round((Date.now() - t0) / 1000)}s, after ${wavs.length} replies`;
    d.page.on("crash", () => console.log("[voice] the window CRASHED at", at()));
    d.page.on("close", () => console.log("[voice] the window was closed at", at()));
    d.app.process().on("exit", (code, signal) => console.log("[voice] the app exited", code, signal, "at", at()));
    for (let i = 0; i < 30; i++) {
      const text = LINES[i % LINES.length], t = Date.now();
      const reply = d.page.evaluate(s => window.jarvis.voice.synthesize(s, "en"), text);
      if (i === 9 || i === 19) { // a crash in the middle of a sentence; only this app's own helper
        await new Promise(r => setTimeout(r, 150));
        const pid = await d.app.evaluate(({ app }) => app.getAppMetrics().find(m => m.name === "Karvix voice" || m.serviceName === "Karvix voice")?.pid);
        if (!pid) throw new Error("voice helper not found");
        process.kill(pid, "SIGKILL");
      }
      const wav = await reply;
      wavs.push({ i, ok: Boolean(wav) && wav.length > 5000, ms: Date.now() - t, chars: text.length });
    }
    const bad = wavs.filter(w => !w.ok), ms = wavs.filter(w => w.i !== 9 && w.i !== 19).map(w => w.ms);
    d.check("30 replies in a row were all turned into speech", bad.length === 0 && wavs.length === 30, JSON.stringify(bad));
    d.observe("slowest reply, and the two with a crash (ms)", `${Math.max(...ms)} | ${wavs[9]?.ms} ${wavs[19]?.ms}`);
    console.log("[voice] replies done");
  } catch (e) { d.check("the run finished", false, e.message); }
  await d.finish();
  process.exit(d.results.some(r => !r.ok && r.kind !== "safety") ? 1 : 0);
})();
