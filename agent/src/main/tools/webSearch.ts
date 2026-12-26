import { z } from "zod";
import { openInDefaultBrowser, openWithExtension, whereSchema, type Where } from "./openPage.js";
import type { ToolDefinition } from "./types.js";

const argsSchema = z.object({ query: z.string().min(1), where: whereSchema });

export const webSearchTool: ToolDefinition<{ query: string; where?: Where }> = {
  name: "web_search",
  riskLevel: "low",
  permissions: ["network"],
  parseArgs: (raw) => argsSchema.parse(raw),
  async execute({ query, where }) {
    // Only ever opens a browser tab — never scrapes the result page's content back
    // into the conversation. That's what keeps this tool outside the prompt-injection
    // surface (see docs/ARCHITECTURE.md "no untrusted text into LLM context").
    const url = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
    const shown = await openWithExtension(url, where);
    if (shown && !shown.ok) return shown;
    if (shown) return { ...shown, message: `Searching for "${query}".` };
    await openInDefaultBrowser(url);
    return { ok: true, message: `Searching for "${query}".` };
  },
};
