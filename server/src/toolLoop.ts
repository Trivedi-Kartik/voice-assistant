import type { ServerMessage, ToolResult } from "./protocol.js";
import { randomUUID } from "node:crypto";
import { directCommand, directReply } from "./directCommand.js";
import { TOOL_DEFINITIONS } from "./tools/toolDefinitions.js";
import { runLlmStep, type ChatMessage } from "./llm.js";
import {
  toolSchemasForCapabilities,
  SERVER_TOOL_SCHEMAS,
  SERVER_TOOL_NAMES,
  AUTOMATION_TOOL_SCHEMAS,
  AGENT_TOOL_SCHEMAS,
  AGENT_TOOL_NAMES,
  PC_AGENT_FEATURE,
  CONFIRMATION_PROMPTS,
} from "./tools/schemas.js";
import { TOOL_NAMES } from "./tools/toolNames.js";
import { keepCurrency } from "./agent/currency.js";
import { madeUpPath, withTabWords } from "./agent/tabWords.js";
import { browserControlScript, type BrowserScript } from "./agent/intents.js";
import { isDesktopAppendWithReminder, isStandaloneDesktopAppend } from "./agent/desktopAppend.js";
import { getMessages } from "./i18n/messages.js";
import { getConfirmationPrompt } from "./i18n/confirmationPrompts.js";
import { appendMessage } from "./memory/conversationStore.js";
import type { TaskStepKind } from "./tasks/taskStore.js";
import { outcomeFromToolResult, summarizeOutcomes, type OutcomeStep } from "./summary/outcomeSummary.js";

// Extracted from ws/session.ts (Phase 1 slice 3 — see docs/IMPLEMENTATION_ROADMAP.md
// and docs/TARGET_ARCHITECTURE.md §3). This is "the tool-calling loop" specifically —
// deciding and executing each step of one turn, given an already-resolved API key and
// history. Deliberately does NOT know about computer-use automation's own
// start/resume (those are only ever invoked from the pre-loop confirmation-resolution
// blocks that stay in Session, not from inside this loop) or about WS connection
// lifecycle at all — every side effect happens through `deps`, which is what makes
// this "callable independent of a live WS connection."

// Explicit about never verbalizing tool/function mechanics: without this, models
// occasionally narrate their own tool usage in plain-text form (e.g. literally
// writing "web_search(query: ...)" as if it were prose) instead of using the
// structured tool-calling mechanism — that text then gets spoken/shown to the
// user verbatim. sanitizeAssistantText() below is the defensive backstop for
// when a model does this anyway.
const TOOL_NAME_ALTERNATION = TOOL_NAMES.join("|");
const BARE_CALL_PATTERN = new RegExp(`\\b(${TOOL_NAME_ALTERNATION})\\s*\\([^)]*\\)`, "gi");
const FUNCTION_TAG_PATTERN = /<\/?function\b[^>]*>/gi;
// Non-global twin of the two patterns above, used only for detection (see
// looksLikeLeakedToolCall below) — deliberately a separate regex object, not
// .test() on the global ones: a global regex's .test() mutates its own
// lastIndex, so reusing BARE_CALL_PATTERN/FUNCTION_TAG_PATTERN here would give
// wrong answers on alternating calls depending on prior state.
const LEAK_DETECT_PATTERN = new RegExp(`(<\\/?function\\b[^>]*>)|(\\b(${TOOL_NAME_ALTERNATION})\\s*\\([^)]*\\))`, "i");

// Distinct from the documented tool_use_failed retry in llm.ts (a 400 the SDK
// throws): here Groq returns 200 with toolCalls empty because the model chose
// to write the call as prose instead of using the real mechanism. Confirmed
// live: "search for X" produced exactly this — no tool ever ran. Retry a
// couple of times before falling back to sanitizeAssistantText's honest
// failure message, same self-healing spirit as the other retry.
const MAX_LEAKED_CALL_RETRIES = 2;
const MAX_TOOL_LOOP_STEPS = 6; // bounded — a misbehaving model can't hang a session forever

function looksLikeLeakedToolCall(text: string): boolean {
  return LEAK_DETECT_PATTERN.test(text);
}

