import { describe, it, expect } from "vitest";
import { SUPPORTED_LANGUAGES, LANGUAGE_NAMES } from "./languages.js";
import { getMessages } from "./messages.js";
import { YES_WORDS, NO_WORDS, classifyConfirmation } from "./confirmation.js";
import { getConfirmationPrompt } from "./confirmationPrompts.js";
import { formatWaitTime } from "../groqErrors.js";
import { TTS_LOCALES } from "../tts/googleTts.js";
import { splitIntoSpeechChunks } from "../tts/sentences.js";
import { confirmPrompt, type ConfirmKind } from "../agent/confirmPrompts.js";
import { writePreviewPrompt } from "../agent/writePreviewPrompts.js";
import { TOOL_DEFINITIONS } from "../tools/toolDefinitions.js";
import { OUTCOME_SUMMARY_MESSAGES } from "./outcomeSummaryMessages.js";

// Language coverage: every language in SUPPORTED_LANGUAGES must be wired into every server-side
// touch point. This test is the verifier for the add-language skill: adding a language to the list
// without these entries fails here, instead of shipping a half-working language.
//
// The desktop side (agent/src/renderer/i18n/dictionaries, speechChunks.ts, ttsPlayback BCP47) is
// checked by `npm run typecheck` in agent/ (the Dictionary type is exhaustive) and by the
// contract-sync-checker review agent; it cannot be imported from the server package.

const EN = getMessages("en");
const GATED_TOOLS = TOOL_DEFINITIONS.filter((t) => t.confirmationPrompt).map((t) => t.id);
const CONFIRM_KINDS: ConfirmKind[] = ["delete", "overwrite", "click", "shift_delete", "setting", "screen", "clipboard", "shortcut", "outbound"];

describe("language list is complete", () => {
  it("has at least one gated tool to check (guards against an empty derivation)", () => {
    expect(GATED_TOOLS.length).toBeGreaterThan(0);
  });

  it.each(SUPPORTED_LANGUAGES)("%s: display name exists", (lang) => {
    expect(LANGUAGE_NAMES[lang]?.trim()).toBeTruthy();
  });

  it.each(SUPPORTED_LANGUAGES)("%s: every spoken/UI message is filled in and not a copy of English", (lang) => {
    const messages = getMessages(lang) as unknown as Record<string, unknown>;
    const english = EN as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(messages)) {
      if (typeof value === "function") continue; // templated messages are checked by their own tests
      expect(typeof value, `${lang}.${key}`).toBe("string");
      expect((value as string).trim(), `${lang}.${key} is empty`).not.toBe("");
    }
    if (lang !== "en") {
      expect(messages.sttUnclearError, "sttUnclearError was copied from English").not.toBe(english.sttUnclearError);
    }
  });

  it.each(SUPPORTED_LANGUAGES)("%s: yes and no keyword lists exist and classify their own words", (lang) => {
    expect(YES_WORDS[lang].length).toBeGreaterThan(0);
    expect(NO_WORDS[lang].length).toBeGreaterThan(0);
    expect(classifyConfirmation(YES_WORDS[lang][0], lang)).toBe("yes");
    expect(classifyConfirmation(NO_WORDS[lang][0], lang)).toBe("no");
  });

  it.each(SUPPORTED_LANGUAGES)("%s: every gated tool has its own spoken confirmation prompt", (lang) => {
    // getConfirmationPrompt silently falls back to English, so a missing translation would still
    // return a function. Require the text to differ from English for every non-English language.
    const args = { app: "chrome", name: "chrome" };
    for (const tool of GATED_TOOLS) {
      const prompt = getConfirmationPrompt(lang, tool);
      expect(prompt, `${lang} missing confirmation prompt for ${tool}`).toBeTypeOf("function");
      const text = (prompt as (a: unknown) => string)(args);
      expect(text.trim(), `${lang}/${tool} empty`).not.toBe("");
      if (lang !== "en") {
        const english = (getConfirmationPrompt("en", tool) as (a: unknown) => string)(args);
        expect(text, `${lang}/${tool} is the English prompt copied`).not.toBe(english);
      }
    }
  });

  it.each(SUPPORTED_LANGUAGES)("%s: every agent confirmation kind has a prompt", (lang) => {
    for (const kind of CONFIRM_KINDS) {
      expect(confirmPrompt(kind, "target", lang).trim(), `${lang}/${kind}`).not.toBe("");
    }
  });

  it.each(SUPPORTED_LANGUAGES)("%s: write preview (create and append) prompts exist", (lang) => {
    for (const kind of ["create", "append"] as const) {
      expect(writePreviewPrompt(kind, "~/n.txt", { bytes: 10, excerpt: "hi" }, lang).trim(), `${lang}/${kind}`).not.toBe("");
    }
  });

  it.each(SUPPORTED_LANGUAGES)("%s: has a Google TTS locale", (lang) => {
    expect(TTS_LOCALES[lang]).toMatch(/^[a-z]{2}-[A-Z]{2}$/);
  });

  it.each(SUPPORTED_LANGUAGES)("%s: wait-time formatting and speech chunking run", (lang) => {
    expect(formatWaitTime(90, lang).trim()).not.toBe("");
    const chunks = splitIntoSpeechChunks("Hello there. How are you?", lang);
    expect(chunks.length).toBeGreaterThan(0);
  });
});

describe("outcome summary messages (V4c-1)", () => {
  it.each(SUPPORTED_LANGUAGES)("%s: has the full table, not a copy of English", (lang) => {
    const t = OUTCOME_SUMMARY_MESSAGES[lang];
    expect(Object.keys(t).sort()).toEqual(Object.keys(OUTCOME_SUMMARY_MESSAGES.en).sort());
    if (lang !== "en") expect(t.reminderVerified()).not.toBe(OUTCOME_SUMMARY_MESSAGES.en.reminderVerified());
  });
});
