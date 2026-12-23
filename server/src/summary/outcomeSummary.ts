import type { ToolResult } from "../protocol.js";
import { OUTCOME_SUMMARY_MESSAGES } from "../i18n/outcomeSummaryMessages.js";
import { isSupportedLanguage } from "../i18n/languages.js";

// V4c-1: the spoken result of a multi-step turn (note plus reminder) is built from what was VERIFIED, never from
// the model's own claim. Pure: no I/O, no model text. Only fixed templates and a sanitised file name are spoken.

export type OutcomeStep = {
  kind: "note" | "reminder";
  status: "verified" | "already" | "uncertain" | "failed";
  target?: string;
};

const MAX_TARGET = 40;

// A file name only: last path segment, letters/digits/space and . _ - kept, capped. Anything else is dropped, so
// text from a page or file cannot become a sentence.
export function safeTarget(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const base = raw.split(/[\\/]/).filter(Boolean).pop() ?? "";
  const cleaned = base.replace(/[^\p{L}\p{N} ._-]/gu, "").replace(/\s{2,}/g, " ").trim().slice(0, MAX_TARGET).trim();
  // Only something that looks like a file name (it ends in an extension) is spoken; anything else becomes "the note".
  return /\.[A-Za-z0-9]{1,6}$/.test(cleaned) ? cleaned : undefined;
}

// Maps one tool result to a step, or undefined when the call is not a verifiable note/reminder step. Call with the
// result as the tool returned it (before any normalisation).
export function outcomeFromToolResult(name: string, result: ToolResult): OutcomeStep | undefined {
  const data = result.data as { reminderVerified?: unknown; alreadyDone?: unknown; code?: unknown; verifiedWrites?: unknown; alreadyWrites?: unknown } | undefined;
  if (name === "set_reminder") {
    if (result.ok && data?.reminderVerified === true) return { kind: "reminder", status: data.alreadyDone === true ? "already" : "verified" };
    return { kind: "reminder", status: result.ok ? "uncertain" : "failed" };
  }
  if (name === "pc_task") {
    if (result.ok && Array.isArray(data?.verifiedWrites) && data.verifiedWrites.length > 0) {
      const target = typeof data.verifiedWrites[0] === "string" ? data.verifiedWrites[0] : undefined;
      return { kind: "note", status: "verified", ...(target !== undefined && { target }) };
    }
    if (result.ok && Array.isArray(data?.alreadyWrites) && data.alreadyWrites.length > 0) {
      const target = typeof data.alreadyWrites[0] === "string" ? data.alreadyWrites[0] : undefined;
      return { kind: "note", status: "already", ...(target !== undefined && { target }) };
    }
    if (!result.ok && data?.code === "unverified_write") return { kind: "note", status: "uncertain" };
  }
  return undefined;
}

// Returns the sentence to speak, or undefined to keep today's behaviour. It speaks only when at least two
// note/reminder steps were attempted and at least one is verified; a single step or an all-failed turn keeps its
// existing message.
export function summarizeOutcomes(steps: OutcomeStep[], language: string): string | undefined {
  if (steps.length < 2 || !steps.some(s => s.status === "verified" || s.status === "already")) return undefined;
  const t = OUTCOME_SUMMARY_MESSAGES[isSupportedLanguage(language) ? language : "en"];
  return steps
    .map(s => {
      const target = safeTarget(s.target);
      if (s.kind === "note") return s.status === "verified" ? t.noteVerified(target) : s.status === "already" ? t.noteAlready(target) : s.status === "uncertain" ? t.noteUncertain(target) : t.noteFailed(target);
      return s.status === "verified" ? t.reminderVerified() : s.status === "already" ? t.reminderAlready() : s.status === "uncertain" ? t.reminderUncertain() : t.reminderFailed();
    })
    .join(" ");
}
