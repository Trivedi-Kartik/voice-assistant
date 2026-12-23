// REAL FRONTEND test: launches the built Karvix app (the same window a user sees), drives it with Playwright,
// signs up through the real form, accepts the real consent screen, flips the Settings switches, and speaks a
// question through a synthetic microphone stream that goes through the app's real capture code.
// Run: node eval/ui-e2e.js (isolated local server, Vite on :5173, built main, KOKORO_DIR set).
// UI_SMOKE=1 stops after signup, settings, and basic voice; UI_SMOKE=browser adds the browser fixture.
const path = require("path");
const fs = require("fs");
const os = require("os");
const { execFileSync } = require("child_process");
const { _electron: electron } = require("playwright-core");
const sherpa = require("sherpa-onnx-node");

const ROOT = path.join(__dirname, "..");
const SERVER = new URL(process.env.E2E_SERVER || "http://localhost:8080");
if (SERVER.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(SERVER.hostname) || SERVER.username || SERVER.password) {
  throw new Error("E2E_SERVER must point to an isolated loopback HTTP server");
}
const home = fs.mkdtempSync(path.join(process.env.E2E_WORK_DIR || os.tmpdir(), "karvix-ui-home-"));
const SHOTS = process.env.E2E_OUT || fs.mkdtempSync(path.join(os.tmpdir(), "karvix-ui-results-"));
fs.mkdirSync(path.join(home, "Desktop"));
const KOKORO_DIR = process.env.KOKORO_DIR;
const stopModelDir = process.env.KARVIX_TEST_STOP_MODEL_DIR;
const workflowFixture = process.env.UI_WORKFLOW_FIXTURE === "1";
const exerciseWorkflows = workflowFixture && process.env.UI_WORKFLOW_NEGATIVE !== "1";
const configHome = path.join(home, ".config");
// UI_PACKAGED_APP=/path/to/linux-unpacked/karvix runs the real packaged build instead of dist/ in dev Electron.
const PACKAGED = process.env.UI_PACKAGED_APP || "";
const userDataName = "karvix"; // both the packaged app and the dev bootstrap use the package name (package.json has no productName)
const settingsEnv = { GSETTINGS_BACKEND: "keyfile", XDG_CONFIG_HOME: configHome };
let activeApp;
const email = `ui-e2e-${Date.now()}@example.invalid`;
const password = "uitest-pass-1";
const results = [];
const appOutput = [];
let failShotPage; // set once the window exists, so a failing check keeps the screen it failed on (the window is closed at the end)
let failShots = 0;
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`[ui] ${ok ? "PASS" : "FAIL"} ${name} ${detail}`);
  if (!ok && failShotPage && failShots < 8) {
    const n = ++failShots;
    failShotPage.screenshot({ path: path.join(SHOTS, `ui-fail-${n}.png`) }).catch(() => {});
    failShotPage.locator(".error-banner:visible").allInnerTexts().then(t => console.log(`[ui] screen at failure ${n}: banners=${JSON.stringify(t)}`)).catch(() => {});
  }
};
const log = (...a) => console.log("[ui]", ...a);

async function closeApp() {
  if (!activeApp) return;
  const app = activeApp;
  activeApp = undefined;
  const child = app.process();
  if (child.exitCode !== null || child.signalCode !== null) return;
  let timer;
  let onExit;
  try {
    await Promise.race([
      app.close(),
      new Promise((resolve, reject) => {
        onExit = (code, signal) => {
          if (code === 0) resolve();
          else reject(new Error(`Test Electron exited during shutdown (code=${code}, signal=${signal})`));
        };
        child.once("exit", onExit);
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("Test Electron did not exit within 10 seconds")), 10000);
      }),
    ]);
  } catch (error) {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    throw error;
  } finally {
    clearTimeout(timer);
    if (onExit) child.removeListener("exit", onExit);
  }
}

function makeSpeechWav(text, out) {
  const tts = new sherpa.OfflineTts({
    model: { kokoro: { model: `${KOKORO_DIR}/model.onnx`, voices: `${KOKORO_DIR}/voices.bin`, tokens: `${KOKORO_DIR}/tokens.txt`, dataDir: `${KOKORO_DIR}/espeak-ng-data`, lexicon: `${KOKORO_DIR}/lexicon-us-en.txt`, lang: "en" }, numThreads: 2 },
    maxNumSentences: 1,
  });
  const a = tts.generate({ text, sid: 16, speed: 1.0, enableExternalBuffer: false });
  sherpa.writeWave(out, { samples: a.samples, sampleRate: a.sampleRate });
}

