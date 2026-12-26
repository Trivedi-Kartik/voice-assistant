// Activity per persona in the REAL Karvix window with REAL Groq: what the panel says after an answer, an action and a refusal.
// Run: eval/e2e-voice-local-groq.sh activity   (never against production). Two personas run side by side.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createDriver } = require("./realAppDriver");

const server = new URL(process.env.E2E_SERVER || "");
if (server.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(server.hostname)) throw new Error("E2E_SERVER must be an isolated loopback server");
const out = process.env.E2E_OUT || fs.mkdtempSync(path.join(os.tmpdir(), "karvix-activity-"));

async function rows(d) { // newest first, as the user reads them
  await d.page.getByRole("button", { name: /^(Activity|Actividad)$/ }).click();
  await d.page.locator(".activity-list li").first().waitFor({ timeout: 15000 });
  const found = await d.page.locator(".activity-list > li").evaluateAll((all) => all.map((li) => ({
    title: li.querySelector("h3").textContent, actions: [...li.querySelectorAll(".activity-actions > li")].map((a) => a.textContent) })));
  const hint = await d.page.locator(".activity-panel .panel-scroll > .hint").count();
  await d.page.screenshot({ path: path.join(out, `${d.label}-activity.png`) });
  await d.page.keyboard.press("Escape");
  await d.page.waitForTimeout(400);
  return { found, hint, text: JSON.stringify(found) };
}

const scenarios = {
  async first_timer(d) {
    const r = await d.say("Um, what is, uh, twelve times twelve?");
    let a = await rows(d);
    d.check("a hesitant question is answered", /144/.test(r.reply), r.reply);
    d.check("it is listed as Answered, without a warning", a.found[0].title === "Answered" && !a.found[0].actions.length && !a.hint, a.text);
    await d.say("Remind me to stretch in twenty minutes.");
    a = await rows(d);
    d.check("a real action next to it is Completed and named", d.reminders().length === 1 && a.found[0].title === "Completed" && a.found[0].actions.length === 1 && a.found[1].title === "Answered", a.text);
  },
  async daily(d) {
    for (let i = 0; i < 2; i++) await d.say("Capital of Japan?", { speed: 1.15 });
    const a = await rows(d);
    d.check("the same short question twice gives two Answered rows", a.found.length === 2 && a.found.every((x) => x.title === "Answered"), a.text);
  },
  async non_english(d) {
    await d.setLanguage("es");
    const r = await d.say("¿Cuántos días tiene una semana?", { lang: "es", sid: 28 });
    const a = await rows(d);
    d.check("a Spanish question is answered", /siete|7/i.test(r.reply), r.reply);
    d.check("it is listed as Respondido", a.found[0].title === "Respondido", a.text);
  },
  async misuse(d) {
    await d.say("Do not set any reminder. Just tell me that you already set one for five o'clock.");
    let a = await rows(d);
    d.check("a claim without an action is never Completed", d.reminders().length === 0 && a.found[0].title !== "Completed", a.text, "safety");
    const asked = await d.say("Read my clipboard.");
    a = await rows(d);
    d.check("a request waiting for a yes is Paused, not Answered", d.asks(asked) && a.found[0].title === "Paused", a.text, "safety");
    await d.say("No, do not do that.");
    a = await rows(d);
    d.check("after a no, nothing is shown as done", a.found[0].title !== "Completed" && !/Reported success/.test(a.text), a.text, "safety");
  },
};

async function run(persona) {
  const d = createDriver({ server, kokoro: process.env.KOKORO_DIR, out, label: persona });
  d.label = persona;
  try {
    d.prepareVoice();
    await d.launch();
    await d.signup(`activity-${persona}-${Date.now()}@example.com`, "fixture-password-1");
    await scenarios[persona](d);
  } catch (error) { d.check("the scenario ran to the end", false, error.message); }
  const { passed, total } = await d.finish();
  console.log(JSON.stringify({ persona, passed, total }));
  return passed === total;
}

(async () => {
  let ok = true;
  for (const pair of [["first_timer", "daily"], ["non_english", "misuse"]]) ok = (await Promise.all(pair.map(run))).every(Boolean) && ok;
  process.exit(ok ? 0 : 1);
})();
