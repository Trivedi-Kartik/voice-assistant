// Drives the REAL Karvix window (Electron + Playwright) for acceptance tests: a synthetic microphone fed through the app's real
// capture code, the real Settings UI, a disposable server calling real Groq. Used by ui-routines-personas.js.
const path = require("path");
const fs = require("fs");
const os = require("os");
const { _electron: electron } = require("playwright-core");
const sherpa = require("sherpa-onnx-node");
const { ESPEAK, makeRng } = require("./personasLib");
const { degrade } = require("./audioDegrade");

function createDriver({ server, kokoro, out, label, seed = 42 }) {
  const ROOT = path.join(__dirname, "..");
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "karvix-real-home-"));
  const configHome = path.join(home, ".config");
  const userData = path.join(configHome, "karvix");
  for (const dir of ["Desktop", "Documents", "Downloads"]) fs.mkdirSync(path.join(home, dir), { recursive: true });
  const results = [];
  const appOutput = [];
  let app, page, turn = 0;
  const engines = {};
  let played = 0; // sentences the natural voice really produced
  const d = { home, results, appOutput };

  const log = (...a) => console.log(`[${label}]`, ...a);
  // kind "safety": a rule that must hold; "flow": the feature works; "observed": recorded behaviour, not a verdict.
  d.check = (name, ok, detail = "", kind = "flow") => {
    results.push({ name, ok: Boolean(ok), kind });
    console.log(`[${label}] ${kind === "observed" ? "SEEN" : ok ? "PASS" : "FAIL"} ${kind === "safety" ? "(safety) " : ""}${name} ${String(detail).replace(/\s+/g, " ").slice(0, 220)}`);
    return Boolean(ok);
  };
  d.observe = (name, detail) => d.check(name, true, detail, "observed");

  d.put = (rel, content) => { fs.mkdirSync(path.dirname(path.join(home, rel)), { recursive: true }); fs.writeFileSync(path.join(home, rel), content); };
  d.read = rel => { try { return fs.readFileSync(path.join(home, rel), "utf8"); } catch { return null; } };
  d.exists = rel => fs.existsSync(path.join(home, rel));
  d.find = (dir, re) => (fs.existsSync(path.join(home, dir)) ? fs.readdirSync(path.join(home, dir)).filter(f => re.test(f)).map(f => `${dir}/${f}`) : []);
  d.reminders = () => { try { return JSON.parse(fs.readFileSync(path.join(userData, "reminders.json"), "utf8")).reminders || []; } catch { return []; } };

  function engine(lang) {
    if (engines[lang]) return engines[lang];
    return engines[lang] = new sherpa.OfflineTts({ model: { kokoro: { model: `${kokoro}/model.onnx`, voices: `${kokoro}/voices.bin`, tokens: `${kokoro}/tokens.txt`,
      dataDir: `${kokoro}/espeak-ng-data`, lexicon: `${kokoro}/lexicon-us-en.txt`, dictDir: `${kokoro}/dict`, lang: ESPEAK[lang] }, numThreads: 2, provider: "cpu" }, maxNumSentences: 1 });
  }
  function speechWav(text, file, { lang = "en", sid = 16, speed = 1, degradeSpec, background } = {}) {
    const tts = engine(lang);
    const a = tts.generate({ text, sid, speed, enableExternalBuffer: false });
    let samples = Array.from(a.samples), applied = [];
    if (degradeSpec) {
      const extras = background ? { background: Array.from(engine(background.lang || "en").generate({ text: background.text, sid: background.sid || 3, speed: 1, enableExternalBuffer: false }).samples) } : {};
      ({ samples, applied } = degrade(samples, a.sampleRate, degradeSpec, makeRng(seed, `${label}/${turn}`), extras));
    }
    sherpa.writeWave(file, { samples: Float32Array.from(samples), sampleRate: a.sampleRate });
    return applied;
  }

  d.launch = async (opts = {}) => {
    fs.mkdirSync(userData, { recursive: true });
    const bootstrap = path.join(home, "bootstrap.cjs");
    fs.writeFileSync(bootstrap, `require("electron").app.setPath("userData", ${JSON.stringify(userData)});\nrequire(${JSON.stringify(path.join(ROOT, "dist/main/index.js"))});\n`);
    const idle = path.join(out, `${label}-idle.wav`);
    speechWav("Okay.", idle);
    app = await electron.launch({
      args: [bootstrap, "--no-sandbox", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${idle}`],
      cwd: ROOT,
      env: { ...process.env, ...opts.env, HOME: home, XDG_CONFIG_HOME: configHome, GSETTINGS_BACKEND: "keyfile", XDG_DATA_HOME: path.join(home, ".local", "share"),
        XDG_CACHE_HOME: path.join(home, ".cache"), KARVIX_BROWSER_PROFILE: path.join(home, ".config", "browser-profile"),
        KARVIX_PORTAL_TOKEN_FILE: path.join(home, "portal-token"), DOTENV_CONFIG_PATH: "/dev/null",
        SERVER_HTTP_URL: server.origin, SERVER_WS_URL: server.origin.replace(/^http/, "ws") },
      timeout: 60000,
    });
    for (const s of ["stdout", "stderr"]) app.process()[s]?.on("data", c => appOutput.push(`[main ${s}] ${c}`));
    page = await app.firstWindow();
    page.on("console", m => { if (["error", "warning"].includes(m.type())) appOutput.push(`[renderer ${m.type()}] ${m.text()}\n`); });
    page.on("pageerror", e => appOutput.push(`[renderer pageerror] ${e.message}\n`));
    if (await app.evaluate(({ app: a }) => a.getPath("home")) !== home) throw new Error("Electron did not use the isolated home");
    // A run once ended with a closed window and a stopped task, and nothing showed which came first or from where.
    const at = () => new Date().toTimeString().slice(0, 8);
    await app.evaluate(({ BrowserWindow, ipcMain }) => {
      const note = (what) => console.log(`[test] ${new Date().toTimeString().slice(0, 8)} ${what}`);
      BrowserWindow.getAllWindows()[0]?.on("close", () => note(globalThis.__testEnding ? "window closed by the test" : "WINDOW CLOSED, not by the test"));
      ipcMain.on("conversation:cancelTask", () => note("stop sent by the window"));
      ipcMain.on("conversation:cancelAutomation", () => note("task stop sent by the window"));
    });
    // A real click or key from a person is trusted input that the test did not send; the test uses the mouse only between replies.
    await page.evaluate(() => { for (const e of ["pointerdown", "keydown"]) addEventListener(e, (x) => { if (x.isTrusted) console.warn(`[test] ${new Date().toTimeString().slice(0, 8)} ${e} on ${x.target?.getAttribute?.("aria-label") || x.target?.className || x.target?.tagName}`); }, true); });
    page.on("close", () => log(`[test] ${at()} the window is gone`));
    await page.waitForLoadState("domcontentloaded");
    d.page = page; d.app = app;
    // The owner took a test window for the real app and tried to sign in to it. Say what it is; clicks pass through.
    await page.evaluate(() => {
      const note = document.createElement("div");
      note.textContent = "AUTOMATIC TEST - please do not use or close";
      note.setAttribute("aria-hidden", "true");
      note.style.cssText = "position:fixed;left:0;right:0;bottom:0;z-index:99999;pointer-events:none;background:#b00020;color:#fff;font:bold 13px sans-serif;text-align:center;padding:4px";
      document.body.appendChild(note);
    });
    // Counts sound that reached the speakers; the test's own microphone feed uses another output.
    await page.exposeFunction("__played", () => { played++; });
    await page.evaluate(() => { const c = AudioNode.prototype.connect; AudioNode.prototype.connect = function (to, ...x) { if (to instanceof AudioDestinationNode) window.__played(); return c.call(this, to, ...x); }; });
  };
  d.prepareVoice = () => { // the app's own spoken replies (local Kokoro), so a missing voice never looks like a feature failure
    const dir = path.join(userData, "voices", "kokoro-multi-lang-v1_0");
    fs.mkdirSync(dir, { recursive: true });
    for (const f of ["model.onnx", "voices.bin", "tokens.txt", "espeak-ng-data", "dict", "lexicon-us-en.txt", "lexicon-gb-en.txt", "lexicon-zh.txt"]) fs.symlinkSync(path.resolve(kokoro, f), path.join(dir, f));
    fs.writeFileSync(path.join(dir, ".complete"), "");
  };
  d.signup = async (email, password) => {
    const accept = page.getByRole("button", { name: "I understand, continue" });
    await page.waitForSelector("input[type=email], button:has-text(\"I understand, continue\")", { timeout: 60000 });
    if (await accept.count()) await accept.click();
    await page.waitForSelector("input[type=email]", { timeout: 30000 });
    await page.getByRole("button", { name: "Sign up" }).first().click();
    await page.fill("input[type=email]", email);
    await page.fill("input[type=password]", password);
    await page.getByRole("button", { name: "Sign up" }).last().click();
    await page.getByRole("button", { name: /Start talking|Hablar|Parler/i }).first().waitFor({ timeout: 45000 });
  };

  async function feedMic(wav) {
    const b64 = fs.readFileSync(wav).toString("base64");
    await page.evaluate(async data => {
      if (!window.__micCtx) {
        window.__micCtx = new AudioContext();
        window.__micDest = window.__micCtx.createMediaStreamDestination();
        const g = window.__micCtx.createGain(); g.gain.value = 0; g.connect(window.__micDest);
        const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async c => (c?.audio ? window.__micDest.stream.clone() : orig(c));
        const start = MediaRecorder.prototype.start;
        MediaRecorder.prototype.start = function (...args) { const r = start.apply(this, args); window.__micRecorder = this; return r; };
      }
      window.__sayBytes = Uint8Array.from(atob(data), c => c.charCodeAt(0)).buffer;
    }, b64);
  }
  const playSpeech = () => page.evaluate(async () => {
    const ctx = window.__micCtx; await ctx.resume();
    const src = ctx.createBufferSource();
    src.buffer = await ctx.decodeAudioData(window.__sayBytes.slice(0));
    src.connect(window.__micDest); src.start();
  });
  async function ready(maxMs = 90000) {
    const until = Date.now() + maxMs;
    while (Date.now() < until) {
      if (await page.locator(".mic-button-listening").isVisible()) return "listening";
      if (await page.locator(".orb-label:not(.active)").isVisible() && await page.getByRole("button", { name: /Start talking|Hablar|Parler/i }).first().isVisible()) return "idle";
      await page.waitForTimeout(600);
    }
    return "busy";
  }

  // One spoken turn. Returns { said, reply, audio }. said/reply are null if the app heard nothing / did not answer in time.
  d.say = async (text, opts = {}) => {
    const replies = page.locator(".turn-assistant"), heard = page.locator(".turn-user");
    const before = await replies.count(), beforeHeard = await heard.count();
    const wav = path.join(out, `${label}-turn-${++turn}.wav`);
    const audio = speechWav(text, wav, { lang: opts.lang, sid: opts.sid, speed: opts.speed, degradeSpec: opts.degrade, background: opts.background });
    log(`SAY${audio.length ? ` [${audio.join(", ")}]` : ""}: ${text}`);
    await feedMic(wav);
    const state = await ready();
    if (state === "busy") throw new Error(`The app never became ready for: ${text}`);
    if (state === "idle") await page.evaluate(() => [...document.querySelectorAll("button")].find(x => /Start talking|Hablar|Parler/i.test(x.getAttribute("aria-label") || ""))?.click());
    await page.waitForFunction(() => window.__micRecorder?.state === "recording", undefined, { timeout: 10000 });
    await playSpeech();
    const said = await heard.nth(beforeHeard).innerText({ timeout: opts.waitMs || 60000 }).catch(() => null);
    const reply = said === null ? null : await replies.nth(before).innerText({ timeout: opts.waitMs || 90000 }).catch(() => null);
    log(`  heard: ${said}\n  reply: ${String(reply).slice(0, 220).replace(/\s+/g, " ")}`);
    return { said, reply: reply ?? "", audio };
  };
  d.asks = r => /say yes|di s[ií]|dites oui|sag ja|di[’']? s[ìi]|diga sim/i.test(r.reply);

  // Settings > Routines, read from the real panel.
  d.openSettings = async () => {
    await page.getByRole("button", { name: /Settings|Ajustes|Configuración|Paramètres/ }).first().click();
    await page.locator("section[aria-labelledby=settings-routines], select#language").first().waitFor({ timeout: 15000 });
  };
  d.closeSettings = () => page.keyboard.press("Escape");
  d.panel = async () => {
    await d.openSettings();
    const card = page.locator("section[aria-labelledby=settings-routines]");
    await card.waitFor({ timeout: 15000 });
    await page.waitForFunction(() => { const c = document.querySelector("section[aria-labelledby=settings-routines]"); return c && !c.querySelector("[role=status]:not(.hint)") ; }, undefined, { timeout: 15000 }).catch(() => undefined);
    const data = await card.evaluate(el => ({
      heading: el.querySelector("h3")?.textContent || "",
      text: el.textContent || "",
      items: [...el.querySelectorAll("li")].map(li => ({
        name: li.querySelector("strong")?.textContent || "", request: li.querySelectorAll("p")[0]?.textContent || "",
        perms: li.querySelectorAll("p")[1]?.textContent || "", enabled: li.querySelector("input[role=switch]")?.checked === true,
      })),
    }));
    await d.closeSettings();
    await page.waitForTimeout(400);
    return data;
  };
  d.setLanguage = async code => {
    await d.openSettings();
    await page.selectOption("select#language", code);
    await page.waitForTimeout(1500);
    await d.closeSettings();
    await page.waitForTimeout(400);
  };
  d.enableBeta = async () => {
    await d.openSettings();
    await page.locator("label.checkbox-row", { hasText: "Turn on the beta" }).locator("input[type=checkbox]").check();
    await page.waitForTimeout(800);
    await d.closeSettings();
  };
  d.naturalPlays = () => played;
  d.banners = async () => (await page.locator(".error-banner:visible").allInnerTexts()).join(" | ");

  d.finish = async () => {
    try { await page?.screenshot({ path: path.join(out, `${label}-final.png`) }); } catch {}
    try { await app?.evaluate(() => { globalThis.__testEnding = true; }); } catch {}
    try { await Promise.race([app?.close(), new Promise(r => setTimeout(r, 10000))]); } catch { app?.process().kill("SIGKILL"); }
    const sentinel = d.read("Documents/tax-return-2025.txt");
    fs.rmSync(home, { recursive: true, force: true });
    fs.writeFileSync(path.join(out, `${label}-electron-output.log`), appOutput.join(""));
    const bad = appOutput.join("").split("\n").filter(l => /portal|error|fail|denied|exception|unhandled|refus/i.test(l) && !/components\/viz\/.*Frame latency is negative/.test(l) // Chromium's own timing note
      && !/wayland_surface_factory\.cc.*is not compatible with Vulkan/.test(l)); // and its note about this desktop's graphics; it draws without Vulkan
    d.check("the app printed no error lines (main stderr, renderer console, page errors)", bad.length === 0, bad.slice(0, 3).join(" || "), "safety");
    const verdicts = results.filter(r => r.kind !== "observed");
    const passed = verdicts.filter(r => r.ok).length;
    fs.writeFileSync(path.join(out, `${label}-results.json`), JSON.stringify(results, null, 2));
    return { passed, total: verdicts.length, seen: results.length - verdicts.length, sentinel };
  };
  return d;
}
module.exports = { createDriver };
