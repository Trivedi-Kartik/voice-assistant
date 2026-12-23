const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { build } = require("esbuild");
const { chromium } = require("playwright-core");

const renderer = path.join(process.cwd(), "src", "renderer");
const languages = ["en", "hi", "es", "de", "fr", "pt", "th", "it"];

test("voice home controls and translated layouts work in Chrome", async () => {
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "tsx",
      contents: `
        import { flushSync } from "react-dom";
        import { createRoot } from "react-dom/client";
        import { VoiceHome } from "./src/renderer/components/VoiceHome";
        import { useAppStore } from "./src/renderer/state/store";

        const root = createRoot(document.getElementById("root"));
        window.toggles = 0;
        window.renderVoiceHome = (language, micState = "idle", turns = []) => {
          flushSync(() => {
            useAppStore.getState().setLanguage(language);
            root.render(<VoiceHome
              micState={micState}
              turns={turns}
              onToggle={() => { window.toggles += 1; }}
            />);
          });
        };
      `,
    },
    bundle: true,
    write: false,
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
  });

  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 480, height: 640 } });
    await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>');
    await page.addStyleTag({ path: path.join(renderer, "styles.css") });
    const homeStyles = path.join(renderer, "voiceHome.css");
    if (fs.existsSync(homeStyles)) {
      await page.addStyleTag({ path: homeStyles });
    }
    await page.addScriptTag({ content: bundle.outputFiles[0].text });

    await page.evaluate(() => window.renderVoiceHome("en"));
    if (process.env.KARVIX_HOME_SHOT) {
      await page.screenshot({ path: process.env.KARVIX_HOME_SHOT });
    }
    const mic = page.locator(".mic-button");
    const start = page.getByRole("button", { name: /^start talking$/i });
    assert.equal(await start.count(), 1);
    assert.equal(await mic.count(), 1);
    const examples = page.locator(".voice-example");
    assert.equal(await examples.count(), 3);
    const firstExamples = await examples.allTextContents();
    await page.locator(".refresh-examples").click();
    assert.equal(await examples.count(), 3);
    assert.notDeepEqual(await examples.allTextContents(), firstExamples);
    assert.equal(await page.evaluate(() => window.toggles), 0);

    await start.focus();
    await page.keyboard.press("Enter");
    assert.equal(await page.evaluate(() => window.toggles), 1);

    await page.evaluate(() => window.renderVoiceHome("en", "speaking", [
      { role: "user", text: "Synthetic question" },
      { role: "assistant", text: "Synthetic reply" },
    ]));
    assert.equal(await page.getByRole("button", { name: /^stop talking$/i }).count(), 1);
    assert.match(await page.locator(".turn-assistant").innerText(), /Synthetic reply/);
    for (const theme of ["light", "dark"]) {
      await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
      const colors = await page.evaluate(() => [".voice-home", ".turn-user", ".turn-assistant"].map(
        selector => getComputedStyle(document.querySelector(selector)).backgroundColor));
      assert.ok(colors.every(color => color.startsWith("rgb(")), JSON.stringify(colors));
      assert.equal(new Set(colors).size, 3);
      if (process.env.KARVIX_THEME_SHOTS) await page.screenshot({path:path.join(process.env.KARVIX_THEME_SHOTS,theme+"-chat.png")});
    }
    await page.evaluate(() => window.renderVoiceHome("en"));
    if (process.env.KARVIX_THEME_SHOTS) await page.screenshot({path:path.join(process.env.KARVIX_THEME_SHOTS,"dark-home.png")});

    for (const viewport of [{ width: 380, height: 450 }, { width: 480, height: 640 }]) {
      await page.setViewportSize(viewport);
      for (const language of languages) {
        await page.evaluate((code) => window.renderVoiceHome(code), language);
        const layout = await mic.evaluate((button) => {
          const rect = button.getBoundingClientRect();
          const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
          return {
            horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
            micReachable: rect.top >= 0 && rect.bottom <= innerHeight && button.contains(hit),
          };
        });
        assert.deepEqual(layout, {
          horizontalOverflow: false,
          micReachable: true,
        }, `${language} at ${viewport.width}×${viewport.height}`);
      }
    }
  } finally {
    await browser.close();
  }
});
