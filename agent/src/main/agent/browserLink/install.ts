// Tells the user's browsers where the Karvix helper is, and puts the extension in a folder that survives updates.
// Per user, no administrator rights. Pure Node: the caller passes the paths.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { EXTENSION_IDS, HOST_NAME } from "./extensionId.js";

const LINUX = ["google-chrome", "google-chrome-beta", "chromium", "microsoft-edge", "BraveSoftware/Brave-Browser"];
const WINDOWS = ["Google\\Chrome", "Chromium", "Microsoft\\Edge", "BraveSoftware\\Brave-Browser"];
const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

// File by file: the packaged app reads these from inside app.asar, where a recursive copy is not supported.
function copyTree(from: string, to: string): void {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    if (e.isDirectory()) copyTree(path.join(from, e.name), path.join(to, e.name));
    else fs.writeFileSync(path.join(to, e.name), fs.readFileSync(path.join(from, e.name)));
  }
}

export function writeHost(dir: string, program: string): string {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.copyFileSync(path.join(__dirname, "nativeHost.js"), path.join(dir, "host.js"));
  copyTree(path.join(__dirname, "../../../extension"), path.join(dir, "extension"));
  const windows = process.platform === "win32";
  const launcher = path.join(dir, windows ? "host.bat" : "host.sh");
  fs.writeFileSync(launcher, windows
    ? `@echo off\r\nchcp 65001 >nul\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${program.replace(/%/g, "%%")}" "%~dp0host.js" %*\r\n`
    : `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec ${quote(program)} ${quote(path.join(dir, "host.js"))} "$@"\n`, { mode: 0o700 });
  const manifest = path.join(dir, `${HOST_NAME}.json`);
  fs.writeFileSync(manifest, JSON.stringify({ name: HOST_NAME, description: "Karvix", path: launcher, type: "stdio", allowed_origins: EXTENSION_IDS.map((id) => `chrome-extension://${id}/`) }));
  return manifest;
}

export function registerHost(manifest: string, config = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config")): void {
  if (process.platform === "win32") {
    for (const b of WINDOWS) {
      try {
        execFileSync("reg", ["add", `HKCU\\Software\\${b}\\NativeMessagingHosts\\${HOST_NAME}`, "/ve", "/t", "REG_SZ", "/d", manifest, "/f"], { windowsHide: true, stdio: "ignore" });
      } catch { /* that browser cannot be registered; the others still can */ }
    }
    return;
  }
  for (const b of LINUX) {
    if (!fs.existsSync(path.join(config, b))) continue; // not installed
    const to = path.join(config, b, "NativeMessagingHosts");
    fs.mkdirSync(to, { recursive: true });
    fs.copyFileSync(manifest, path.join(to, `${HOST_NAME}.json`));
  }
}
