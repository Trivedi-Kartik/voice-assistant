import { shell } from "electron";
import { z } from "zod";
import { openInOwnBrowser } from "../agent/browser/extensionBrowser.js";
import { linkConnected } from "../agent/browserLink/link.js";
import { isPcAgentBetaOn } from "../agent/pcAgentBetaStore.js";
import type { ToolResult } from "./types.js";

export const whereSchema = z.enum(["this_tab", "new_tab"]).optional().catch(undefined);
export type Where = z.infer<typeof whereSchema>;

// With the Karvix extension connected, pages open in the user's own browser in a tab Karvix can reuse and later read.
// Returns null when the caller should simply hand the address to the default browser.
export async function openWithExtension(url: string, where: Where): Promise<ToolResult | null> {
  if (!isPcAgentBetaOn() || !linkConnected()) return null;
  const r = await openInOwnBrowser(url, where);
  // Only a browser that is gone is worth a second try elsewhere: after a slow answer the page may already be open.
  return !r.ok && (r.data as { code?: string } | undefined)?.code === "browser_closed" ? null : { ok: r.ok, message: r.message, data: r.data };
}

export async function openInDefaultBrowser(url: string): Promise<void> {
  await shell.openExternal(url);
}
