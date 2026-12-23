import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { runA11y } from "./a11y/provider.js";
import { chromeAccessibilityState, chromeArgs, type ChromeAccessibilityState } from "./chromeLaunch.js";

// Electron-side Chrome helpers for the everyday-browser route (docs/plans/2026-12-12-voice-computer-control-architecture.md).
// Linux only: Chrome exposes its UI to AT-SPI only when it was started with --force-renderer-accessibility.
const run = promisify(execFile);

export async function chromeRunning(): Promise<boolean> {
  try {
    await run("pgrep", ["-x", "chrome"]);
    return true;
  } catch {
    return false;
  }
}

// not_running | needs_restart (running, structure not exposed) | readable
export async function currentChromeState(): Promise<ChromeAccessibilityState> {
  if (!(await chromeRunning())) return "not_running";
  const snap = await runA11y({ cmd: "snapshot", window: "Google Chrome", max_nodes: 60 }, 20_000).catch(() => ({ ok: false }) as { ok: boolean; elements?: unknown });
  const elements = Array.isArray((snap as { elements?: unknown }).elements) ? ((snap as { elements: unknown[] }).elements.length) : 0;
  return chromeAccessibilityState({ chromeRunning: true, exposedElements: elements });
}

export function launchChromeReadable(url?: string, restore = false): void {
  const child = spawn("google-chrome", chromeArgs(url, { restore }), { detached: true, stdio: "ignore" });
  child.unref();
}

// Gracefully closes Chrome (SIGTERM lets it save its session), waits for it to exit, then starts it again with
// accessibility on and the previous tabs. Returns false, leaving Chrome as it was or still closing, if it will not exit.
export async function restartChromeReadable(url?: string): Promise<boolean> {
  try {
    await run("pkill", ["-TERM", "-x", "chrome"]);
  } catch {
    /* nothing to close */
  }
  for (let i = 0; i < 30; i++) {
    if (!(await chromeRunning())) {
      launchChromeReadable(url, true);
      return true;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

// ---------------- Chrome control setup (per-user launcher override) ----------------
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { chromeDesktopOverride, isKarvixOverride } from "./chromeLaunch.js";

const SYSTEM_ENTRY = "/usr/share/applications/google-chrome.desktop";
const overridePath = () => path.join(os.homedir(), ".local", "share", "applications", "google-chrome.desktop");

export async function chromeControlEnabled(): Promise<boolean> {
  try {
    return isKarvixOverride(await fsp.readFile(overridePath(), "utf8"));
  } catch {
    return false;
  }
}

export async function enableChromeControl(): Promise<{ ok: boolean; message: string }> {
  if (process.platform !== "linux") return { ok: false, message: "Chrome control setup is only needed on Linux." };
  let system: string;
  try {
    system = await fsp.readFile(SYSTEM_ENTRY, "utf8");
  } catch {
    return { ok: false, message: "I couldn't find Google Chrome's launcher on this computer." };
  }
  // Never overwrite a launcher the user wrote themselves.
  try {
    const existing = await fsp.readFile(overridePath(), "utf8");
    if (!isKarvixOverride(existing)) return { ok: false, message: "You already have your own Chrome launcher in ~/.local/share/applications, so I left it alone." };
  } catch {
    /* none yet */
  }
  await fsp.mkdir(path.dirname(overridePath()), { recursive: true });
  await fsp.writeFile(overridePath(), chromeDesktopOverride(system), { mode: 0o644 });
  await run("update-desktop-database", [path.dirname(overridePath())]).catch(() => undefined); // best effort
  return { ok: true, message: "Chrome will now start ready to be controlled." };
}

export async function disableChromeControl(): Promise<{ ok: boolean; message: string }> {
  try {
    const existing = await fsp.readFile(overridePath(), "utf8");
    if (!isKarvixOverride(existing)) return { ok: false, message: "That launcher isn't mine, so I left it alone." };
    await fsp.rm(overridePath(), { force: true });
    await run("update-desktop-database", [path.dirname(overridePath())]).catch(() => undefined);
  } catch {
    /* nothing to remove */
  }
  return { ok: true, message: "Chrome starts the normal way again." };
}