function sanitizeAssistantText(text: string, language: string): string {
  let cleaned = text.replace(/```[\s\S]*?```/g, "").trim();
  cleaned = cleaned.replace(FUNCTION_TAG_PATTERN, "").trim();
  cleaned = cleaned.replace(BARE_CALL_PATTERN, "").trim();
  cleaned = cleaned.replace(/\s{2,}/g, " ").trim();
  const messages = getMessages(language);
  // A leak was actually caught and stripped — say so honestly rather than
  // falsely implying success with a generic "Done."
  if (cleaned.length === 0 && text.trim().length > 0) {
    return messages.leakedCallFallback;
  }
  return cleaned.length > 0 ? cleaned : messages.doneFallback;
}

export interface ToolLoopDeps {
  apiKey: string;
  language: string;
  capabilities: string[];
  // Optional timing hook: stage("llm") returns a function to call when that stage ends (see ws/turnTimer.ts).
  stage?: (label: string) => () => void;
  // Runs a fixed key script in the user's Chrome (plain browser commands). No model is involved; see agent/scriptedPlanner.ts.
  runScript?: (script: BrowserScript) => Promise<ToolResult>;
  conversationId: string;
  history: ChatMessage[]; // mutated in place — the same array Session holds
  userMessageId?: string;
  dispatchToolCall(callId: string, name: string, args: unknown): Promise<ToolResult>;
  handleServerTool(name: string, args: unknown, sourceMessageId?: string): Promise<ToolResult>;
  speakAndEndTurn(text: string, pending?: ToolLoopResult["pendingConfirmation"], stored?: string): Promise<void>;
  recordTaskStep(kind: TaskStepKind, toolName?: string, result?: ToolResult): void;
  send(msg: ServerMessage): void;
  // Phase 1 slice 4: cooperative cancellation, checked at safe points between
  // steps — never aborts an in-flight Groq call or a pending client tool
  // round-trip mid-flight (that would need a real AbortSignal threaded all
  // the way through, a bigger change than this slice's scope). A call already
  // in progress finishes; the loop just won't take another step afterward.
  isCancelled(): boolean;
}

export function verifiedReminder(result: ToolResult): boolean {
  return result.ok && (result.data as { reminderVerified?: unknown } | undefined)?.reminderVerified === true;
}

export interface ToolLoopResult {
  outcome: "completed" | "paused" | "cancelled" | "failed";
  // Only set when outcome is "paused" via the generic confirmation gate — the
  // caller (Session) is responsible for storing this as its own cross-turn
  // pendingConfirmation state; this function has no notion of "next turn."
  pendingConfirmation?: { name: string; args: unknown };
}

// What tools already did for the user's last message, in words that need no model. A PC task words its own result in the
// user's language; other tools do not. Undefined when nothing was done.
function doneThisTurn(history: ChatMessage[], generic: string): string | undefined {
  const turn = history.slice(history.map((m) => m.role).lastIndexOf("user") + 1);
  // A screen task reports ok even when it was declined or gave up, so only its own words may be used.
  const tasks = new Set(turn.flatMap((m) => m.tool_calls ?? []).filter((c) => ["pc_task", "computer_use_task"].includes(c.function.name)).map((c) => c.id));
  const said: string[] = [];
  let other = false;
  for (const m of turn) {
    if (m.role !== "tool") continue;
    let result: Partial<ToolResult> | undefined;
    try { result = JSON.parse(m.content) as Partial<ToolResult>; } catch { continue; }
    if (result?.ok !== true || (result.data as { speakAndPause?: unknown } | undefined)?.speakAndPause) continue;
    if (tasks.has(m.tool_call_id ?? "") && typeof result.message === "string" && result.message.trim()) said.push(result.message);
    else other = true;
  }
  if (other) said.push(generic);
  return said.join(" ") || undefined;
}

// After this long in silence, a second PC task in the same turn is not started.
const LONG_TURN_MS = 25_000;

