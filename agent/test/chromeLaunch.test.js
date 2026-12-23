const test = require("node:test");
const assert = require("node:assert");
const { chromeArgs, pageTitleFromWindowTitle, shouldLaunchChromeWithAccessibility } = require("../dist/main/agent/chromeLaunch.js");

// docs/plans/2026-12-12-voice-computer-control-architecture.md, Phase 1. Chrome only exposes its UI to the accessibility
// layer when started with --force-renderer-accessibility, and remote debugging is NOT used (Chrome 136+ blocks it on the
// default profile and it would expose the user's logins to local processes).
test("chrome is launched with accessibility on and never with a remote-debugging flag", () => {
  const args = chromeArgs("https://example.com/");
  assert.ok(args.includes("--force-renderer-accessibility"));
  assert.ok(args.includes("https://example.com/"));
  assert.ok(!args.some((a) => /remote-debugging/i.test(a)));
});

test("a url that does not look like http(s) is not passed to the browser as an argument", () => {
  assert.ok(!chromeArgs("file:///etc/passwd").includes("file:///etc/passwd"));
  assert.ok(!chromeArgs("javascript:alert(1)").some((a) => /^javascript:/i.test(a)));
  assert.ok(!chromeArgs("--remote-debugging-port=9222").includes("--remote-debugging-port=9222"));
});

test("the page title is the window title without the browser suffix", () => {
  assert.strictEqual(pageTitleFromWindowTitle("Example Domain - Google Chrome"), "Example Domain");
  assert.strictEqual(pageTitleFromWindowTitle("Inbox (3) - a@b.com - Mail - Google Chrome"), "Inbox (3) - a@b.com - Mail");
  assert.strictEqual(pageTitleFromWindowTitle("New Tab - Google Chrome"), "New Tab");
  assert.strictEqual(pageTitleFromWindowTitle("Not a browser window"), "Not a browser window");
});

test("chrome is launched with the flag only when it is not already running (a running Chrome ignores new flags)", () => {
  assert.strictEqual(shouldLaunchChromeWithAccessibility({ chromeInstalled: true, chromeRunning: false, platform: "linux" }), true);
  assert.strictEqual(shouldLaunchChromeWithAccessibility({ chromeInstalled: true, chromeRunning: true, platform: "linux" }), false);
  assert.strictEqual(shouldLaunchChromeWithAccessibility({ chromeInstalled: false, chromeRunning: false, platform: "linux" }), false);
  assert.strictEqual(shouldLaunchChromeWithAccessibility({ chromeInstalled: true, chromeRunning: false, platform: "win32" }), false);
});

// Step 1 of the everyday-browser route: tell "Chrome is running but unreadable" apart from "readable", so the bot can
// ask for a restart instead of failing silently. 0 exposed elements on a Chrome window means accessibility is off.
const { chromeAccessibilityState } = require("../dist/main/agent/chromeLaunch.js");

test("chrome accessibility state: unreadable, readable, or not running", () => {
  assert.strictEqual(chromeAccessibilityState({ chromeRunning: false, exposedElements: 0 }), "not_running");
  assert.strictEqual(chromeAccessibilityState({ chromeRunning: true, exposedElements: 0 }), "needs_restart");
  assert.strictEqual(chromeAccessibilityState({ chromeRunning: true, exposedElements: 3 }), "needs_restart");
  assert.strictEqual(chromeAccessibilityState({ chromeRunning: true, exposedElements: 16 }), "readable");
});

// A restart brings the user's tabs back; a plain launch does not ask for a session restore.
test("restore-last-session is added only for a restart", () => {
  assert.ok(chromeArgs(undefined, { restore: true }).includes("--restore-last-session"));
  assert.ok(!chromeArgs("https://example.com/").includes("--restore-last-session"));
  assert.ok(chromeArgs(undefined, { restore: true }).includes("--force-renderer-accessibility"));
});

// The restart question belongs to the moment the bot looks at Chrome and finds it unreadable (not only to "open Chrome"):
// "go to wikipedia" opens the page fine through the default browser, but the bot cannot then operate it.
const { chromeNeedsRestart } = require("../dist/main/agent/chromeLaunch.js");

test("a Chrome window that exposes almost nothing needs a restart; other apps and readable Chrome do not", () => {
  assert.strictEqual(chromeNeedsRestart({ app: "Google Chrome", nodes: 0, platform: "linux" }), true);
  assert.strictEqual(chromeNeedsRestart({ app: "google-chrome", nodes: 3, platform: "linux" }), true);
  assert.strictEqual(chromeNeedsRestart({ app: "Google Chrome", nodes: 20, platform: "linux" }), false);
  assert.strictEqual(chromeNeedsRestart({ app: "gnome-calculator", nodes: 0, platform: "linux" }), false);
  assert.strictEqual(chromeNeedsRestart({ app: "Google Chrome", nodes: 0, platform: "win32" }), false);
});

// Chrome control setup (docs/plans/2026-12-12-voice-computer-control-architecture.md, "Setup flow"): a per-user copy of Chrome's
// desktop entry that adds the accessibility flag, so Chrome always starts readable. Only the flag is added; nothing else changes.
const { chromeDesktopOverride, KARVIX_OVERRIDE_MARKER, isKarvixOverride } = require("../dist/main/agent/chromeLaunch.js");

const SAMPLE = [
  "[Desktop Entry]",
  "Name=Google Chrome",
  "TryExec=/usr/bin/google-chrome-stable",
  "Exec=/usr/bin/google-chrome-stable %U",
  "",
  "[Desktop Action new-window]",
  "Exec=/usr/bin/google-chrome-stable",
  "",
  "[Desktop Action new-private-window]",
  "Exec=/usr/bin/google-chrome-stable --incognito",
  "[Desktop Action other]",
  "Exec=/usr/bin/other-app %U",
].join("\n");

test("the override adds the accessibility flag to every Chrome Exec line and nothing else", () => {
  const out = chromeDesktopOverride(SAMPLE);
  const execs = out.split("\n").filter((l) => l.startsWith("Exec="));
  assert.deepStrictEqual(execs, [
    "Exec=/usr/bin/google-chrome-stable --force-renderer-accessibility %U",
    "Exec=/usr/bin/google-chrome-stable --force-renderer-accessibility",
    "Exec=/usr/bin/google-chrome-stable --force-renderer-accessibility --incognito",
    "Exec=/usr/bin/other-app %U",
  ]);
  assert.ok(out.includes("TryExec=/usr/bin/google-chrome-stable\n")); // TryExec untouched
  assert.ok(out.includes("Name=Google Chrome"));
});

test("the override is repeatable and marked as Karvix's, so it can be removed safely and a user's own file is never deleted", () => {
  const once = chromeDesktopOverride(SAMPLE);
  assert.strictEqual(chromeDesktopOverride(once), once);
  assert.ok(once.startsWith(KARVIX_OVERRIDE_MARKER));
  assert.strictEqual(isKarvixOverride(once), true);
  assert.strictEqual(isKarvixOverride(SAMPLE), false);
});