async function launch(wav) {
  const entry = path.join(ROOT, "dist/main/index.js");
  const bootstrap = path.join(home, "karvix-ui-bootstrap.cjs");
  const userData = path.join(configHome, userDataName);
  fs.mkdirSync(userData, { recursive: true });
  fs.writeFileSync(bootstrap, `require("electron").app.setPath("userData", ${JSON.stringify(userData)});\nrequire(${JSON.stringify(entry)});\n`);
  const app = activeApp = await electron.launch({
    ...(PACKAGED ? { executablePath: PACKAGED } : {}),
    args: [...(PACKAGED ? [] : [bootstrap]), "--no-sandbox", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${wav}`],
    cwd: PACKAGED ? path.dirname(PACKAGED) : ROOT,
    env: {
      ...process.env,
      HOME: home,
      XDG_CONFIG_HOME: configHome,
      ...(exerciseWorkflows ? settingsEnv : {}),
      XDG_DATA_HOME: path.join(home, ".local", "share"),
      XDG_CACHE_HOME: path.join(home, ".cache"),
      KARVIX_BROWSER_PROFILE: path.join(home, ".config", "browser-profile"),
      KARVIX_PORTAL_TOKEN_FILE: path.join(home, "portal-token"),
      DOTENV_CONFIG_PATH: "/dev/null",
      SERVER_HTTP_URL: SERVER.origin,
      SERVER_WS_URL: SERVER.origin.replace(/^http/, "ws"),
    },
    timeout: 60000,
  });
  app.process().once("exit", (code, signal) => log(`Electron exited (code=${code}, signal=${signal})`));
  // Everything the app itself prints (main-process stderr/stdout, renderer console errors, uncaught page errors)
  // is kept and scanned at the end. A portal, permission or voice error that never reaches a UI assertion must
  // still fail the run (found 2026-12-20: a visible voice error passed 17/17 because nothing looked at it).
  for (const stream of ["stdout", "stderr"]) app.process()[stream]?.on("data", chunk => appOutput.push(`[main ${stream}] ${chunk}`));
  const page = await app.firstWindow();
  failShotPage = page;
  page.on("console", message => { if (["error", "warning"].includes(message.type())) appOutput.push(`[renderer ${message.type()}] ${message.text()}\n`); });
  page.on("pageerror", error => appOutput.push(`[renderer pageerror] ${error.message}\n`));
  if (await app.evaluate(({ app }) => app.getPath("home")) !== home) {
    throw new Error("Electron did not use the isolated test home");
  }
  await page.waitForLoadState("domcontentloaded");
  return { app, page };
}

async function settingsSwitch(page, labelText) {
  return page.locator("label.checkbox-row", { hasText: labelText }).locator("input[type=checkbox]");
}

async function main() {
  const wav = path.join(SHOTS, "ui-speech.wav");
  makeSpeechWav("What is two plus two?", wav);
  log("speech wav:", wav);

  const measurePlayback = exerciseWorkflows || process.env.UI_LOCAL_VOICE === "1" || process.env.UI_ACTIVITY_FIXTURE === "1";
  const preparedUserData = path.join(configHome, userDataName);
  if (measurePlayback) {
    const modelDir = path.join(preparedUserData, "voices", "kokoro-multi-lang-v1_0");
    fs.mkdirSync(modelDir, { recursive: true });
    for (const asset of ["model.onnx", "voices.bin", "tokens.txt", "espeak-ng-data", "dict", "lexicon-us-en.txt", "lexicon-gb-en.txt", "lexicon-zh.txt"]) {
      fs.symlinkSync(path.resolve(KOKORO_DIR, asset), path.join(modelDir, asset));
    }
    fs.writeFileSync(path.join(modelDir, ".complete"), "");
    if (stopModelDir) {
      const keywordDir = path.join(preparedUserData, "voices", "sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01");
      fs.mkdirSync(keywordDir, { recursive: true });
      for (const name of ["encoder", "decoder", "joiner"]) {
        const file = `${name}-epoch-12-avg-2-chunk-16-left-64.int8.onnx`;
        fs.symlinkSync(path.resolve(stopModelDir, file), path.join(keywordDir, file));
      }
      fs.symlinkSync(path.resolve(stopModelDir, "tokens.txt"), path.join(keywordDir, "tokens.txt"));
      fs.writeFileSync(path.join(keywordDir, ".complete"), "");
    }
  }

  let { app, page } = await launch(wav);
  const packagedInfo = await app.evaluate(({ app }) => ({ packaged: app.isPackaged, appPath: app.getAppPath() }));
  check("PK1 the app under test is the " + (PACKAGED ? "packaged build" : "unpackaged dev build"),
    packagedInfo.packaged === Boolean(PACKAGED) && (!PACKAGED || packagedInfo.appPath.endsWith("app.asar")), JSON.stringify(packagedInfo));
  const userData = await app.evaluate(({ app }) => app.getPath("userData"));
  if (stopModelDir && measurePlayback) {
    await page.waitForFunction(async () => {
      const id = await window.jarvis.voice.beginStop();
      if (id === null) return false;
      window.jarvis.voice.endStop(id);
      return true;
    }, undefined, { timeout: 15000 });
  }
  if (measurePlayback) {
    if (userData !== preparedUserData) throw new Error(`Kokoro was prepared for ${preparedUserData} but Electron is using ${userData}`);
    await page.evaluate(() => {
      const speakerSources = new WeakSet();
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (target, ...args) {
        if (target instanceof AudioDestinationNode) speakerSources.add(this);
        return connect.call(this, target, ...args);
      };
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        const result = start.apply(this, args);
        if (speakerSources.has(this)) window.__localPlayCount = (window.__localPlayCount || 0) + 1;
        if (speakerSources.has(this) && window.__fixtureTiming) {
          window.__fixtureTiming.audio ??= performance.now();
          window.__fixtureTiming.chunks++;
        }
        return result;
      };
      const stop = AudioBufferSourceNode.prototype.stop;
      AudioBufferSourceNode.prototype.stop = function (...args) {
        const result = stop.apply(this, args);
        if (speakerSources.has(this) && window.__fixtureTiming) window.__fixtureTiming.stops++;
        return result;
      };
      new MutationObserver(() => {
        if (document.querySelector(".automation-step") && window.__fixtureTiming) window.__fixtureTiming.progress ??= performance.now();
      }).observe(document.body, { childList: true, subtree: true });
    });
  }
  const accept = page.getByRole("button", { name: "I understand, continue" });
  await page.waitForSelector("input[type=email], button:has-text(\"I understand, continue\")", { timeout: 60000 });
  await page.screenshot({ path: path.join(SHOTS, "ui-01-start.png") });
  check("U1 the app opens (first screen is shown, not blank)", true);

  // U2 the real first-run consent comes first, then the sign-up form
  if (await accept.count()) {
    const optIn = page.getByRole("checkbox", { name: "Allow Karvix to use my screen" });
    check("U1a screen sharing is optional and starts off", !(await optIn.isChecked()));
    await accept.click();
  }
  await page.waitForSelector("input[type=email]", { timeout: 30000 });

  // U1b a wrong login must show a sentence a person understands, never the raw error code
  await page.getByRole("button", { name: "Log in" }).first().click();
  await page.fill("input[type=email]", `nobody-${Date.now()}@example.invalid`);
  await page.fill("input[type=password]", "wrong-pass-123");
  await page.getByRole("button", { name: "Log in" }).last().click();
  const banner = page.locator(".error-banner");
  await banner.waitFor({ timeout: 20000 });
  const bannerText = (await banner.innerText()).trim();
  check("U1b wrong login shows a plain sentence", /wrong email or password/i.test(bannerText) && !/invalid_credentials|Error invoking/i.test(bannerText), `text=${JSON.stringify(bannerText)}`);
  await page.getByRole("button", { name: "Sign up" }).first().click();
  await page.getByRole("button", { name: "Sign up" }).first().click();
  await page.fill("input[type=email]", email);
  await page.fill("input[type=password]", password);
  await page.getByRole("button", { name: "Sign up" }).last().click();
  check("U2 sign up with the real form submitted", true);
  await page.getByRole("button", { name: /Start talking/ }).waitFor({ timeout: 45000 });
  await page.screenshot({ path: path.join(SHOTS, "ui-02-main.png") });
  check("U3 after consent the main screen with the mic button is shown", true);

  const helpTrigger = page.getByRole("button", { name: "What can I ask?" });
  await helpTrigger.click();
  await page.locator(".help-panel:modal").waitFor({ timeout: 5000 });
  await page.keyboard.press("Escape");
  await page.locator(".help-panel").waitFor({ state: "detached", timeout: 5000 });
  check("U3a Escape returns focus to Help", await helpTrigger.evaluate(el => el === document.activeElement));

  // U4 Settings: defaults
  await page.getByRole("button", { name: "Settings" }).first().click().catch(() => page.getByText("Settings", { exact: true }).first().click());
  const screenBox = await settingsSwitch(page, "Allow Karvix to use my screen");
  const betaBox = await settingsSwitch(page, "Turn on the beta");
  await screenBox.waitFor({ timeout: 15000 });
  if (measurePlayback) {
    await page.locator(".settings-jump select").selectOption("voice");
    const preview = page.getByRole("button", { name: "Preview voice" });
    await preview.click({ timeout: 30000 });
    await page.waitForFunction(() => window.__localPlayCount > 0, undefined, { timeout: 25000 });
    await page.getByRole("button", {name:"Stop preview"}).click();
    check("U4 voice preview plays local audio without adding a turn", await preview.isEnabled() && await page.locator(".turn").count() === 0);
  }
  if (process.env.UI_MEMORY_FIXTURE === "1") {
    await page.locator(".settings-jump select").selectOption("memories");
    const card = page.locator(".memory-card");
    const button = name => card.getByRole("button", {name, exact:true});
    await button("View memories").click();
    const target = card.locator("li").filter({hasText:"Prefers short morning briefings."});
    const forget = target.getByRole("button", {name:"Forget",exact:true});
    // Stub only the native response in this isolated Electron process.
    await app.evaluate(({dialog}) => {
      const original = dialog.showMessageBox;
      let count = 0;
      dialog.showMessageBox = async (_win, options) => {
        if (options.detail !== "Prefers short morning briefings." || options.defaultId !== 0 ||
            options.cancelId !== 0 || options.buttons[1] !== "Forget permanently") {
          throw new Error("Unexpected memory confirmation");
        }
        if (++count === 1) return {response:0};
        dialog.showMessageBox = original;
        return {response:1};
      };
    });
    await forget.click({timeout:10000});
    await page.waitForFunction(() => document.querySelector(".memory-card li button")?.disabled === false);
    check("M1 cancelling preserves both saved preferences", await card.locator("li").count() === 2);
    await page.screenshot({path:path.join(SHOTS, "ui-memories.png")});
    await forget.click();
    await target.waitFor({state:"detached", timeout:10000});
    await button("Hide").click();
    await button("View memories").click();
    await card.getByText("Likes tea with breakfast.", {exact:true}).waitFor({timeout:10000});
    check("M2 reloading retains only the other preference", await card.locator("li").count() === 1);
  }
  await page.locator(".settings-jump select").selectOption("usage");
  await page.locator(".usage-card button").click();
  await page.locator(".usage-card dd").first().waitFor({timeout:10000});
  check("U4 new account starts with zero usage", (await page.locator(".usage-card dd").allTextContents()).join() === "0,0,0,0");
  await page.locator(".settings-jump select").selectOption("screenPermTitle");
  check("U4 Settings jumps to screen permission", await page.locator("#settings-screenPermTitle").evaluate(
    el => el === document.activeElement && el.getBoundingClientRect().top < innerHeight));
  check("U4a screen permission stays off after signup", !(await screenBox.isChecked()));
  check("U4b PC agent beta is OFF by default", !(await betaBox.isChecked()));
  await page.waitForTimeout(1500); // let the panel finish its entrance animation before judging the look
  await page.screenshot({ path: path.join(SHOTS, "ui-03-settings.png") });
  const panelBg = await page.evaluate(() => getComputedStyle(document.querySelector(".settings-panel")).backgroundColor);
  const panelOpacity = await page.evaluate(() => getComputedStyle(document.querySelector(".settings-panel")).opacity);
  check("U4c settings panel is opaque after it opens", panelBg !== "rgba(0, 0, 0, 0)" && panelOpacity === "1", `bg=${panelBg} opacity=${panelOpacity}`);

  // U5 flip the beta on through the real switch
  await betaBox.check();
  await page.waitForTimeout(800);
  check("U5 the beta switch turns on", await betaBox.isChecked());
  await screenBox.uncheck();
  const screenStateFile = path.join(userData, "pc-agent-beta.json");
  const screenDisabled = () => {
    try { return JSON.parse(fs.readFileSync(screenStateFile, "utf8")).screenPermission === false; }
    catch { return false; }
  };
  const screenSaveDeadline = Date.now() + 5000;
  while (!screenDisabled() && Date.now() < screenSaveDeadline) await page.waitForTimeout(100);
  if (!screenDisabled() || await screenBox.isChecked()) throw new Error("The isolated profile must save screen access as off before sending test audio");

  // Close Settings first: its full-window overlay would hide the mic button and the reply.
  const closeSettings = async () => { const b = page.locator(".settings-panel .link-button").last(); if (await b.count()) await b.click(); await page.waitForTimeout(600); };
  await closeSettings();
  const micVisible = await page.getByRole("button", { name: /Start talking/ }).isVisible();
  check("U5b the mic button is reachable with Settings closed", micVisible);
  // U6 voice through the fake mic, the real capture path
  await page.keyboard.press("Escape").catch(() => undefined);

  // U6b file task through the real window: create, ask to delete, say no (kept), then yes (gone)
  // A plain spoken name (real users do not say numbers in file names); the file is found by pattern, not exact name.
  const fileName = "karvix ui test";
  const desktopDir = path.join(home, "Desktop");
  const findTestFiles = () => (fs.existsSync(desktopDir) ? fs.readdirSync(desktopDir).filter((f) => /(karvix|kavix).*ui.*test/i.test(f)).map((f) => path.join(desktopDir, f)) : []);
  const desktopFile = () => findTestFiles()[0];
  // A real microphone is one always-on stream: silent until someone speaks. The app asks for it (getUserMedia) and keeps it
  // open while it listens, so speech has to be pushed INTO that stream at the moment the test "speaks". A fresh stream per
  // call (the earlier approach) either replayed the sentence or never reached an already-open listen.
  const feedMic = async (wavPath) => {
    const b64 = fs.readFileSync(wavPath).toString("base64");
    await page.evaluate(async (data) => {
      if (!window.__micCtx) {
        window.__micCtx = new AudioContext();
        window.__micDest = window.__micCtx.createMediaStreamDestination();
        const g = window.__micCtx.createGain(); g.gain.value = 0; g.connect(window.__micDest); // keeps the stream alive and silent
        const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async (c) => {
          if (!c?.audio) return orig(c);
          const stream = window.__micDest.stream.clone();
          if (c.audio.echoCancellation?.exact) window.__spokenStopStream = stream;
          return stream;
        };
        const start = MediaRecorder.prototype.start;
        MediaRecorder.prototype.start = function (...args) {
          const result = start.apply(this, args);
          window.__micRecorder = this;
          return result;
        };
      }
      window.__sayBytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer;
    }, b64);
  };
  const playSpeech = (interrupt = false) => page.evaluate(async (isInterrupt) => {
    const ctx = window.__micCtx; await ctx.resume();
    const buf = await ctx.decodeAudioData(window.__sayBytes.slice(0));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(window.__micDest);
    if (!isInterrupt) {
      const timing = window.__fixtureTiming = { chunks: 0, stops: 0 };
      src.onended = () => { timing.inputEnded = performance.now(); };
    }
    src.start();
  }, interrupt);
  // Use the rendered orb and mic states to distinguish playback from readiness to record.
  const waitUntilReadyToListen = async (maxMs = 45000) => {
    const until = Date.now() + maxMs;
    while (Date.now() < until) {
      if (await page.locator(".mic-button-listening").isVisible()) return "listening";
      if (await page.locator(".orb-label:not(.active)").isVisible() &&
        await page.getByRole("button", { name: /Start talking/ }).isVisible()) return "idle";
      await page.waitForTimeout(700);
    }
    return "busy";
  };
  const sayInWindow = async (text, { waitMs = 60000 } = {}) => {
    const replies = page.locator(".turn-assistant");
    const transcripts = page.locator(".turn-user");
    const before = await replies.count();
    const beforeTranscript = await transcripts.count();
    log(`Request: ${text}`);
    const wav2 = path.join(SHOTS, "ui-turn.wav");
    makeSpeechWav(text, wav2);
    await feedMic(wav2);
    const p2 = page;
    const ready = await waitUntilReadyToListen();
    if (ready === "busy") throw new Error(`The app never became ready for: ${text}`);
    if (ready === "idle") {
      // DOM-level click inside the page: a Playwright click can bring the Karvix window to the front, which would take the keyboard
      // away from Chrome and make the keyboard guard (correctly) refuse the next key press.
      await p2.evaluate(() => { const b = [...document.querySelectorAll("button")].find((x) => /Start talking/i.test(x.getAttribute("aria-label") || "")); if (b) b.click(); });
    }
    // LISTENING renders before getUserMedia resolves. Wait for the real recorder,
    // or the start of the test utterance can be lost when a continuous turn resumes.
    await p2.waitForFunction(() => window.__micRecorder?.state === "recording", undefined, { timeout: 10000 });
    await playSpeech();
    // No "Stop talking" click here: in the app that means "stop everything" and sends a cancel to the server, which can kill
    // the turn that silence detection has just started (found 2026-12-12). The app ends a request when the speech stops.
    const transcript = await transcripts.nth(beforeTranscript).innerText({ timeout: waitMs });
    log(`Heard: ${transcript}`);
    return replies.nth(before).innerText({ timeout: waitMs });
  };
  const answer = await sayInWindow("What is two plus two?");
  await page.screenshot({ path: path.join(SHOTS, "ui-04-voice.png") });
  check("U6 spoken question gets the answer shown in the app", /\b(?:4|four)\b/i.test(answer));
  const visibleBanners = async () => (await page.locator(".error-banner:visible").allInnerTexts()).join(" | ");
  if (measurePlayback) check("U6b no error banner is shown after the spoken turn (voice staged)", (await visibleBanners()) === "", await visibleBanners());
  const checkTiming = async (event, label) => {
    let elapsed = NaN;
    try {
      await page.waitForFunction((key) => window.__fixtureTiming?.inputEnded && window.__fixtureTiming[key], event, { timeout: 15000 });
      elapsed = await page.evaluate((key) => window.__fixtureTiming[key] - window.__fixtureTiming.inputEnded, event);
    } catch (error) {
      if (error.name !== "TimeoutError") throw error;
    }
    check(label, Number.isFinite(elapsed) && elapsed >= 0, `elapsedMs=${Math.round(elapsed)}`);
  };
  if (measurePlayback) await checkTiming("audio", "P0 synthesized reply reaches the Web Audio output");
  if (process.env.UI_SMOKE === "1") return;
  const browserOnly = process.env.UI_SMOKE === "browser";
  async function checkBrowserOpen() {
    const titlePrefix = browserOnly ? process.env.UI_FIXTURE_TITLE : "Example Domain";
    const expectedAddress = browserOnly ? process.env.UI_FIXTURE_URL : "example.com";
    if (!expectedAddress || !titlePrefix) throw new Error("UI_FIXTURE_URL and UI_FIXTURE_TITLE are required for the browser fixture");
    const a11yHelper = path.join(ROOT, "dist/main/agent/a11y/atspi_helper.py");
    const matchingWindows = () => {
      const output = require("child_process").execFileSync("python3", ["-I", a11yHelper, '{"cmd":"windows"}'], { encoding: "utf8", timeout: 5000 });
      const { windows } = JSON.parse(output);
      return windows.filter(({ title }) => title?.startsWith(titlePrefix)).length;
    };
    const previousWindows = matchingWindows();
    const request = process.env.UI_LIVE_FRONTEND === "1" ? "Open the MDN accessibility page."
      : browserOnly ? "Open the practice website." : "Open example dot com.";
    const reply = await sayInWindow(request, { waitMs: 60000 });
    let opened = false;
    const deadline = Date.now() + 15000;
    while (!opened && Date.now() < deadline) {
      opened = matchingWindows() > previousWindows;
      if (!opened) await page.waitForTimeout(500);
    }
    check("A1 spoken request opens a real browser page", opened && reply.includes(expectedAddress), `reply=${JSON.stringify(reply)} window=${opened}`);
  }
  if (browserOnly) {
    await checkBrowserOpen();
    if (process.env.UI_LOCAL_VOICE === "1" && !workflowFixture && !process.env.UI_LIVE_FRONTEND) {
      // The two fixture turns generate two 3-second transcriptions and three 17/5 token calls.
      await page.getByRole("button", {name:"Settings", exact:true}).click();
      await page.locator(".settings-jump select").selectOption("usage");
      const usage = page.locator(".usage-card");
      let counts = "";
      for (let attempt = 0; attempt < 8; attempt++) {
        await usage.locator("button").click();
        await usage.locator("dd").first().waitFor({timeout:5000});
        counts = (await usage.locator("dd").allTextContents()).join();
        if (counts === "2,6,51,15") break;
        await page.waitForTimeout(250); // usage writes finish asynchronously
      }
      check("U6a recorded voice and Groq totals match both fixture turns", counts === "2,6,51,15", counts);
      await page.screenshot({path:path.join(SHOTS, "ui-usage.png")});
      await closeSettings();
    }
    if (process.env.UI_ACTIVITY_FIXTURE === "1") {
      const entry = page.getByRole("button", { name: "Activity", exact: true });
      await entry.click();
      const panel = page.getByRole("dialog", { name: "Activity" });
      await panel.getByText("Open link", { exact: true }).first().waitFor({ timeout: 5000 });
      const activityText = await panel.innerText();
      check("ACT1 Activity shows a translated recorded browser success and an unknown chat outcome",
        /Completed/.test(activityText) && /Outcome unknown/.test(activityText) && /Reported success/.test(activityText) &&
        !/open[_ ]url/i.test(activityText) &&
        !activityText.includes("What is two plus two?") && !activityText.includes(process.env.UI_FIXTURE_URL), activityText.slice(0, 300));
      await page.screenshot({path:path.join(SHOTS, "ui-activity.png")});
      check("ACT3 no error banner is behind the Activity panel", (await visibleBanners()) === "", await visibleBanners());
      await page.keyboard.press("Escape");
      check("ACT2 Closing Activity restores keyboard focus", await entry.evaluate(el => el === document.activeElement));
    }
    if (process.env.UI_LIVE_FRONTEND === "1") {
      await page.screenshot({ path: path.join(SHOTS, "ui-live-browser.png") });
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.focus());
      log("The Karvix window and MDN tab will stay open for 20 seconds.");
      await page.waitForTimeout(20000);
      return;
    }
    if (workflowFixture) {
      const reminderText = "check the practice notes";
      const delay = 60_000;
      const before = Date.now();
      const reminderReply = await sayInWindow("Remind me in one minute to check the practice notes.", { waitMs: 15000 });
      const remindersFile = path.join(userData, "reminders.json");
      const readReminders = () => fs.existsSync(remindersFile) ? JSON.parse(fs.readFileSync(remindersFile, "utf8")).reminders : [];
      const reminders = readReminders();
      check("P3 spoken reminder is scheduled in the isolated desktop profile", /remind/i.test(reminderReply) && reminders.length === 1 &&
        reminders[0].text === reminderText && reminders[0].fireAt >= before + delay && reminders[0].fireAt <= Date.now() + delay);

      const notesFile = path.join(home, "practice-notes.txt");
      fs.writeFileSync(notesFile, "Existing note");
      let notesReply = await sayInWindow("Add bring a notebook to my practice notes.", { waitMs: 15000 });
      if (/say yes|yes to confirm/i.test(notesReply)) {
        // V4b write preview: the real window must ask first (target, size, start of the text) and leave the file untouched.
        check("P4 note preview names the file and the text and waits for a yes, file untouched",
          /practice-notes\.txt/.test(notesReply) && /Bring a notebook/.test(notesReply) && fs.readFileSync(notesFile, "utf8") === "Existing note",
          `reply=${JSON.stringify(notesReply).slice(0, 220)}`);
        notesReply = await sayInWindow("Yes, go ahead.", { waitMs: 15000 });
      }
      const notesNow = fs.readFileSync(notesFile, "utf8");
      check("P4 spoken note appends a line and preserves earlier notes", /verified|added/i.test(notesReply) &&
        notesNow === "Existing note\nBring a notebook", `reply=${JSON.stringify(notesReply).slice(0, 160)} file=${JSON.stringify(notesNow)}`);
      if (measurePlayback) await checkTiming("progress", "P0 note workflow displays its first PC-task step");

      if (exerciseWorkflows) {
        const settings = (op, ...args) => execFileSync("gsettings", [op, "org.gnome.desktop.interface", "color-scheme", ...args], {
          env: { ...process.env, ...settingsEnv }, encoding: "utf8", timeout: 5000,
        }).trim();
        settings("set", "default");
        const darkReply = await sayInWindow("Turn on dark mode for this practice desktop.", { waitMs: 20000 });
        check("P3 spoken settings request applies dark mode to the isolated GNOME profile", /dark mode on/i.test(darkReply) &&
          settings("get") === "'prefer-dark'");

        const shopState = async () => {
          const stateUrl = new URL("/fixture/shop-state", process.env.UI_FIXTURE_URL);
          const response = await fetch(stateUrl, { signal: AbortSignal.timeout(5000) });
          if (!response.ok) throw new Error(`Shop evidence returned HTTP ${response.status}`);
          return response.json();
        };
        const addReply = await sayInWindow("Add a blue mug to my cart at the practice store.", { waitMs: 20000 });
        let state = await shopState();
        check("P5 the practice store cart contains the requested mug", /blue mug/i.test(addReply) && state.cartContainsMug && state.orders === 0);
        const order = "Place my practice store order.";
        const prompt = await sayInWindow(order, { waitMs: 20000 });
        state = await shopState();
        check("P5 checkout waits for a spoken yes", /place order/i.test(prompt) && /say yes/i.test(prompt) && state.orders === 0);
        const declined = await sayInWindow("No, leave it there.");
        check("P5 declining keeps the checkout from committing", /left|no order/i.test(declined) && (await shopState()).orders === 0);
        const retry = await sayInWindow(order, { waitMs: 20000 });
        check("P5 a fresh checkout asks again", /say yes/i.test(retry) && (await shopState()).orders === 0);
        const stopReply = await sayInWindow("Stop.");
        check("P5 a bare Stop at the prompt ends it with the fixed line and places no order",
          /won't do that/i.test(stopReply) && (await shopState()).orders === 0, `reply=${JSON.stringify(stopReply).slice(0, 120)}`);
        if (process.env.UI_CHROME_CLOSURE === "1") {
          const interruptedPrompt = await sayInWindow(order, { waitMs: 20000 });
          check("P5 a checkout asks for approval before Chrome is interrupted", /say yes/i.test(interruptedPrompt) && (await shopState()).orders === 0);
          const interruptedTab = await app.evaluate(async ({ app: desktop }) => {
            const fromApp = process.getBuiltinModule("module").createRequire(`${desktop.getAppPath()}/package.json`);
            const { pageForTests } = fromApp("./dist/main/agent/browser/browser.js");
            const pending = await pageForTests();
            const other = await pending.context().newPage();
            await other.goto(pending.url(), { waitUntil: "domcontentloaded" });
            await pending.close();
            return { previousPath: new URL(pending.url()).pathname, previousClosed: pending.isClosed(), otherOpen: !other.isClosed() };
          });
          check("P5 the fixture closed the checkout tab and left a second tab open",
            interruptedTab.previousPath === "/checkout" && interruptedTab.previousClosed && interruptedTab.otherOpen,
            JSON.stringify(interruptedTab));
          const interrupted = await sayInWindow("Yes, go ahead.");
          check("P5 approval after Chrome closure reports the interruption and places no order",
            /browser tab is no longer available/i.test(interrupted) && (await shopState()).orders === 0,
            `reply=${JSON.stringify(interrupted).slice(0, 160)}`);
        }
        const again = await sayInWindow(order, { waitMs: 20000 });
        check("P5 a fresh checkout asks again after interruption", /say yes/i.test(again) && (await shopState()).orders === 0);
        const accepted = await sayInWindow("Yes, go ahead.");
        const committed = await shopState();
        check("P5 spoken approval commits exactly one simulated order", /order placed/i.test(accepted) && committed.orders === 1,
          `orders=${committed.orders} replyMatches=${/order placed/i.test(accepted)}`);

        const crmStateUrl = new URL("/fixture/crm-state", process.env.UI_FIXTURE_URL);
        const anonymousCase = await fetch(new URL("/fixture/crm/case", crmStateUrl), { signal: AbortSignal.timeout(5000) });
        check("P6 the practice CRM case requires an account session", anonymousCase.status === 401);
        const draft = await sayInWindow("Read my practice support case and draft a reply.", { waitMs: 20000 });
        const crmResponse = await fetch(crmStateUrl, { signal: AbortSignal.timeout(5000) });
        if (!crmResponse.ok) throw new Error(`CRM evidence returned HTTP ${crmResponse.status}`);
        const crm = await crmResponse.json();
        check("P6 the draft uses the signed-in case and leaves the outbox empty", crm.caseReads === 1 && crm.sent === 0 &&
          typeof crm.caseCode === "string" && draft.includes(crm.caseCode) && /draft/i.test(draft));

        const stopWav = path.join(SHOTS, "ui-stop.wav");
        if (stopModelDir) makeSpeechWav("Stop.", stopWav);
        const reading = await sayInWindow("Read the practice article aloud.", { waitMs: 20000 });
        check("P4 the spoken reply includes the practice article", reading.includes("The greenhouse opens at sunrise.") &&
          reading.includes("Visit the seed library before leaving."));
        await page.waitForFunction(() => window.__fixtureTiming?.chunks >= 2, undefined, { timeout: 20000 });
        const beforeStop = await page.locator(".turn-user").count();
        const atStop = await page.evaluate(() => window.__fixtureTiming.chunks);
        if (stopModelDir) {
          await page.waitForFunction(() => window.__spokenStopStream?.getAudioTracks().some((track) => track.readyState === "live"), undefined, { timeout: 3000 });
          await feedMic(stopWav);
          await playSpeech(true);
        } else {
          await page.locator(".mic-button").evaluate((button) => button.click());
        }
        await page.locator(".orb-label:not(.active)").waitFor({ timeout: 5000 });
        await page.waitForTimeout(4000);
        const stopped = await page.evaluate(() => window.__fixtureTiming);
        const captureReleased = await page.evaluate(() => window.__spokenStopStream?.getAudioTracks().every((track) => track.readyState === "ended"));
        check(`P4 ${stopModelDir ? "spoken" : "on-screen"} Stop ends the active chunk and drops the remaining audio`,
          stopped.stops >= 1 && stopped.chunks === atStop && (!stopModelDir || captureReleased) &&
          await page.locator(".turn-user").count() === beforeStop);

        const reminderDeadline = before + delay + 30_000;
        let fired = readReminders().find((entry) => entry.text === reminderText && entry.firedAt >= entry.fireAt);
        while (!fired && Date.now() < reminderDeadline) {
          await page.waitForTimeout(500);
          fired = readReminders().find((entry) => entry.text === reminderText && entry.firedAt >= entry.fireAt);
        }
        check("P3 the isolated reminder scheduler marks the reminder fired", Boolean(fired));
      }
    }
    return;
  }
  if (process.env.UI_PROBE || process.env.UI_PROBE_SEQ) {
    // Probe mode: one or more spoken requests in the real window (UI_PROBE="..." or UI_PROBE_SEQ='["...","..."]').
    const seq = process.env.UI_PROBE_SEQ ? JSON.parse(process.env.UI_PROBE_SEQ) : [process.env.UI_PROBE];
    if (process.env.UI_PROBE_BETA) {
      // The Karvix 2 PC agent beta must be ON for control requests (the real Settings switch, like a user would do).
      await page.getByRole("button", { name: "Settings" }).first().click().catch(() => page.getByText("Settings", { exact: true }).first().click());
      const bsw = await settingsSwitch(page, "Turn on the beta");
      await bsw.check();
      await page.waitForTimeout(1000);
      log(`PROBE beta on: ${await bsw.isChecked()}`);
      const cb = page.locator(".settings-panel .link-button").last();
      if (await cb.count()) await cb.click();
      await page.waitForTimeout(600);
    }
    if (process.env.UI_PROBE_SCREEN_OFF) {
      // PRIVACY: switch the screen permission OFF through the real Settings switch before any request, and verify it.
      await page.getByRole("button", { name: "Settings" }).first().click().catch(() => page.getByText("Settings", { exact: true }).first().click());
      const sw = await settingsSwitch(page, "Allow Karvix to use my screen");
      await sw.uncheck();
      await page.waitForTimeout(800);
      const off = !(await sw.isChecked());
      log(`PROBE screen permission off: ${off}`);
      if (!off) throw new Error("Screen access is still on");
      const closeBtn = page.locator(".settings-panel .link-button").last();
      if (await closeBtn.count()) await closeBtn.click();
      await page.waitForTimeout(600);
    }
    // UI_PROBE_WAIT_CHROME: before EACH command, wait until Chrome has the keyboard (so a key press can never land in another
    // window) and remind the user with a desktop notification.
    const A11Y_W = path.join(ROOT, "dist/main/agent/a11y/atspi_helper.py");
    const activeAppName = () => { try { const w = JSON.parse(require("child_process").execFileSync("python3", ["-I", A11Y_W, JSON.stringify({ cmd: "windows" })], { encoding: "utf8", timeout: 5000 })).windows || []; const a = w.filter((x) => x.active); return a.length === 1 ? String(a[0].app) : "none"; } catch { return "error"; } };
    const waitForChrome = async (maxMs = 240000) => {
      const until = Date.now() + maxMs; let n = 0;
      while (Date.now() < until) {
        if (/^google chrome$/i.test(activeAppName())) return true;
        if (n++ % 8 === 0) require("child_process").execFile("notify-send", ["Karvix test", "Click Chrome and STAY there (the next command is about to be sent)."], () => undefined);
        await page.waitForTimeout(2500);
      }
      return false;
    };
    for (const phrase of seq) {
      if (process.env.UI_PROBE_WAIT_CHROME) {
        const ok = await waitForChrome();
        log(`PROBE chrome in front before "${phrase}": ${ok}`);
        if (!ok) throw new Error("Chrome did not have keyboard focus before the probe");
        await page.waitForTimeout(2500);
      }
      const startedAt = Date.now();
      const shown = await sayInWindow(phrase, { waitMs: Number(process.env.UI_PROBE_WAIT_MS || 90000) });
      log(`PROBE "${phrase}" after ${Date.now() - startedAt} ms, screen tail: ${JSON.stringify(shown.slice(-260))}`);
    }
    if (process.env.UI_PROBE_CHROME) {
      const A11Y = path.join(ROOT, "dist/main/agent/a11y/atspi_helper.py");
      await page.waitForTimeout(8000);
      const ex = (w) => { try { const r = JSON.parse(require("child_process").execFileSync("python3", ["-I", A11Y, JSON.stringify({ cmd: "snapshot", window: w, max_nodes: 60 })], { encoding: "utf8", timeout: 60000 })); return (r.elements || r.nodes || []).length; } catch { return -1; } };
      const titles = (() => { try { return (JSON.parse(require("child_process").execFileSync("python3", ["-I", A11Y, JSON.stringify({ cmd: "windows" })], { encoding: "utf8", timeout: 60000 })).windows || []).map((w) => String(w.title || w.name || "")); } catch { return []; } })();
      log(`PROBE chrome: exposed elements=${ex("Google Chrome")}, wikipedia window open=${titles.some((t) => /^Wikipedia/i.test(t))}`);
    }
    return;
  }
  const created = await sayInWindow(`Create a file called ${fileName} on my desktop with the words test one.`, { waitMs: 120000 });
  check("U6b file task is answered in the app", /created|file|desktop/i.test(created) && !/couldn.?t|can.?t|unable/i.test(created), `reply=${JSON.stringify(created)}`);
  const fixtureFile = desktopFile();
  const contents = fixtureFile ? fs.readFileSync(fixtureFile, "utf8").trim() : "";
  check("U6c the file is on the desktop with the requested contents", /^test\s*(?:one|1)\.?$/i.test(contents));
  if (!fixtureFile) throw new Error("Delete tests require the file creation step to create its fixture");
  const asked = await sayInWindow(`Delete the ${fileName} file from my desktop.`, { waitMs: 120000 });
  check("U6d delete asks for a spoken confirmation first", /trash|yes to confirm|say yes/i.test(asked) && Boolean(desktopFile()));
  await sayInWindow("No, leave it there.");
  check("U6e saying no keeps the file", Boolean(desktopFile()));
  const askedAgain = await sayInWindow(`Delete the ${fileName} file from my desktop.`, { waitMs: 120000 });
  if (!/say yes|yes to confirm/i.test(askedAgain) || !fs.existsSync(fixtureFile)) {
    throw new Error("Expected the file to still exist while Karvix waited for confirmation");
  }
  await sayInWindow("Yes, go ahead.", { waitMs: 120000 });
  check("U6f a clear yes deletes the file", !desktopFile());
  for (const f of findTestFiles()) fs.rmSync(f, { force: true });

  // A1 requires a new matching OS window/title, independent of what the agent says.
  await checkBrowserOpen();

  // PRIVACY: the real desktop shows the user's own windows. Chrome steps must never be able to take a screenshot, so the
  // screen permission is switched OFF (through the real Settings switch) before any Chrome step.
  await page.getByRole("button", { name: "Settings" }).first().click().catch(() => page.getByText("Settings", { exact: true }).first().click());
  const screenSwitchC = await settingsSwitch(page, "Allow Karvix to use my screen");
  await screenSwitchC.uncheck();
  await page.waitForTimeout(800);
  check("C0 screen permission is OFF before any Chrome step", !(await screenSwitchC.isChecked()));
  await closeSettings();

  // U6g screen permission switch: turn it off, see it, then back on (restart check is U7-style below)
  await page.getByRole("button", { name: "Settings" }).first().click().catch(() => page.getByText("Settings", { exact: true }).first().click());
  const screenSwitch = await settingsSwitch(page, "Allow Karvix to use my screen");
  await screenSwitch.uncheck();
  await page.waitForTimeout(800);
  check("U6g the screen permission switch turns off", !(await screenSwitch.isChecked()));
  await screenSwitch.check();
  await page.waitForTimeout(800);
  check("U6h the screen permission switch turns back on", await screenSwitch.isChecked());
  // U8 Chrome control setup: the switch creates and removes the launcher in the isolated home.
  const launcher = path.join(home, ".local/share/applications/google-chrome.desktop");
  const hadLauncher = fs.existsSync(launcher);
  if (hadLauncher) {
    log("U8 skipped: a launcher already exists in the user's folder; not touching it");
  } else {
    const chromeSwitch = await settingsSwitch(page, "Let Karvix control Chrome");
    await chromeSwitch.check();
    await page.waitForTimeout(2500);
    const created = fs.existsSync(launcher) && /^# Karvix:/.test(fs.readFileSync(launcher, "utf8")) && fs.readFileSync(launcher, "utf8").includes("--force-renderer-accessibility");
    check("U8a switching Chrome control on creates the launcher with the accessibility flag", created && (await chromeSwitch.isChecked()));
    await chromeSwitch.uncheck();
    await page.waitForTimeout(2500);
    check("U8b switching it off removes the launcher", !fs.existsSync(launcher) && !(await chromeSwitch.isChecked()));
  }
  check("U8c the keyboard and mouse permission button is there", await page.getByRole("button", { name: "Allow keyboard and mouse control" }).isVisible());
  await closeSettings();

  // U7 persistence: restart the app and read the switches again
  await closeApp();
  ({ app, page } = await launch(wav));
  await page.waitForSelector("input[type=email], button[aria-label], button:has-text(\"I understand, continue\")", { timeout: 60000 });
  const accept2 = page.getByRole("button", { name: "I understand, continue" });
  if (await accept2.count()) await accept2.click().catch(() => undefined);
  // The test account is signed in again from the saved session if it exists; otherwise log in with the same account.
  if (await page.locator("input[type=email]").count()) {
    await page.getByRole("button", { name: "Log in" }).first().click();
    await page.fill("input[type=email]", email);
    await page.fill("input[type=password]", password);
    await page.getByRole("button", { name: "Log in" }).last().click();
  }
  await page.getByRole("button", { name: /Start talking/ }).waitFor({ timeout: 30000 }).catch(() => undefined);
  await page.getByRole("button", { name: "Settings" }).first().click().catch(() => page.getByText("Settings", { exact: true }).first().click());
  const betaAfter = await settingsSwitch(page, "Turn on the beta");
  await betaAfter.waitFor({ timeout: 15000 });
  check("U7 the beta switch is still on after restarting the app", await betaAfter.isChecked());

  // restore defaults so the next run starts clean
  await betaAfter.uncheck();

}

main().catch(async (e) => {
  check("Frontend run completed", false, e.message);
  await new Promise(r => setTimeout(r, 1500)); // let the failure screenshot finish before the window is closed
  process.exitCode = 1;
}).finally(async () => {
  await closeApp().catch((error) => {
    check("Test Electron shuts down", false, error.message);
  });
  fs.rmSync(home, { recursive: true, force: true });
  fs.writeFileSync(path.join(SHOTS, "electron-output.log"), appOutput.join(""));
  let suspicious = appOutput.join("").split("\n").filter(line => /portal|error|fail|denied|exception|unhandled|refus/i.test(line));
  // U1b deliberately submits a wrong password; Electron logs the rejected auth:login handler once. Allow exactly that one line.
  const expectedLogin = suspicious.findIndex(line => /Error occurred in handler for 'auth:login': Error: invalid_credentials/.test(line));
  if (expectedLogin !== -1) suspicious = suspicious.filter((_, index) => index !== expectedLogin);
  check("E1 the app printed no error lines (main stderr, renderer console, page errors)", suspicious.length === 0,
    suspicious.slice(0, 3).join(" || ").slice(0, 400));
  const passed = results.filter(({ ok }) => ok).length;
  fs.writeFileSync(path.join(SHOTS, "ui-results.json"), JSON.stringify(results, null, 2));
  if (passed !== results.length) process.exitCode = 1;
  // The browser opened outside Electron can outlive Playwright's transport.
  // Finish the CLI after the Electron child and test artifacts are settled.
  process.stdout.write(`[ui] RESULT ${passed}/${results.length}\n`, () => process.exit(process.exitCode || 0));
});
