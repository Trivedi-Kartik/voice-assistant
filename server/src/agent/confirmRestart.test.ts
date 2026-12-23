import { describe, it, expect } from "vitest";
import { confirmPrompt } from "./confirmPrompts.js";

// Everyday-browser route: the bot must ask before closing and reopening the user's Chrome (it could lose unsaved work).
// The question exists in every supported language and names what will happen.
describe("restart_browser confirmation prompt", () => {
  const languages = ["en", "hi", "es", "fr", "de", "it", "pt", "th"];

  it("exists in all 8 languages and asks for a yes", () => {
    const seen = new Set<string>();
    for (const lang of languages) {
      const text = confirmPrompt("restart_browser", "Chrome", lang);
      expect(text.length).toBeGreaterThan(20);
      expect(text).not.toMatch(/undefined|\[object/);
      seen.add(text);
    }
    expect(seen.size).toBe(languages.length); // each language has its own wording
  });

  it("English wording says it will close and reopen Chrome and warns about unsaved work", () => {
    const text = confirmPrompt("restart_browser", "Chrome", "en");
    expect(text).toMatch(/close/i);
    expect(text).toMatch(/reopen/i);
    expect(text).toMatch(/unsaved|save/i);
    expect(text).toMatch(/yes/i);
  });
});