export async function runToolLoop(deps: ToolLoopDeps): Promise<ToolLoopResult> {
  const messages = getMessages(deps.language);
  const pcAgent = deps.capabilities.includes(PC_AGENT_FEATURE);
  const screenOff = deps.capabilities.includes("assistant_audio") && !deps.capabilities.includes("screen_ok");
  const tools = [
    ...toolSchemasForCapabilities(deps.capabilities),
    ...SERVER_TOOL_SCHEMAS,
    // computer_use_task stays for every client (it is the working path) EXCEPT one that has switched the screen permission off:
    // it announces itself (assistant_audio) but not screen_ok, and must never be offered screenshots and clicks.
    // Older clients send no features at all and keep the old behaviour. pc_task is added for beta clients.
    ...(screenOff ? [] : AUTOMATION_TOOL_SCHEMAS),
    ...(pcAgent ? AGENT_TOOL_SCHEMAS : []),
  ];
  let pendingConfirmation: { name: string; args: unknown } | undefined;
  // These only hand a page to the user's browser; nothing of it comes back.
  const startedAt = Date.now();
  let ranTask = false;
  let skippedTask = false;
  const OPEN_ONLY = new Set(["web_search", "open_url"]);
  let readable = false; // the page opened in a browser the PC agent can read
  let openedOnly: boolean | undefined; // true while every tool this turn only opened a page
  const outcomeSteps: OutcomeStep[] = []; // V4c-1: verified outcomes of this turn
  const currentUser = deps.history.at(-1);
  const previewRequest = pcAgent && deps.capabilities.includes("write_preview") && currentUser?.role === "user";
  const standaloneAppend = previewRequest && isStandaloneDesktopAppend(currentUser.content, deps.language);
  const needsNotePreview = standaloneAppend || (previewRequest && isDesktopAppendWithReminder(currentUser.content, deps.language));

  if (deps.isCancelled()) return { outcome: "cancelled" };

  // A resolved confirmation ends in a tool message. Never reinterpret the
  // earlier user transcript as a fresh command or replay it on a device error.
  const last = deps.history.at(-1);
  const direct = deps.language === "en" && last?.role === "user" ? directCommand(last.content) : null;
  if (direct && deps.capabilities.includes(direct.name) &&
      TOOL_DEFINITIONS.some(t => t.id === direct.name && t.kind === "client" && t.riskLevel === "low") &&
      !CONFIRMATION_PROMPTS[direct.name]) {
    const end = deps.stage?.(`tool:${direct.name}`);
    let result: ToolResult;
    try {
      result = await deps.dispatchToolCall(randomUUID(), direct.name, direct.args);
    } finally {
      end?.();
    }
    if (direct.name === "set_reminder" && !verifiedReminder(result)) {
      result = { ok: false, message: messages.unverifiedReminder };
    }
    deps.recordTaskStep("tool_call", direct.name, result);
    if (deps.isCancelled()) return { outcome: "cancelled" };
    const spoken = directReply(direct, result.ok);
    await deps.speakAndEndTurn(spoken);
    deps.recordTaskStep("assistant_text", undefined, { ok: result.ok, message: spoken });
    return { outcome: result.ok ? "completed" : "failed" };
  }

  // A plain browser command ("scroll down", "next tab") from a beta client runs a fixed key script: the model is not asked, and
  // the reply is exactly what the key press returned, so the bot cannot claim "scrolled" without doing it.
  if (pcAgent && deps.runScript) {
    const lastUser = [...deps.history].reverse().find((m) => m.role === "user");
    const script = typeof lastUser?.content === "string" ? browserControlScript(lastUser.content) : null;
    if (script) {
      const endScript = deps.stage?.("tool:browser_script");
      let scriptResult: ToolResult;
      try {
        scriptResult = await deps.runScript(script);
      } finally {
        endScript?.();
      }
      // The desktop can stop the task while we wait for its action result.
      if (deps.isCancelled()) return { outcome: "cancelled" };
      deps.recordTaskStep("server_tool", "pc_task", scriptResult); // keys were pressed or tried, so this turn was more than an answer
      const pauseWith = (scriptResult.data as { speakAndPause?: unknown } | undefined)?.speakAndPause;
      if (typeof pauseWith === "string" && pauseWith) {
        await deps.speakAndEndTurn(pauseWith);
        return { outcome: "paused" };
      }
      const spoken = sanitizeAssistantText(scriptResult.message, deps.language);
      deps.history.push({ role: "assistant", content: spoken });
      deps.send({ type: "assistant_text", text: spoken });
      await appendMessage(deps.conversationId, "assistant", spoken).catch((err) => console.error("[toolLoop] appendMessage(assistant) failed", err));
      deps.recordTaskStep("assistant_text", undefined, { ok: scriptResult.ok, message: spoken });
      return { outcome: "completed" };
    }
  }

  for (let step = 0; step < MAX_TOOL_LOOP_STEPS; step++) {
    if (deps.isCancelled()) return { outcome: "cancelled" };

    let assistantMessage, toolCalls;
    let leaked = false;
    for (let leakAttempt = 0; ; leakAttempt++) {
      const endLlm = deps.stage?.("llm");
      try {
        ({ assistantMessage, toolCalls } = await runLlmStep(deps.apiKey, deps.history, tools));
      } catch (err) {
        // Real bug: an order was placed after a yes, then only "usage limit reached" was shown, which invites a second order.
        if (deps.isCancelled()) return { outcome: "cancelled" };
        let done = summarizeOutcomes(outcomeSteps, deps.language) ??
          (openedOnly ? (readable ? messages.openedCanRead : messages.openedInBrowser) : undefined) ?? doneThisTurn(deps.history, messages.replyLost);
        if (done && skippedTask) done += ` ${messages.taskSkipped}`;
        if (!done) throw err;
        console.error("[toolLoop] no wording from the model, telling the result itself", err instanceof Error ? err.message : err);
        await deps.speakAndEndTurn(sanitizeAssistantText(done, deps.language));
        return { outcome: "completed" };
      } finally {
        endLlm?.();
      }
      if (deps.isCancelled()) return { outcome: "cancelled" };
      leaked = toolCalls.length === 0 && looksLikeLeakedToolCall(assistantMessage.content);
      if (!leaked || leakAttempt >= MAX_LEAKED_CALL_RETRIES) break;
      console.warn(`[llm] retrying leaked tool-call-as-text (attempt ${leakAttempt + 1}/${MAX_LEAKED_CALL_RETRIES})`);
    }
    if (step === 0 && needsNotePreview && toolCalls.length === 0 && /\bsay\s+["“'‘]?yes\b/i.test(assistantMessage.content)) {
      // The model described an approval that the device never prepared. Keep that prose out of history.
      const instructions = "The user requested a note append. Call pc_task once with the note part of the request, including its append mode and exact intended destination. Leave any reminder for a later step. Only the device can prepare an approval preview.";
      const originalSystem = deps.history[0]?.role === "system" ? deps.history[0] : undefined;
      const retryHistory: ChatMessage[] = [
        { role: "system", content: originalSystem ? `${originalSystem.content}\n\n${instructions}` : instructions },
        ...deps.history.slice(originalSystem ? 1 : 0),
      ];
      const endRetry = deps.stage?.("llm");
      try {
        ({ assistantMessage, toolCalls } = await runLlmStep(deps.apiKey, retryHistory, AGENT_TOOL_SCHEMAS.filter(tool => tool.function.name === "pc_task")));
      } finally {
        endRetry?.();
      }
      if (deps.isCancelled()) return { outcome: "cancelled" };
      if (toolCalls.length !== 1 || toolCalls[0].name !== "pc_task") {
        await deps.speakAndEndTurn("I couldn't prepare the note preview.");
        return { outcome: "failed" };
      }
    }
    deps.history.push(assistantMessage);

    if (toolCalls.length === 0) {
      // Seen with the real model: after a search it stated an invented price, match result and weather.
      const honest = openedOnly ? (readable ? messages.openedCanRead : messages.openedInBrowser) : undefined;
      const asked = deps.history.map((m) => m.role).lastIndexOf("user");
      const results = deps.history.slice(asked + 1).flatMap((m) => (m.role === "tool" ? [m.content ?? ""] : []));
      assistantMessage.content = honest ?? keepCurrency(assistantMessage.content ?? "", results, deps.history[asked]?.content ?? "");
      // The fixed summary replaces the model's words, so a task that was not started must be added to it.
      const summary = summarizeOutcomes(outcomeSteps, deps.language);
      const finalText = (summary && skippedTask ? `${summary} ${messages.taskSkipped}` : summary) ?? honest ?? sanitizeAssistantText(assistantMessage.content, deps.language);
      deps.send({ type: "assistant_text", text: finalText });
      await appendMessage(deps.conversationId, "assistant", finalText).catch((err) =>
        console.error("[toolLoop] appendMessage(assistant) failed", err)
      );
      deps.recordTaskStep("assistant_text", undefined, { ok: !leaked, message: finalText });
      return { outcome: leaked ? "failed" : "completed" }; // still written as text after every retry: what was asked never ran
    }

    // The model API requires a result for every tool in the batch, even on early exit.
    const skipRemaining = (from: number) => {
      for (const skipped of toolCalls.slice(from)) {
        deps.history.push({ role: "tool", tool_call_id: skipped.id, content: JSON.stringify({ ok: false, message: "Cancelled" }) });
      }
    };
    let awaitingConfirmation = false;
    for (const [index, call] of toolCalls.entries()) {
      if (deps.isCancelled()) {
        skipRemaining(index);
        return { outcome: "cancelled" };
      }
      // A model can name any tool. With the screen permission switched off (the client announces itself but not screen_ok),
      // computer_use_task is refused outright: no confirmation question, no screenshots.
      if (call.name === "computer_use_task" && screenOff) {
        deps.history.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ ok: false, message: "Screen access is switched off, so I can't do that by looking at the screen." }) });
        continue;
      }
      const confirmationPrompt = CONFIRMATION_PROMPTS[call.name];
      if (confirmationPrompt) {
        // Never dispatch a confirmation-gated tool immediately — always
        // answer its tool_call with a placeholder and let a later turn
        // resolve it for real. If two such calls land in the same batch,
        // only the first becomes resolvable via pendingConfirmation; the
        // second is simply never run — a sensitive tool physically cannot
        // execute without going through this state machine, however the
        // batch is shaped.
        pendingConfirmation ??= { name: call.name, args: call.args };
        awaitingConfirmation = true;
        deps.history.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify({ ok: false, message: messages.waitingForConfirmation }),
        });
        deps.recordTaskStep("confirmation_gate", call.name);
        continue;
      }
      // pc_task is only ever dispatched if it was actually offered to this client (a model can name any tool).
      if ((AGENT_TOOL_NAMES.has(call.name) && !pcAgent) ||
          (call.name === "set_reminder" && !deps.capabilities.includes("set_reminder"))) {
        deps.history.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ ok: false, message: "That isn't available on this device." }) });
        continue;
      }
      const serverSide = SERVER_TOOL_NAMES.has(call.name) || AGENT_TOOL_NAMES.has(call.name);
      const endTool = deps.stage?.(`tool:${call.name}`);
      let result: ToolResult;
      try {
        const said = currentUser?.role === "user" ? currentUser.content : "";
        const front = call.name === "open_url" ? madeUpPath((call.args as { url?: unknown } | null)?.url, said) : undefined;
        if (front && !pcAgent) call.args = { ...(call.args as object), url: front };
        if (front && pcAgent) {
          result = { ok: false, message: `The user did not say that address: its path was made from their words. Nothing was opened. Call pc_task now to open ${front} and find what they asked for there. Speech can be misheard, so look for similar words too.` };
        } else if (call.name === "pc_task" && ranTask && Date.now() - startedAt > LONG_TURN_MS) {
          skippedTask = true;
          result = { ok: false, message: "The user has waited long enough, so no second task was started. Answer now: say what was found and what is still missing, and offer to continue." };
        } else result = serverSide
          ? await deps.handleServerTool(call.name, call.args, deps.userMessageId)
          : await deps.dispatchToolCall(call.id, call.name, OPEN_ONLY.has(call.name) ? withTabWords(call.name, call.args as Record<string, unknown>, said) : call.args);
      } finally {
        endTool?.();
      }
      ranTask ||= call.name === "pc_task";
      const outcomeStep = outcomeFromToolResult(call.name, result);
      openedOnly = (openedOnly ?? true) && OPEN_ONLY.has(call.name) && result.ok;
      if (outcomeStep) outcomeSteps.push(outcomeStep);
      if (call.name === "set_reminder") {
        result = verifiedReminder(result)
          ? { ok: true, message: "Reminder saved and verified." }
          : { ok: false, message: messages.unverifiedReminder };
      }
      if (pcAgent && OPEN_ONLY.has(call.name) && result.ok) {
        readable = (result.data as { readable?: unknown } | undefined)?.readable === true;
        result = { ...result, message: `${result.message} You have not seen the page. If the user asked for anything beyond opening it (an answer, a price, a click), call pc_task now with the full goal and the address.` };
      }
      // A pause may carry a stored version of the question (the spoken one quotes untrusted text): the model and the
      // database only ever see the stored one.
      const pauseData = result.data as { speakAndPause?: unknown; speakAndPauseStored?: unknown } | undefined;
      const storedPause = typeof pauseData?.speakAndPauseStored === "string" ? pauseData.speakAndPauseStored : undefined;
      const spokenPause = typeof pauseData?.speakAndPause === "string" ? pauseData.speakAndPause : undefined;
      if (storedPause) result = { ...result, data: { ...pauseData, speakAndPause: storedPause, speakAndPauseStored: undefined } };
      deps.history.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
      deps.recordTaskStep(serverSide ? "server_tool" : "tool_call", call.name, result);
      const actionFailure = (result.data as { code?: unknown } | undefined)?.code;
      const browserClosed = call.name === "pc_task" && actionFailure === "browser_closed";
      if (!result.ok && (call.name === "set_reminder" ||
          browserClosed || (call.name === "pc_task" && (actionFailure === "unverified_write" || actionFailure === "file_case_conflict" ||
            actionFailure === "append_mode_rejected" || actionFailure === "write_preview_unavailable")))) {
        skipRemaining(index + 1);
        if (deps.isCancelled()) return { outcome: "cancelled" };
        const summary = summarizeOutcomes(outcomeSteps, deps.language);
        await deps.speakAndEndTurn(browserClosed && summary ? `${summary} ${result.message}` : summary ?? result.message);
        return { outcome: "failed" };
      }
      // A server tool can end the turn with a deterministic spoken question (the PC agent asking the user
      // something or asking for a confirmation); the answer arrives as the next voice turn.
      const pauseWith = spokenPause ?? (result.data as { speakAndPause?: unknown } | undefined)?.speakAndPause;
      if (typeof pauseWith === "string" && pauseWith) {
        if (deps.isCancelled()) continue;
        skipRemaining(index + 1);
        await (storedPause ? deps.speakAndEndTurn(pauseWith, undefined, storedPause) : deps.speakAndEndTurn(pauseWith));
        return { outcome: "paused" };
      }
      if (standaloneAppend && outcomeStep?.kind === "note" && outcomeStep.status === "already") {
        skipRemaining(index + 1);
        if (deps.isCancelled()) return { outcome: "cancelled" };
        await deps.speakAndEndTurn("That exact text was already added to the note.");
        return { outcome: "completed" };
      }
    }

    // Checked again here, not just at the top of the loop: a cancel could
    // have arrived while one of the calls above was still in flight. Takes
    // priority over speaking a confirmation question — if the user already
    // asked to stop, don't ask them something new.
    if (deps.isCancelled()) return { outcome: "cancelled" };

    if (awaitingConfirmation) {
      // Deterministic, not model-generated — reliable and free (no extra
      // Groq call), and avoids relying on the model to reliably follow
      // an "ask, don't call the tool again" instruction. See
      // docs/ARCHITECTURE.md.
      const confirmText = getConfirmationPrompt(deps.language, pendingConfirmation!.name)!(pendingConfirmation!.args);
      await deps.speakAndEndTurn(confirmText, pendingConfirmation);
      return { outcome: "paused", pendingConfirmation };
    }
  }

  // Loop exhausted without an explicit break: the model kept calling tools and never answered, so
  // the user hears nothing (a known gap, docs/SYSTEM_AUDIT.md §3, deliberately not changed here).
  // It is recorded as failed, not completed, so Activity never shows an unanswered turn as done.
  return { outcome: "failed" };
}
