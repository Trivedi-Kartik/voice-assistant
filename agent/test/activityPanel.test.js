const test = require("node:test");
const assert = require("node:assert/strict");
const { build } = require("esbuild");
const { chromium } = require("playwright-core");
const { readFileSync } = require("node:fs");

test("Activity handles loading, errors, retry, mixed results and session changes", async () => {
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
      import { createRoot } from "react-dom/client";
      import { App } from "./src/renderer/App";
      import { useAppStore } from "./src/renderer/state/store";
      window.setLanguage = language => useAppStore.getState().setLanguage(language);
      const noops = new Proxy({}, { get: () => () => {} });
      window.jarvis = {
        consent: { hasConsented: async () => true },
        auth: {
          getSession: async () => ({ loggedIn: true, language: "en" }),
          onSessionChanged: callback => window.changeSession = () => callback({ loggedIn: true }),
          getActivity: () => new Promise((resolve, reject) => {
            window.resolveActivity = resolve;
            window.rejectActivity = reject;
          }),
        },
        connection: noops, conversation: noops, hotkey: noops,
      };
      createRoot(document.getElementById("root")).render(<App />);
    ` },
    bundle: true, write: false, jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ reducedMotion: "reduce", offline: true, viewport: { width: 390, height: 700 } });
    await page.setContent('<div id="root"></div>');
    for (const sheet of ["styles.css", "voiceHome.css"]) {
      await page.addStyleTag({ content: readFileSync("src/renderer/" + sheet, "utf8") });
    }
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const trigger = page.getByRole("button", { name: "Activity", exact: true });
    await trigger.click({ timeout: 3500 });
    const dialog = page.getByRole("dialog", { name: "Activity" });
    await dialog.getByText("Loading activity…").waitFor();
    await page.evaluate(() => window.rejectActivity(new Error("private error")));
    await dialog.getByText("Activity is unavailable.").waitFor();
    assert.doesNotMatch(await dialog.innerText(), /private error/);
    await dialog.getByRole("button", { name: "Retry" }).click();
    const rows = [
      {id: "one", startedAt: "2026-12-20T08:00:00.000Z", outcome: "partial", truncated: true,
        actions: [{name: "set_reminder", ok: true}, {name: "close_app", ok: false}]},
      {id: "two", startedAt: "2026-12-20T07:00:00.000Z", outcome: "unknown", truncated: false, actions: []},
    ];
    await page.evaluate(rows => window.resolveActivity(rows), rows);
    await dialog.getByText("Partly completed").waitFor();
    for (const label of ["Set reminder", "Reported success", "Close app", "Reported failure", "More actions were recorded.", "Outcome unknown"]) {
      assert.equal(await dialog.getByText(label, { exact: true }).count(), 1, label);
    }
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await trigger.evaluate(element => document.activeElement === element), true);
    await trigger.click();
    await dialog.getByText("Loading activity…").waitFor();
    await page.evaluate(rows => {
      window.changeSession();
      window.resolveActivity(rows);
    }, rows);
    await dialog.waitFor({ state: "hidden" });
    // A plain answer says so, and does not ask the user to check what changed.
    await trigger.click();
    await dialog.getByText("Loading activity…").waitFor();
    await page.evaluate(() => window.resolveActivity([{id: "a", startedAt: "2026-12-20T08:00:00.000Z", outcome: "unknown",
      answered: true, truncated: false, actions: []}]));
    await dialog.getByText("Answered", { exact: true }).waitFor();
    assert.equal(await dialog.getByText("Outcome unknown").count(), 0);
    assert.equal(await dialog.getByText(/Check what changed/).count(), 0);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await trigger.click();
    await dialog.getByText("Loading activity…").waitFor();
    await page.evaluate(() => window.resolveActivity([]));
    await dialog.getByText("No recorded activity yet.").waitFor();
    await page.keyboard.press("Escape");
    for (const [language, title] of Object.entries({ hi: "गतिविधि", es: "Actividad", fr: "Activité",
      de: "Aktivität", it: "Attività", pt: "Atividade", th: "กิจกรรม" })) {
      await page.evaluate(language => window.setLanguage(language), language);
      await page.getByRole("button", { name: title, exact: true }).click();
      const translated = page.getByRole("dialog", { name: title });
      await translated.waitFor();
      assert.doesNotMatch(await translated.innerText(), /Loading activity/);
      await page.keyboard.press("Escape");
      await translated.waitFor({ state: "hidden" });
    }
    // Action names are translated too, and an unrecognised name never shows its raw text.
    const actions = [{name: "set_reminder", ok: true}, {name: "open_app", ok: false}, {name: "pc_task", ok: null},
      {name: "other", ok: null}];
    const row = [{id: "x", startedAt: "2026-12-20T08:00:00.000Z", outcome: "partial", truncated: false, actions}];
    const expectedLabels = {
      es: ["Crear recordatorio", "Abrir aplicación", "Tarea en el PC", "Otra acción"],
      th: ["ตั้งการแจ้งเตือน", "เปิดแอป", "งานบนคอมพิวเตอร์", "การดำเนินการอื่น"],
    };
    for (const [language, labels] of Object.entries(expectedLabels)) {
      await page.evaluate(language => window.setLanguage(language), language);
      await page.getByRole("button", { name: language === "es" ? "Actividad" : "กิจกรรม", exact: true }).click();
      const shown = page.getByRole("dialog", { name: language === "es" ? "Actividad" : "กิจกรรม" });
      await page.evaluate(row => window.resolveActivity(row), row);
      for (const label of labels) await shown.getByText(label, { exact: true }).waitFor({ timeout: 3000 });
      assert.doesNotMatch(await shown.innerText(), /set reminder|open app|pc task|other/i, language);
      await page.keyboard.press("Escape");
      await shown.waitFor({ state: "hidden" });
    }
  } finally {
    await browser.close();
  }
});
