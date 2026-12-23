import Store from "electron-store";
import { normalizeBeta, screenPermissionOn } from "./pcAgentBeta.js";

// Client-local preferences, same storage pattern as consent.ts. Read fresh each time (cheap) so a change applies at once.
const store = new Store<{ pcAgentBeta: boolean; screenPermission: boolean }>({ name: "pc-agent-beta" });

export function isPcAgentBetaOn(): boolean {
  try {
    return normalizeBeta(store.get("pcAgentBeta"));
  } catch {
    return false;
  }
}

export function setPcAgentBeta(on: boolean): void {
  store.set("pcAgentBeta", on === true);
}

// Settings needs to distinguish a failed read from an explicit denial.
export function readScreenPermission(): boolean {
  return screenPermissionOn(store.get("screenPermission"));
}

export function isScreenPermissionOn(): boolean {
  try {
    return readScreenPermission();
  } catch {
    return false;
  }
}

export function setScreenPermission(on: boolean): void {
  store.set("screenPermission", on === true);
}
