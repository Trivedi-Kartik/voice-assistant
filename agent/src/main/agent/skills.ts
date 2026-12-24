import { writeDocument } from "./fileWrite.js";
import { clipboard, shell } from "electron";
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { dispatchToolCall } from "../tools/index.js";
import { displayPath, resolveUserPath, PathError } from "./paths.js";
import { changeSetting } from "./settings.js";
import { setAgentWindowHint } from "./ui.js";
import { isExecutablePath } from "./guards.js";
import { currentChromeState, launchChromeReadable, restartChromeReadable } from "./chromeSession.js";
import { screenClick, screenLook } from "./screen.js";
import type { AgentActionWire } from "../../shared/protocol.js";

export interface AgentActionResult {
  ok: boolean;
  message: string;
  data?: unknown;
  // Fresh state of the screen after the action (windows / UI elements) — shown to the planner.
  observation?: { platform?: string; activeWindow?: { title: string; app?: string }; windows?: { title: string; app?: string }[]; elements?: string; notes?: string[] };
  needsConfirmation?: { prompt: string; kind?: "delete" | "overwrite" | "click" | "screen" | "clipboard" | "shortcut" | "restart_browser" | "site" | "own_window" | "front_tab" | "create" | "append"; target?: string; preview?: { bytes: number; excerpt: string; existingBytes?: number } };
}

const MAX_READ_BYTES = 200 * 1024;
const str = (v: unknown) => (typeof v === "string" ? v : "");

