// Pictures of every screen at several window sizes, with stand-in data: no account, server, Groq or microphone.
// Usage: node eval/screens.js <folder> [size,size] [screen,screen] [language] [light|dark]
// Also prints a line for anything cut off or wider than its window.
const fs = require("node:fs"), path = require("node:path");
const { build } = require("esbuild");
const { chromium } = require("playwright-core");
const [out, sizes = "480x760,1100x720,1920x915", names = "login,consent,home,chat,settings,help,activity", language = "en", theme = "light"] = process.argv.slice(2);
const renderer = process.env.KARVIX_RENDERER || path.join(__dirname, "../src/renderer"); // another folder: compare two versions

function standIn({ screen, language }) {
  const listeners = {};
  const known = {
    platform: "linux",
    "consent.hasConsented": screen !== "consent",
    "auth.getSession": { loggedIn: screen !== "login", language },
    "auth.getMemories": { items: [], next: null },
    "auth.getActivity": [1, 2, 3].map((n) => ({ id: `${n}`, startedAt: `2026-12-26T0${n}:00:00Z`, outcome: n === 2 ? "stopped" : "completed", actions: [{ name: "open_url", ok: true }, { name: "pc_task", ok: n !== 2 }], truncated: false })),
    "voice.status": "ready", "voice.synthesize": null, "customApps.list": [], "pcAgent.get": true, "browserLink.connected": true,
    "chromeControl.get": false, "screenPermission.get": false, "planner.get": { providers: [], current: null },
  };
  const at = (name) => new Proxy(() => undefined, {
    get: (_t, key) => { const full = name ? `${name}.${String(key)}` : String(key); return full === "platform" ? "linux" : at(full); },
    apply: (_t, _s, args) => {
      if (/\.on[A-Z]/.test(name)) { listeners[name] = args[0]; return () => undefined; }
      return Promise.resolve(known[name]);
    },
  });
  window.jarvis = at("");
  window.emit = (name, ...args) => listeners[name]?.(...args);
}

async function bundle() {
  const { outputFiles } = await build({ entryPoints: [path.join(renderer, "main.tsx")], bundle: true, write: false, outdir: "x", jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' }, loader: { ".svg": "dataurl", ".png": "dataurl", ".woff2": "dataurl" }, logLevel: "error" });
  const js = outputFiles.find((f) => f.path.endsWith(".js")).text, css = outputFiles.find((f) => f.path.endsWith(".css")).text;
  return { js, css };
}

// Opens one screen in a new page of `browser`.
async function open(browser, { js, css }, { screen, width, height, language = "en", theme = "light" }) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce", permissions: ["microphone"] });
  await page.route("**/*", (r) => r.fulfill({ contentType: "text/html", body: '<!doctype html><meta charset="utf-8"><div id="root"></div>' }));
  await page.goto("http://karvix.test/");
  await page.evaluate((t) => localStorage.setItem("karvix.theme", t), theme);
  await page.evaluate(standIn, { screen, language });
  await page.addStyleTag({ content: `${css} *, *::before, *::after { animation: none !important; transition: none !important; }` }); // no half-finished movement in a picture
  await page.addScriptTag({ content: js });
  await page.waitForSelector(".login-screen, .consent-screen, .voice-home");
  await page.evaluate(() => window.emit("connection.onStatus", "connected"));
  if (screen === "chat") await page.evaluate(() => {
    const say = (you, it) => { window.emit("conversation.onTranscript", you); window.emit("conversation.onAssistantText", it, false); };
    say("Open the kettle shop and tell me the price.", "The blue kettle costs 1,499 rupees and is in stock.");
    say("Is there a cheaper one?", "Yes. The small white kettle is 899 rupees, but it holds only one litre. The blue one holds 1.7 litres and switches itself off.");
  });
  const panel = { activity: 0, help: 1, settings: 2 }[screen];
  if (panel !== undefined) await page.locator(".header-links button").nth(panel).click();
  await page.waitForTimeout(350);
  return page;
}

async function main() {
  fs.mkdirSync(out, { recursive: true });
  const built = await bundle();
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  let problems = 0;
  await Promise.all(sizes.split(",").map(async (size) => {
    const [width, height] = size.split("x").map(Number);
    for (const screen of names.split(",")) {
      const page = await open(browser, built, { screen, width, height, language, theme });
      const wrong = await page.evaluate(() => {
        const bad = [];
        if (document.documentElement.scrollWidth > innerWidth) bad.push(`page is ${document.documentElement.scrollWidth} wide`);
        const top = document.querySelector("dialog[open]") ?? document;
        for (const e of top.querySelectorAll("button, input, select, h1, h2, p, label")) {
          const r = e.getBoundingClientRect();
          if (r.width && (r.left < -1 || r.right > innerWidth + 1)) bad.push(`${e.tagName} "${(e.textContent || e.getAttribute("aria-label") || "").slice(0, 30)}" is outside`);
        }
        return bad;
      });
      for (const w of wrong) { problems++; console.log(`${screen} ${size} ${language}: ${w}`); }
      await page.screenshot({ path: path.join(out, `${screen}-${size}-${language}-${theme}.png`) });
      await page.close();
    }
  }));
  await browser.close();
  console.log(`done, ${problems} problem(s)`);
}

module.exports = { bundle, open };
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
