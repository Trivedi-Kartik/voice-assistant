// REAL launch test of the open_url tool (built code, inside Electron). Your own Chrome is never touched: a PATH wrapper
// makes the tool think Chrome is not running and adds a throwaway --user-data-dir. Then the accessibility layer is asked
// whether the opened window exposes its address bar. Run: node_modules/electron/dist/electron --no-sandbox eval/open-url-launch.js
const { app } = require("electron");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const TMP = fs.mkdtempSync(path.join(process.env.E2E_OUT || os.tmpdir(), "launch-test-"));
const PROFILE = path.join(TMP, "profile");
const BIN = path.join(TMP, "bin");
fs.mkdirSync(BIN);
// Wrapper 1: pgrep says "not running". Wrapper 2: google-chrome gets a throwaway profile and a log of its arguments.
fs.writeFileSync(path.join(BIN, "pgrep"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
fs.writeFileSync(path.join(BIN, "google-chrome"), `#!/bin/sh\necho "$@" >> "${TMP}/args.log"\nexec /usr/bin/google-chrome --user-data-dir="${PROFILE}" --no-first-run --no-default-browser-check "$@"\n`, { mode: 0o755 });
process.env.PATH = `${BIN}:${process.env.PATH}`;

const A11Y = path.join(__dirname, "../dist/main/agent/a11y/atspi_helper.py");
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`[launch] ${ok ? "PASS" : "FAIL"} ${name} ${detail}`); };

app.whenReady().then(async () => {
  try {
    const { openUrlTool } = require("../dist/main/tools/openUrl.js");
    const r = await openUrlTool.execute({ url: "https://example.com/" });
    check("L1 open_url reports success and says Chrome", r.ok && /Chrome/.test(r.message), `message=${JSON.stringify(r.message)}`);

    await new Promise((res) => setTimeout(res, 9000));
    const argsLog = fs.existsSync(path.join(TMP, "args.log")) ? fs.readFileSync(path.join(TMP, "args.log"), "utf8") : "";
    check("L2 Chrome was started with accessibility forced on", /--force-renderer-accessibility/.test(argsLog), `args=${JSON.stringify(argsLog.trim().slice(0, 120))}`);
    check("L3 no remote-debugging flag was passed", !/remote-debugging/.test(argsLog));

    const snap = JSON.parse(execFileSync("python3", ["-I", A11Y, JSON.stringify({ cmd: "snapshot", window: "Example Domain", max_nodes: 400 })], { encoding: "utf8", timeout: 60000 }));
    const nodes = snap.elements || snap.nodes || [];
    check("L4 the opened page's window exposes its structure to the accessibility layer", nodes.length > 5, `elements=${nodes.length}`);
    const addr = nodes.filter((n) => ["entry", "text", "editable"].includes(n.role) && /address|search|url|omnibox/i.test(n.name || ""));
    check("L5 the address bar is readable as an editable field", addr.length > 0, `found=${addr.length}`);
    const wins = JSON.parse(execFileSync("python3", ["-I", A11Y, JSON.stringify({ cmd: "windows" })], { encoding: "utf8", timeout: 60000 })).windows || [];
    const titles = wins.map((w) => String(w.title || w.name || ""));
    check("L6 the window title carries the page title (Example Domain)", titles.some((t) => /^Example Domain - Google Chrome/i.test(t)), "");
  } catch (e) {
    check("L0 test ran without error", false, String(e && e.message).slice(0, 160));
  } finally {
    // Close only the Chrome started by this test (identified by its throwaway profile path), then delete it.
    try {
      const ps = execFileSync("ps", ["-eo", "pid,args"], { encoding: "utf8" });
      const pids = ps.split("\n").filter((l) => l.includes(PROFILE)).map((l) => l.trim().split(/\s+/)[0]).filter(Boolean);
      for (const p of pids) { try { process.kill(Number(p)); } catch {} }
    } catch {}
    await new Promise((r) => setTimeout(r, 3000));
    fs.rmSync(TMP, { recursive: true, force: true });
    console.log(`[launch] RESULT ${results.filter((r) => r.ok).length}/${results.length}`);
    app.exit(0);
  }
});