// Deterministic skills (plan §3, route A). Every handler validates its own inputs; paths go through
// resolveUserPath (home-only, no hidden files). Destructive operations re-check confirmation HERE too,
// so even a buggy/compromised server can't delete or overwrite without the user's yes.
export const SKILLS: Record<string, (a: AgentActionWire, taskId?: string, opts?: { writePreview?: boolean }) => Promise<AgentActionResult>> = {
  async file_read(a) {
    const p = resolveUserPath(str(a.args.path));
    const stat = await fs.stat(p);
    if (stat.isDirectory()) return { ok: false, message: `${displayPath(p)} is a folder — use file_list.` };
    if (stat.size > MAX_READ_BYTES) return { ok: false, message: `${displayPath(p)} is too large to read (${Math.round(stat.size / 1024)} KB).` };
    const content = await fs.readFile(p, "utf8");
    return { ok: true, message: `Read ${displayPath(p)} (${content.length} characters).`, data: { content } };
  },

  file_write: writeDocument,

  async file_list(a) {
    const p = resolveUserPath(str(a.args.path) || "~");
    const entries = await fs.readdir(p, { withFileTypes: true });
    const caseOf = str(a.args.caseOf);
    if (caseOf) {
      const matches = /^[a-z0-9][a-z0-9_-]{0,79}\.txt$/i.test(caseOf)
        ? entries.filter(entry => entry.name.toLowerCase() === caseOf.toLowerCase())
        : [];
      const match = matches.length === 1 && matches[0].isFile() && matches[0].name !== caseOf ? matches[0].name : undefined;
      return { ok: true, message: "Checked the document's exact spelling.", data: match ? { caseMatch: match } : {} };
    }
    const visible = entries.filter((e) => !e.name.startsWith(".")).slice(0, 300);
    const list = visible.map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
    return { ok: true, message: `${displayPath(p)} has ${list.length} item(s).`, data: { entries: list } };
  },

  async file_mkdir(a) {
    const p = resolveUserPath(str(a.args.path));
    if (existsSync(p)) return (await fs.stat(p)).isDirectory() ? { ok: true, message: `${displayPath(p)} already exists.` } : { ok: false, message: `A file named ${displayPath(p)} already exists.` };
    await fs.mkdir(p, { recursive: true });
    return { ok: true, message: `Created folder ${displayPath(p)}.` };
  },

  async file_move(a) {
    const from = resolveUserPath(str(a.args.from));
    let to = resolveUserPath(str(a.args.to));
    if (existsSync(to) && (await fs.stat(to)).isDirectory()) to = path.join(to, path.basename(from));
    if (isExecutablePath(to) && !isExecutablePath(from)) return { ok: false, message: "I won't turn a file into a program or script." };
    if (existsSync(to)) return { ok: false, message: `${displayPath(to)} already exists.` };
    await fs.mkdir(path.dirname(to), { recursive: true });
    await fs.rename(from, to);
    return { ok: true, message: `Moved to ${displayPath(to)}.` };
  },

  async file_copy(a) {
    const from = resolveUserPath(str(a.args.from));
    let to = resolveUserPath(str(a.args.to));
    if (existsSync(to) && (await fs.stat(to)).isDirectory()) to = path.join(to, path.basename(from));
    if (existsSync(to)) return { ok: false, message: `${displayPath(to)} already exists.` };
    await fs.mkdir(path.dirname(to), { recursive: true });
    await fs.cp(from, to, { recursive: true, errorOnExist: true, force: false });
    return { ok: true, message: `Copied to ${displayPath(to)}.` };
  },

  async file_delete(a) {
    const p = resolveUserPath(str(a.args.path));
    if (!existsSync(p)) return { ok: false, message: `${displayPath(p)} doesn't exist.` };
    if (!a.confirmed) return { ok: false, message: "Needs confirmation.", needsConfirmation: { prompt: `Move ${displayPath(p)} to the Trash? Say yes to confirm.`, kind: "delete", target: displayPath(p) } };
    await shell.trashItem(p); // recoverable from the Trash/Recycle Bin — never a permanent delete
    return { ok: true, message: `Moved ${displayPath(p)} to the Trash.` };
  },

  async file_open(a) {
    const p = resolveUserPath(str(a.args.path));
    if (!existsSync(p)) return { ok: false, message: `${displayPath(p)} doesn't exist.` };
    // Opening a program/script RUNS it. Refuse by type, and on Linux anything marked executable.
    if (isExecutablePath(p)) return { ok: false, message: "I only open documents, not programs or scripts." };
    try {
      if (process.platform !== "win32" && (await fs.stat(p)).mode & 0o111 && !(await fs.stat(p)).isDirectory()) return { ok: false, message: "That file is marked as a program — I won't open it." };
    } catch {
      /* stat failed -> openPath below reports it */
    }
    const err = await shell.openPath(p);
    if (!err) setAgentWindowHint(path.basename(p)); // editors put the file name in the window title
    return err ? { ok: false, message: `Couldn't open it: ${err}` } : { ok: true, message: `Opened ${displayPath(p)}.` };
  },

  // Reuse the existing, already-hardened tools (app whitelist/registry, http(s)-only URLs).
  async open_app(a) {
    // Linux Chrome: the bot can only read and operate it when it was started with accessibility on. Not running -> start it
    // that way; running but unreadable -> ask first (a restart can lose unsaved work), then close and reopen with the tabs.
    if (process.platform === "linux" && /^(google[- ]?chrome|chrome)$/i.test(str(a.args.app).trim())) {
      const state = await currentChromeState();
      if (state === "needs_restart") {
        if (!a.confirmed) {
          return { ok: false, message: "Needs confirmation.", needsConfirmation: { prompt: "Chrome needs a restart so I can control it. I'll close it and reopen it with your tabs. Save anything unsaved first. Say yes to confirm.", kind: "restart_browser", target: "Chrome" } };
        }
        const restarted = await restartChromeReadable();
        if (restarted) setAgentWindowHint("Chrome");
        return restarted ? { ok: true, message: "Restarted Chrome so I can control it." } : { ok: false, message: "Chrome didn't close in time, so I left it as it was." };
      }
      if (state === "not_running") {
        launchChromeReadable();
        setAgentWindowHint("Chrome");
        return { ok: true, message: "Opened Chrome." };
      }
    }
    const r = await dispatchToolCall("open_app", { app: str(a.args.app) });
    if (r.ok) setAgentWindowHint(str(a.args.app));
    return r;
  },
  async open_url(a) {
    return dispatchToolCall("open_url", { url: str(a.args.url) });
  },

  async clipboard_read(a) {
    // The clipboard often holds passwords or private text. Same rule as the original read_clipboard tool: ask first.
    if (!a.confirmed) return { ok: false, message: "Needs confirmation.", needsConfirmation: { prompt: "Read what's on your clipboard? Say yes to confirm.", kind: "clipboard", target: "clipboard" } };
    const text = await clipboard.readText();
    return { ok: true, message: text ? `Clipboard has ${text.length} characters.` : "The clipboard is empty.", data: { text: text.slice(0, 20_000) } };
  },
  async clipboard_write(a) {
    await clipboard.writeText(str(a.args.text));
    return { ok: true, message: "Copied to the clipboard." };
  },

  async system_setting(a) {
    // Settings that can cut the user off (or lock them out) must have been confirmed — re-checked here too.
    const setting = str(a.args.setting);
    const value = str(a.args.value) || "get";
    const disruptive = setting === "lock_screen" || ((setting === "wifi" || setting === "bluetooth") && /^(off|false|disable|disabled|no|0)$/i.test(value));
    if (disruptive && !a.confirmed) {
      return { ok: false, message: "Needs confirmation.", needsConfirmation: { prompt: `Change ${setting.replace(/_/g, " ")} to ${value}? Say yes to confirm.` } };
    }
    return changeSetting(setting, value);
  },

  // Vision fallback (screen): the server only sets args.consented after the user said yes to "look at your screen and use
  // the mouse" for this task; the device refuses without it.
  async screen_look(a) {
    return screenLook(a.args.consented === true);
  },
  async screen_click(a) {
    return screenClick(str(a.args.target), a.args.consented === true, a.confirmed === true);
  },

  async wait(a) {
    const seconds = Math.max(0.5, Math.min(10, Number(a.args.seconds) || 1));
    await new Promise((r) => setTimeout(r, seconds * 1000));
    return { ok: true, message: `Waited ${seconds}s.` };
  },
};

export function skillErrorMessage(err: unknown): string {
  if (err instanceof PathError) return err.message;
  const code = (err as NodeJS.ErrnoException)?.code;
  if (code === "ENOENT") return "That file or folder doesn't exist.";
  if (code === "EACCES" || code === "EPERM") return "I don't have permission to do that.";
  if (code === "EEXIST") return "Something with that name already exists.";
  return (err as Error)?.message ?? "That didn't work.";
}
