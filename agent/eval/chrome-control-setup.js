// REAL test of the Chrome control setup (built code, inside Electron, in a THROWAWAY home folder - your real launchers are not touched).
// Run: node_modules/electron/dist/electron --no-sandbox eval/chrome-control-setup.js
const { app } = require("electron");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, spawn } = require("child_process");

const REAL_HOME = process.env.HOME;
const TMP = fs.mkdtempSync(path.join(process.env.E2E_OUT || os.tmpdir(), "chrome-setup-"));
const FAKE_HOME = path.join(TMP, "home");
const PROFILE = path.join(TMP, "profile");
fs.mkdirSync(FAKE_HOME, { recursive: true });
process.env.HOME = FAKE_HOME; // os.homedir() reads HOME on Linux, so the module writes into the throwaway home
const A11Y = path.join(__dirname, "../dist/main/agent/a11y/atspi_helper.py");
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`[setup] ${ok ? "PASS" : "FAIL"} ${name} ${detail}`); };
const OVERRIDE = () => path.join(FAKE_HOME, ".local/share/applications/google-chrome.desktop");

app.whenReady().then(async () => {
  try {
    const cs = require("../dist/main/agent/chromeSession.js");
    check("S1 control is off before setup", (await cs.chromeControlEnabled()) === false);

    const on = await cs.enableChromeControl();
    check("S2 enabling creates the launcher in the user's own folder", on.ok && fs.existsSync(OVERRIDE()), `message=${JSON.stringify(on.message)}`);
    const content = fs.existsSync(OVERRIDE()) ? fs.readFileSync(OVERRIDE(), "utf8") : "";
    const execLines = content.split("\n").filter((l) => l.startsWith("Exec="));
    check("S3 every Chrome launch line carries the accessibility flag", execLines.length >= 3 && execLines.every((l) => l.includes("--force-renderer-accessibility")), `lines=${execLines.length}`);
    check("S4 control now reads as on", (await cs.chromeControlEnabled()) === true);

    // Run the exact first launch line of the generated file (with a throwaway profile so the user's Chrome is untouched).
    const first = execLines[0].slice("Exec=".length).replace("%U", "https://example.com/").trim().split(/\s+/);
    spawn(first[0], [...first.slice(1), `--user-data-dir=${PROFILE}`, "--no-first-run", "--no-default-browser-check"], { detached: true, stdio: "ignore", env: { ...process.env, HOME: REAL_HOME } }).unref();
    await new Promise((r) => setTimeout(r, 10000));
    const snap = JSON.parse(execFileSync("python3", ["-I", A11Y, JSON.stringify({ cmd: "snapshot", window: "Example Domain", max_nodes: 400 })], { encoding: "utf8", timeout: 60000 }));
    const nodes = snap.elements || snap.nodes || [];
    check("S5 Chrome started from the generated launch line is readable (address bar and page exposed)", nodes.length >= 8, `elements=${nodes.length}`);
    check("S6 its address bar is an editable field", nodes.some((n) => ["entry", "text", "editable"].includes(n.role) && /address|search|url|omnibox/i.test(n.name || "")));

    const off = await cs.disableChromeControl();
    check("S7 switching it off removes the launcher", off.ok && !fs.existsSync(OVERRIDE()) && (await cs.chromeControlEnabled()) === false);

    // A launcher the user wrote themselves must never be overwritten or deleted.
    fs.mkdirSync(path.dirname(OVERRIDE()), { recursive: true });
    fs.writeFileSync(OVERRIDE(), "[Desktop Entry]\nName=My own Chrome\nExec=/usr/bin/google-chrome-stable\n");
    const refused = await cs.enableChromeControl();
    check("S8 a launcher the user wrote is not overwritten", refused.ok === false && fs.readFileSync(OVERRIDE(), "utf8").includes("My own Chrome"));
    const keep = await cs.disableChromeControl();
    check("S9 a launcher the user wrote is not deleted", keep.ok === false && fs.existsSync(OVERRIDE()));
  } catch (e) {
    check("S0 test ran without error", false, String(e && e.message).slice(0, 160));
  } finally {
    try {
      const ps = execFileSync("ps", ["-eo", "pid,args"], { encoding: "utf8" });
      for (const l of ps.split("\n").filter((x) => x.includes(PROFILE))) { try { process.kill(Number(l.trim().split(/\s+/)[0])); } catch {} }
    } catch {}
    await new Promise((r) => setTimeout(r, 3000));
    fs.rmSync(TMP, { recursive: true, force: true });
    console.log(`[setup] RESULT ${results.filter((r) => r.ok).length}/${results.length}`);
    app.exit(0);
  }
});
