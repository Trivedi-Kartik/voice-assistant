import { shell } from "electron";
import { spawn, execFileSync } from "node:child_process";
import { z } from "zod";
import { chromeArgs, shouldLaunchChromeWithAccessibility } from "../agent/chromeLaunch.js";
import type { ToolDefinition } from "./types.js";

const argsSchema = z.object({ url: z.string().url() });

export const openUrlTool: ToolDefinition<{ url: string }> = {
  name: "open_url",
  riskLevel: "low",
  permissions: ["network", "process-launch"],
  parseArgs: (raw) => argsSchema.parse(raw),
  async execute({ url }) {
    const parsed = new URL(url);
    // Only http(s) — blocks file://, javascript:, and custom protocol handlers.
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { ok: false, message: `Refusing to open a non-http(s) URL (${parsed.protocol}).` };
    }
    // Linux: when Chrome is not running, start it with accessibility on so Karvix can later read and operate it (address
    // bar, tabs, page). A running Chrome ignores new flags, so then the default browser is used as before.
    if (shouldLaunchChromeWithAccessibility({ chromeInstalled: chromeInstalled(), chromeRunning: chromeRunning(), platform: process.platform })) {
      try {
        const child = spawn("google-chrome", chromeArgs(url), { detached: true, stdio: "ignore" });
        child.unref();
        return { ok: true, message: `Opened ${url} in Chrome.` };
      } catch {
        // fall through to the default browser
      }
    }
    await shell.openExternal(url);
    return { ok: true, message: `Opened ${url}.` };
  },
};

function chromeInstalled(): boolean {
  try {
    execFileSync("which", ["google-chrome"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function chromeRunning(): boolean {
  try {
    execFileSync("pgrep", ["-x", "chrome"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}
