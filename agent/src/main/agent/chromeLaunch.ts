// Starting Chrome so Karvix can read and operate it through the accessibility layer.
// Chrome only exposes its UI (address bar, buttons, page) to AT-SPI when started with --force-renderer-accessibility.
// Remote debugging is deliberately NOT used: Chrome 136+ ignores it on the default profile, and an open debugging port
// would let any local process drive the user's logged-in browser. Pure on purpose (no Electron import) so plain node
// can test it. See docs/plans/2026-12-12-voice-computer-control-architecture.md.
export const A11Y_FLAG = "--force-renderer-accessibility";

// Only http(s) addresses are passed to the browser; anything else (file:, javascript:, a flag-looking string) is dropped,
// so a spoken or injected value can never smuggle a flag or a local file into the command line.
export function chromeArgs(url?: string, opts: { restore?: boolean } = {}): string[] {
  const args = [A11Y_FLAG];
  if (opts.restore) args.push("--restore-last-session"); // a restart brings the user's tabs back
  if (url && /^https?:\/\/[^\s]+$/i.test(url) && !url.startsWith("-")) args.push(url);
  return args;
}

// A Chrome window title is "<page title> - Google Chrome" (or "... - Chromium"). Returns the page title.
export function pageTitleFromWindowTitle(windowTitle: string): string {
  return windowTitle.replace(/\s+-\s+(Google Chrome|Chromium|Brave|Microsoft Edge)\s*$/i, "").trim();
}

// A Chrome that is already running ignores new launch flags (the new window joins the old process), so the flag is only
// useful when Chrome is started fresh. Linux only for now (the Windows route uses UIA, which Chrome 138+ exposes by default).
export function shouldLaunchChromeWithAccessibility(o: { chromeInstalled: boolean; chromeRunning: boolean; platform: string }): boolean {
  return o.platform === "linux" && o.chromeInstalled && !o.chromeRunning;
}

// Is Chrome readable through the accessibility layer? A Chrome started with the flag exposed 16-23 elements in the real
// runs (address bar, toolbar, page); a normally started one exposed 0. Fewer than 8 counts as unreadable.
export type ChromeAccessibilityState = "not_running" | "needs_restart" | "readable";
export const MIN_READABLE_ELEMENTS = 8;

export function chromeAccessibilityState(o: { chromeRunning: boolean; exposedElements: number }): ChromeAccessibilityState {
  if (!o.chromeRunning) return "not_running";
  return o.exposedElements >= MIN_READABLE_ELEMENTS ? "readable" : "needs_restart";
}

// Looking at a Chrome window that exposes (almost) nothing means accessibility is off: ask for a restart. Linux only.
export function chromeNeedsRestart(o: { app: string; nodes: number; platform: string }): boolean {
  return o.platform === "linux" && /chrome/i.test(o.app) && o.nodes < MIN_READABLE_ELEMENTS;
}

// Chrome control setup: a per-user copy of Chrome's desktop entry with the accessibility flag on every Chrome Exec line, so
// Chrome started from the menu, the dock or as the default browser always starts readable. Only the flag is added.
export const KARVIX_OVERRIDE_MARKER = "# Karvix: Chrome starts with accessibility on (delete this file to undo)\n";

export function chromeDesktopOverride(systemEntry: string): string {
  const body = systemEntry.replace(/^# Karvix:.*\n/, ""); // repeatable: re-running never stacks the flag or the marker
  const out = body
    .split("\n")
    .map((line) => {
      const m = line.match(/^(Exec=\S*google-chrome\S*)(.*)$/);
      if (!m || line.includes(A11Y_FLAG)) return line;
      return `${m[1]} ${A11Y_FLAG}${m[2]}`;
    })
    .join("\n");
  return KARVIX_OVERRIDE_MARKER + out;
}

// Only a file carrying our marker is ever removed: a desktop entry the user wrote themselves is never touched.
export function isKarvixOverride(content: string): boolean {
  return content.startsWith("# Karvix:");
}
