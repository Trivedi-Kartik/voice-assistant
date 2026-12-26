const test = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const { build } = require("esbuild");

test("switching PC providers discards credentials and saves only the new draft", async (t) => {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: process.cwd(), loader: "tsx",
      contents: `import { createRoot } from "react-dom/client";
        import { SettingsPanel } from "./src/renderer/components/SettingsPanel";
        createRoot(document.body.appendChild(document.createElement("div"))).render(<SettingsPanel onClose={() => {}} />);`,
    },
    bundle: true, write: false, jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' },
  });
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  await page.evaluate(() => {
    const off = { get: async () => false };
    window.saved = [];
    window.jarvis = {
      customApps: { list: async () => [] }, pcAgent: off, browserLink: { connected: async () => false }, screenPermission: off, chromeControl: off,
      planner: {
        get: async () => ({ providers: [{ id: "google", label: "Gemini" }, { id: "groq", label: "Groq" }], current: null }),
        set: async (...args) => { window.saved.push(args); },
        clear: async () => { window.saved.push("reset"); },
      },
    };
  });
  await page.addScriptTag({ content: outputFiles[0].text });
  const card = page.locator("section").filter({ hasText: "Computer-control model" });
  const key = card.locator('input[type=password]');
  const model = card.locator('input[type=text]');
  await model.fill("previous-model");
  await key.fill("fixture-previous");
  const jump = page.locator(".settings-jump select");
  for (const title of ["languageTitle", "plannerTitle", "plannerTitle"]) {
    await jump.selectOption(title);
    assert.equal(await page.evaluate(() => document.activeElement.id), "settings-" + title);
  }
  assert.equal(await key.inputValue(), "fixture-previous");
  assert.deepEqual(await page.evaluate(() => window.saved), []);
  await card.locator("select").selectOption("groq");
  assert.equal(await key.inputValue(), "");
  assert.equal(await model.inputValue(), "");
  const save = card.getByRole("button", { name: "Save", exact: true });
  assert.equal(await save.isDisabled(), true);
  await model.fill("openai/gpt-oss-20b");
  await key.fill("fixture-new");
  await save.click();
  const reset = card.getByRole("button", { name: /default again/ });
  await reset.waitFor();
  assert.equal(await key.inputValue(), "");
  await reset.click();
  await reset.waitFor({ state: "detached" });
  assert.deepEqual(await page.evaluate(() => window.saved), [["groq", "openai/gpt-oss-20b", "fixture-new"], "reset"]);
});
