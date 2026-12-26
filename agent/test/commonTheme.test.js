const test = require("node:test");
const assert = require("node:assert/strict");
const { build } = require("esbuild");
const { chromium } = require("playwright-core");
const path = require("node:path");

test("shared theme covers consent, both auth modes and all signed-in panels", async (t) => {
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
      import { createRoot } from "react-dom/client";
      import { flushSync } from "react-dom";
      import { LoginScreen } from "./src/renderer/components/LoginScreen";
      import { ConsentScreen } from "./src/renderer/components/ConsentScreen";
      import { SettingsPanel } from "./src/renderer/components/SettingsPanel";
      import { HelpPanel } from "./src/renderer/components/HelpPanel";
      import { AutomationPanel } from "./src/renderer/components/AutomationPanel";
      import { useAppStore } from "./src/renderer/state/store";
      const root = createRoot(document.getElementById("root"));
      window.setMic = state => useAppStore.getState().setMicState(state);
      const off = {get: async () => false};
      window.jarvis = {customApps: {list: async () => []}, pcAgent: off, browserLink: { connected: async () => false }, screenPermission: off, chromeControl: off,
        planner:{get: async () => ({providers: [], current: null})}};
      window.show = (key, language) => flushSync(() => {
        useAppStore.getState().setLanguage(language);
        const close = () => root.render(null);
        const screen = {login:<LoginScreen/>, consent:<ConsentScreen onAccept={() => window.accepted = true}/>, settings:<SettingsPanel onClose={close}/>,
          help:<HelpPanel onClose={close}/>, automation:<AutomationPanel goal="Open the practice site" steps={[]}/>}[key];
        root.render(key === "login" || key === "consent" ? screen : <div className="app-shell workspace"><button>Behind</button>{screen}</div>);
      });
    ` },
    bundle: true, write: false, jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' },
  });
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(3000);
  await page.route("https://karvix.invalid/**", route => route.fulfill({contentType:"text/html",body:'<div id="root"></div>'}));
  await page.goto("https://karvix.invalid/");
  for (const css of ["styles.css", "voiceHome.css"]) await page.addStyleTag({path: path.resolve("src/renderer",css)});
  await page.addScriptTag({content: bundle.outputFiles[0].text});
  for (const [language, width, height] of [["en",480,694],["de",380,480],["hi",380,480]]) {
    await page.setViewportSize({width,height});
    for (const key of ["consent","login","signup","settings","help","automation"]) {
      if (key === "signup") {
        await page.locator("input[type=password]").fill("synthetic-password");
        await page.locator(".tabs button").nth(1).click();
        assert.equal(await page.locator("input[type=password]").inputValue(), "");
      }
      else await page.evaluate(([screen, lang]) => window.show(screen,lang),[key,language]);
      const surface = page.locator(".consent-screen,.login-screen,.settings-panel,.help-panel");
      assert.equal(await surface.evaluate(el => getComputedStyle(el).backgroundColor), "rgb(250, 249, 245)", key);
      assert.ok(await surface.evaluate(el => el.scrollWidth <= el.clientWidth + 1), key + language);
      assert.equal(await surface.locator(".karvix-mark").count(), 1, key);
      if (["settings","help","automation"].includes(key)) {
        assert.ok(await surface.evaluate(el => el.matches("dialog:modal") && el.contains(document.activeElement)), key);
      }
      if (key === "automation") {
        await page.keyboard.press("Escape");
        assert.equal(await surface.evaluate(el => el.matches(":modal")), true);
      }
      if (key === "settings") {
        const jump = surface.locator(".settings-jump select");
        assert.deepEqual(await jump.locator("option").evaluateAll(options => options.slice(1).map(o => o.text)),
          await surface.locator("h3").allTextContents());
        assert.equal(await jump.locator("option[value=plannerTitle]").count(), 0);
      }
      if (key === "settings" || key === "help") {
        const content = await surface.locator(".panel-scroll").boundingBox();
        const close = await surface.locator(":scope > button").boundingBox();
        assert.ok(content.y + content.height <= close.y && close.y + close.height <= height);
      }
      if (key === "login" || key === "signup") {
        assert.equal(await page.locator("input[type=password]").getAttribute("autocomplete"),key === "login" ? "current-password" : "new-password");
        assert.equal(await page.locator(".tabs button[aria-pressed=true]").count(), 1);
      }
      if (process.env.KARVIX_THEME_SHOTS && language === "en") {
        await page.screenshot({path:path.join(process.env.KARVIX_THEME_SHOTS,key+".png"),animations:"disabled"});
      }
      if (key === "settings" || key === "help") {
        await surface.locator(":scope > button").focus();
        await page.keyboard.press("Tab");
        assert.equal(await page.locator(".workspace > button:focus").count(), 0);
        await page.keyboard.press("Escape");
        await surface.waitFor({state:"detached"});
      }
    }
  }
  await page.evaluate(() => window.show("settings", "en"));
  const theme = page.getByLabel("Theme", {exact:true});
  assert.equal(await theme.count(), 1);
  await theme.selectOption("dark");
  const background = () => page.locator(".settings-panel,.help-panel,.login-screen,.consent-screen")
    .evaluate(el => getComputedStyle(el).backgroundColor);
  const night = await background();
  assert.notEqual(night, "rgb(250, 249, 245)");
  assert.equal(await page.evaluate(() => localStorage.getItem("karvix.theme")), "dark");
  await page.reload();
  for (const css of ["styles.css", "voiceHome.css"]) await page.addStyleTag({path: path.resolve("src/renderer",css)});
  await page.addScriptTag({content: bundle.outputFiles[0].text});
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
  for (const screen of ["help","automation","consent","login","settings"]) {
    await page.evaluate(key => window.show(key,"en"), screen);
    assert.equal(await background(), night);
    if (process.env.KARVIX_THEME_SHOTS) await page.screenshot({path:path.join(process.env.KARVIX_THEME_SHOTS,"dark-"+screen+".png")});
  }
  await theme.selectOption("system");
  await page.emulateMedia({colorScheme:"light"});
  await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
  await page.emulateMedia({colorScheme:"dark"});
  await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
  await theme.selectOption("light");
  assert.equal(await background(), "rgb(250, 249, 245)");
  await page.evaluate(() => {
    window.voiceCalls = [];
    window.jarvis.voice = {
      status: async () => window.voiceStatus,
      onStatusChanged: cb => {window.notify = cb; return () => window.notify = null;},
      synthesize: (text, language) => new Promise(resolve => {
        window.voiceCalls.push(language);
        window.finishSample = resolve;
      }),
    };
    window.voiceStatus = "preparing";
    window.show("login","en");
    window.show("settings","en");
  });
  const sample = page.locator(".voice-preview button");
  assert.equal(await sample.count(), 1);
  assert.ok(await sample.isDisabled());
  await page.evaluate(() => { window.voiceStatus = "ready"; window.notify(); });
  await page.waitForFunction(() => !document.querySelector(".voice-preview button").disabled);
  if (process.env.KARVIX_THEME_SHOTS) {
    await page.setViewportSize({width:480,height:694});
    await page.locator(".settings-jump select").selectOption("voice");
    await page.screenshot({path:path.join(process.env.KARVIX_THEME_SHOTS,"voice-preview.png")});
  }
  await sample.click();
  assert.equal(await sample.innerText(), "Stop preview");
  await sample.click();
  await page.evaluate(() => window.finishSample(null));
  assert.equal(await page.locator(".voice-preview [role=alert]").count(), 0);
  await sample.click();
  await page.evaluate(() => window.finishSample(null));
  await page.locator(".voice-preview [role=alert]").waitFor();
  await page.evaluate(() => window.setMic("listening"));
  await page.waitForFunction(() => document.querySelector(".voice-preview button").disabled);
  await page.evaluate(() => window.setMic("idle"));
  await sample.click();
  await page.evaluate(() => window.show("login","en"));
  assert.equal(await page.evaluate(() => window.notify), null);
  await page.evaluate(() => { window.finishSample(null); window.show("settings","en"); });
  assert.deepEqual(await page.evaluate(() => window.voiceCalls), ["en","en","en"]);
  await page.evaluate(() => {
    window.jarvis.voice.status = language => language === "de" ? Promise.resolve("unsupported")
      : new Promise(resolve => window.finishStatus = resolve);
    window.notify();
    window.show("settings","de");
  });
  await page.locator(".voice-preview [role=status]").filter({hasText:"Textantworten"}).waitFor();
  await page.evaluate(() => window.finishStatus("ready"));
  assert.ok(await sample.isDisabled());
  assert.match(await page.locator(".voice-preview").innerText(), /Textantworten/);
  await page.evaluate(() => {
    window.jarvis.voice.status = async () => "ready";
    window.show("settings","en");
  });
  await page.evaluate(() => {
    window.reads = 0;
    window.jarvis.auth = {getUsage: async () => {
      window.reads++;
      if (window.reads === 1) return new Promise(resolve => window.finishUsage = resolve);
      if (window.reads === 2) throw Error("private");
      return {day:"2026-12-19",turnCount:0,groqSttSeconds:0,groqTokensIn:0,groqTokensOut:0};
    }};
  });
  const usage = page.locator(".usage-card");
  assert.equal(await usage.count(), 1);
  await page.locator(".settings-jump select").selectOption("usage");
  const read = usage.getByRole("button");
  assert.equal(await page.evaluate(() => window.reads), 0);
  await read.click();
  assert.ok(await read.isDisabled());
  await page.evaluate(() => window.finishUsage({day:"2026-12-19",turnCount:3,groqSttSeconds:25,groqTokensIn:1200,groqTokensOut:80}));
  await usage.locator("dd").first().waitFor();
  assert.deepEqual(await usage.locator("dd").allTextContents(), ["3","25","1,200","80"]);
  assert.match(await usage.innerText(), /2026-12-19 UTC/);
  await read.click();
  await usage.getByRole("alert").waitFor();
  assert.doesNotMatch(await usage.innerText(), /private|1,200/);
  await read.click();
  await usage.locator("dd").first().waitFor();
  assert.deepEqual(await usage.locator("dd").allTextContents(), ["0","0","0","0"]);
  const memories = page.locator(".memory-card");
  assert.equal(await memories.count(), 1);
  await page.locator(".settings-jump select").selectOption("memories");
  await page.evaluate(() => {
    window.removed = [];
    window.requests = [];
    window.jarvis.auth.getMemories = async after => {
      window.requests.push(after);
      if (window.requests.length === 3) throw Error("private_failure");
      if (window.requests.length > 3) return {items:[],next:null};
      return after ? {items:[{id:"second",factText:"Second"}],next:null}
        : {items:[{id:"first",factText:"<img src=x> " + "a".repeat(130)}],next:"first"};
    };
    let cancelled = false;
    window.jarvis.auth.forgetMemory = async id => {
      if (!cancelled) { cancelled = true; return false; }
      window.removed.push(id);
      return true;
    };
  });
  const action = name => memories.getByRole("button",{name,exact:true}).click();
  await action("View memories");
  assert.equal(await memories.locator("img").count(), 0);
  assert.match(await memories.innerText(), /<img src=x>/);
  assert.ok(await memories.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await action("Load more");
  assert.deepEqual(await page.evaluate(() => window.requests), [undefined,"first"]);
  await memories.getByRole("button",{name:"Forget", exact:true}).last().click();
  assert.match(await memories.innerText(), /Second/);
  assert.deepEqual(await page.evaluate(() => window.removed), []);
  await memories.getByRole("button",{name:"Forget", exact:true}).last().click();
  assert.deepEqual(await page.evaluate(() => window.removed), ["second"]);
  assert.doesNotMatch(await memories.innerText(), /Second/);
  await action("Hide");
  assert.doesNotMatch(await memories.innerText(), /<img/);
  await action("View memories");
  await memories.getByRole("alert").waitFor();
  assert.doesNotMatch(await memories.innerText(), /private_failure/);
  await action("View memories");
  assert.match(await memories.innerText(), /No saved memories/);
  const box = page.getByRole("checkbox", {name:"Allow Karvix to use my screen"});
  const accept = page.getByRole("button", {name:"I understand, continue"});
  await page.evaluate(() => {
    window.calls = [];
    window.jarvis.consent = {record: async () => { window.calls.push("accept"); throw Error("private"); }};
    window.jarvis.screenPermission = {
      get: async () => { throw Error("private"); },
      set: async value => { window.calls.push(value); return value; },
    };
    window.show("consent", "en");
  });
  assert.equal(await box.count(), 1);
  assert.equal(await box.isChecked(), false);
  assert.doesNotMatch(await page.locator(".consent-screen").innerText(), /never done without asking first/);
  await box.check();
  await accept.click();
  await page.getByRole("alert").waitFor();
  assert.ok(await accept.isEnabled());
  assert.deepEqual(await page.evaluate(() => window.calls), [false, "accept"]);
  await page.evaluate(() => {
    window.calls = [];
    window.jarvis.consent.record = () => new Promise(resolve => {
      window.calls.push("accept");
      window.finish = resolve;
    });
  });
  await accept.click();
  assert.ok(await box.isDisabled() && await accept.isDisabled());
  await page.evaluate(() => window.finish());
  await page.waitForFunction(() => window.accepted);
  assert.deepEqual(await page.evaluate(() => window.calls), [false, "accept", true]);
  await page.evaluate(() => window.show("settings", "en"));
  const alert = page.getByRole("alert");
  await alert.waitFor();
  assert.doesNotMatch(await alert.innerText(), /private/);
  assert.ok(await box.isDisabled());
  await page.evaluate(() => {
    window.jarvis.screenPermission.get = async () => true;
    window.jarvis.screenPermission.set = async () => { throw Error("private"); };
  });
  await page.getByRole("button", {name:"Retry", exact:true}).click();
  assert.ok(await box.isChecked());
  await box.click();
  await alert.waitFor();
  assert.ok(await box.isDisabled());
  await page.getByRole("button", {name:"Retry", exact:true}).click();
  assert.ok(await box.isChecked());
});
