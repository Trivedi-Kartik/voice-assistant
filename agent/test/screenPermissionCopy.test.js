const test = require("node:test");
const assert = require("node:assert/strict");
const { build } = require("esbuild");
const { chromium } = require("playwright-core");

const taskPermissionCopy = {
  en: [/asks for your spoken approval before using the screen in each new task/, /multiple screenshots to cloud AI during an approved task/],
  de: [/vor der Bildschirmnutzung bei jeder neuen Aufgabe.*mündliche Zustimmung/, /mehrere Bildschirmfotos/],
  es: [/aprobación por voz antes de usar la pantalla en cada tarea nueva/, /varias capturas/],
  fr: [/accord oral avant d’utiliser l’écran pour chaque nouvelle tâche/, /plusieurs captures/],
  hi: [/हर नए काम में स्क्रीन का इस्तेमाल करने से पहले.*बोलकर अनुमति/, /कई स्क्रीनशॉट/],
  it: [/conferma vocale prima di usare lo schermo per ogni nuova attività/, /più screenshot/],
  pt: [/aprovação por voz antes de usar a tela em cada nova tarefa/, /várias capturas/],
  th: [/ขอให้คุณยืนยันด้วยเสียงก่อนใช้หน้าจอในแต่ละงานใหม่/, /ภาพหน้าจอหลายภาพ/],
};

test("consent and Settings describe screen permission for each new task in every UI language", async () => {
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "tsx",
      contents: `
        import { flushSync } from "react-dom";
        import { createRoot } from "react-dom/client";
        import { ConsentScreen } from "./src/renderer/components/ConsentScreen";
        import { SettingsPanel } from "./src/renderer/components/SettingsPanel";
        import { useAppStore } from "./src/renderer/state/store";

        window.jarvis = {
          customApps: { list: async () => [] },
          browserLink: { connected: async () => false, showFolder: async () => {} },
          pcAgent: { get: async () => false },
          screenPermission: { get: async () => false },
          chromeControl: { get: async () => false },
          planner: { get: async () => ({ providers: [], current: null }) },
        };
        const root = createRoot(document.getElementById("root"));
        window.renderScreens = language => {
          flushSync(() => {
            useAppStore.getState().setLanguage(language);
            root.render(<><ConsentScreen onAccept={() => {}} /><SettingsPanel onClose={() => {}} /></>);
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
    const page = await browser.newPage({ reducedMotion: "reduce", offline: true });
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ content: bundle.outputFiles[0].text });

    for (const [language, expected] of Object.entries(taskPermissionCopy)) {
      await page.evaluate(code => window.renderScreens(code), language);
      const consent = await page.locator("#screen-choice-hint").innerText();
      const settings = await page.locator("#screen-hint").innerText();
      assert.equal(consent, settings, language);
      for (const phrase of expected) {
        assert.match(consent, phrase, language);
      }
    }
  } finally {
    await browser.close();
  }
});
