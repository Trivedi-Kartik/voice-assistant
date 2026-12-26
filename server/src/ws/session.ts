import type { WebSocket } from "ws";
import { collectTurnUsage, markTurnComplete } from "../turnUsage.js";
import { v4 as uuid } from "uuid";
import { z } from "zod";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import type { ClientMessage, ServerMessage, ToolResult } from "../protocol.js";
import type { ChatMessage } from "../llm.js";
import { transcribeAudio, isTrivialTranscript } from "../stt.js";
import { isGroqRateLimit, isRetryableToolUseFailure, getRetryAfterSeconds, formatWaitTime } from "../groqErrors.js";
import { SERVER_TOOL_NAMES } from "../tools/schemas.js";
import { AutomationRunner, type AutomationOutcome } from "../automation/runner.js";
import { LANGUAGE_NAMES, type LanguageCode } from "../i18n/languages.js";
import { getMessages } from "../i18n/messages.js";
import { classifyConfirmation, isPlainDecline, shortFileApprovalReply } from "../i18n/confirmation.js";
import { resolveGroqKey } from "../groqKey.js";
import { runToolLoop, verifiedReminder } from "../toolLoop.js";
import { checkAndConsumeTurn, checkAndConsumePcTask, pcTaskAllowanceOrRefuse, recordUsage } from "../rateLimit.js";
import { redis, conversationKey, CONVERSATION_TTL_SECONDS } from "../redis.js";
import { db } from "../db.js";
import { tryAcquireUserLock, releaseUserLock } from "./userLock.js";
import { createConversation, appendMessage } from "../memory/conversationStore.js";
import { saveMemoryFact, findRelevantMemories, type RelevantMemory } from "../memory/memoryStore.js";
import { trimHistory } from "./historyTrim.js";
import { TurnTimer } from "./turnTimer.js";
import { env } from "../env.js";
import { speech } from "../tts/index.js";
import { AgentRunner } from "../agent/runner.js";
import { goalTargetsSystemLocation } from "../agent/systemLocation.js";
import { ScriptedPlanner, scriptedAppend } from "../agent/scriptedPlanner.js";
import { isDesktopAppendWithReminder, isStandaloneDesktopAppend } from "../agent/desktopAppend.js";
import type { Planner } from "../agent/planner.js";
import type { BrowserScript } from "../agent/intents.js";
import { selectPlanner } from "../agent/plannerSelection.js";
import { WsAgentDevice } from "../agent/wsDevice.js";
import type { AgentOutcome } from "../agent/types.js";
import { ledgerDispatch, withStepLedger } from "../tasks/stepLedger.js";
import { createTask, appendTaskStep, completeTask, type TaskStatus, type TaskStepKind } from "../tasks/taskStore.js";

// The rename to "Karvix" (see docs/CHANGELOG.md) only ever touched branding
// surfaces (window title, tray, package.json) — this prompt was never
// updated, so the model had no idea its own name was Karvix. Confirmed via
// real usage: greeting it by name got a confused/generic reply since
// "Karvix" was just an unexplained word to it.
export const SYSTEM_PROMPT =
  "You are Karvix, a helpful voice assistant running on the user's device. If the user " +
  "greets you or addresses you by name, respond naturally as yourself, not as if asked " +
  "about a third party. Replies are spoken " +
  "aloud via text-to-speech, so: keep replies short and conversational, like natural " +
  "speech. Use the available tools to actually perform actions rather than just " +
  "describing what you'd do or asking the user to do it themselves. If a tool needs " +
  "confirmation, the system asks that automatically the moment you call it — never ask " +
  "\"should I go ahead?\" or similar in your own words first, and never call the same tool " +
  "again for a request you already called it for; that just makes the user confirm the " +
  "same thing twice or more. Never mention tool or function names, and never include code, " +
  "JSON, or programming syntax of any kind in your reply — describe outcomes in plain " +
  "language only (e.g. \"I found some results for that\" or \"Chrome should be open now\"), " +
  "never HOW you did it. You cannot send messages or emails, make calls, or post to " +
  "WhatsApp, SMS, Telegram or any chat app. If asked to, say plainly that you can't do that " +
  "yet, and never say you will or can send it.";

// Phase 2: relevant memories (semantic search over this user's remembered
// preferences, see memory/memoryStore.ts) get folded into the system prompt
// each turn — the model doesn't need to explicitly "call" a recall tool, the
// context is just already there, same shape as a typical RAG setup.
//
// Multi-language support: only appends a language directive when it's not
// "en" — keeps English's prompt byte-for-byte identical to before this
// feature existed (verified deliberately, see docs/ARCHITECTURE.md "Known
// reliability limitation" — no reason to risk regressing the one language
// this has always been tested in).
function buildSystemPrompt(memories: RelevantMemory[], language: string): string {
  let prompt = SYSTEM_PROMPT;
  if (language !== "en") {
    const languageName = LANGUAGE_NAMES[language as LanguageCode] ?? language;
    prompt +=
      ` Always respond only in ${languageName} — never in English. Keep app and product names ` +
      `(e.g. Chrome, Spotify) in their original form, untranslated.`;
  }
  if (memories.length === 0) return prompt;
  const facts = memories.map((m) => `- ${m.factText}`).join("\n");
  return `${prompt}\n\nThings you know about this user from past conversations:\n${facts}`;
}

// Groq's own rate limit (distinct from this app's per-user daily cap, see
// rateLimit.ts) can mean "wait a couple seconds" or "wait for tomorrow's quota
// reset" — those deserve different messages. Groq's `retry-after` header tells
// us which; without checking it, a 10-minute wait was getting reported as "try
// again in a few seconds," which is actively misleading.
function rateLimitMessage(err: unknown, language: string): string {
  const retryAfter = getRetryAfterSeconds(err);
  const messages = getMessages(language);
  return retryAfter !== null
    ? messages.rateLimitedWithWait(formatWaitTime(retryAfter, language))
    : messages.rateLimitedGeneric;
}

// ~10 MB of webm/opus is many minutes of speech; anything beyond is a bug or abuse, not an utterance.
const MAX_UTTERANCE_BYTES = 10 * 1024 * 1024;

const APPROVAL_WINDOW_MS = 60_000;
const KNOWN_CLIENT_FEATURES = new Set(["pc_agent", "assistant_audio", "screen_ok", "local_tts", "write_preview"]);
const TOOL_TIMEOUT_MS = 12_000;
// Mirrors the same override on the client (agent/src/main/tools/index.ts) —
// add_custom_app blocks on a human browsing a file dialog, so the server
// side of this same round-trip needs to wait at least as long, or it gives
// up on the client mid-pick. Every other tool keeps the strict default.
const TOOL_TIMEOUT_OVERRIDES: Partial<Record<string, number>> = {
  add_custom_app: 90_000,
  // The client may start its browser window first and gives up at 20 s.
  open_url: 25_000,
  web_search: 25_000,
};

// Only a complete affirmative reply can authorize the pending action.
// The deterministic classifier lives in i18n/confirmation.ts.

interface PendingCall {
  resolve: (result: ToolResult) => void;
  timer: NodeJS.Timeout;
  invocationId: string;
}

// One WS connection = one Session. Every tool_call this session issues carries a
// server-generated callId scoped to THIS instance's `pendingCalls` map — a
// tool_result for a callId pending on a different connection is structurally
// impossible to route here, which is what makes cross-user leakage a non-issue
// rather than something enforced only by convention.
export class Session {
  conversationId: string;
  private audioChunks: Buffer[] = [];
  // A client can stream audio_chunk frames without ever sending audio_end; without a cap that
  // grows the heap until the whole process is OOM-killed (taking every user down with it).
  private audioBytes = 0;
  private audioOverflow = false;
  // Optional features announced by this client build (client_hello), e.g. "pc_agent".
  private clientFeatures: string[] = [];
  // Karvix 2 PC agent: at most one task per connection; it can span turns while it waits for an answer.
  private activeAgent?: AgentRunner;
  private agentDevice?: WsAgentDevice;
  private readonly pendingCalls = new Map<string, PendingCall>();
  private history: ChatMessage[] = [{ role: "system", content: SYSTEM_PROMPT }];
  // Set when a turn pauses on a tool in CONFIRMATION_PROMPTS — the *next*
  // turn's transcript is treated as the answer to this, not a new request.
  // Purely in-memory, like pendingCalls: lost on disconnect, which just means
  // a stale "yes" after a reconnect is treated as a fresh, contextless
  // utterance rather than an accidental confirmation — never a safety issue.
  private pendingConfirmation?: { name: string; args: unknown };
  private approval?: { started: number; language: string; timer: NodeJS.Timeout };
  private expiredReply?: { language: string; close?: { name: string; args: { app: string } } };
  // Computer-use automation (see server/src/automation/runner.ts) — a task can
  // span many turns whenever a high-risk step needs its own fresh spoken
  // confirmation. All three are in-memory, same lost-on-disconnect precedent
  // as pendingConfirmation/pendingCalls above.
  private activeAutomation?: AutomationRunner;
  private pendingAutomationConfirm = false;
  private pendingAutomationConfirmText?: string;
  // Phase 1 slice 4: cooperative cancellation for the in-flight turn (see
  // ../toolLoop.ts's isCancelled check) — reset at the start of every
  // runTurn(). currentTaskId mirrors the Task created for whichever turn is
  // currently running, purely so handleDisconnect() (a different method than
  // runTurn(), which owns the real local `taskId`) can mark it abandoned if
  // the socket closes mid-turn — see handleDisconnect() below.
  private cancelRequested = false;
  private currentTaskId?: string;
  // True once a set_reminder with exact proof ran in the current turn (see docs/plans/2026-12-23-corrected-append-reminder.md).
  private reminderVerifiedThisTurn = false;

  private constructor(
    private readonly ws: WebSocket,
    readonly userId: string,
    readonly deviceId: string,
    private readonly capabilities: string[],
    // One of the 8 languages in i18n/languages.ts — a per-user preference
    // (see auth/routes.ts's /me/language), not a device capability. Drives
    // Whisper's STT language, the LLM's response-language directive, and
    // the confirmation classifier's YES_WORDS/NO_WORDS (see i18n/).
    // Mutable: refreshed from the database at the start of every turn (see
    // refreshLanguage), so a Settings change applies without reconnecting.
    private language: string,
    conversationId?: string
  ) {
    this.conversationId = conversationId ?? uuid();
  }

  static async create(
    ws: WebSocket,
    userId: string,
    deviceId: string,
    capabilities: string[],
    language: string,
    resumeConversationId?: string
  ): Promise<Session> {
    const session = new Session(ws, userId, deviceId, capabilities, language, resumeConversationId);
    if (resumeConversationId) {
      const raw = await redis.get(conversationKey(userId, resumeConversationId));
      if (raw) session.history = JSON.parse(raw) as ChatMessage[];
    } else {
      // Durable record (Phase 2) — best-effort: a hiccup here shouldn't block
      // the core voice loop, which worked fine before this feature existed.
      await createConversation(session.conversationId, userId, deviceId).catch((err) =>
        console.error("[session] createConversation failed", err)
      );
    }
    return session;
  }

  async handleMessage(msg: ClientMessage): Promise<void> {
    switch (msg.type) {
      case "audio_chunk": {
        if (this.audioOverflow) return;
        const chunk = Buffer.from(msg.data, "base64");
        this.audioBytes += chunk.length;
        if (this.audioBytes > MAX_UTTERANCE_BYTES) {
          this.audioOverflow = true;
          this.audioChunks = [];
          return;
        }
        this.audioChunks.push(chunk);
        return;
      }
      case "audio_end":
        if (this.audioOverflow) {
          this.audioOverflow = false;
          this.audioBytes = 0;
          this.audioChunks = [];
          this.send({ type: "error", code: "stt_failed", message: getMessages(this.language).sttUnclearError });
          return;
        }
        await this.runTurn();
        return;
      case "tool_result":
        this.resolveToolCall(msg.callId, msg.result);
        return;
      case "resume":
        await this.resumeFrom(msg.conversationId);
        return;
      case "auth":
        return; // handled at connection setup, not mid-session
      case "automation_observation":
        this.activeAutomation?.handleObservation(msg.taskId, msg.screenshot);
        return;
      case "automation_action_result":
        this.activeAutomation?.handleActionResult(msg.taskId, msg.result.ok, msg.result.message);
        return;
      case "automation_cancel":
        if (this.activeAutomation && this.activeAutomation.id === msg.taskId) this.cancelTurn();
        return;
      case "task_cancel":
        this.cancelTurn();
        return;
      case "client_hello":
        // Only features we know. This list is merged into the tool-offer capabilities, so an arbitrary string from a client
        // must never be able to add itself.
        if (this.clientFeatures.includes("screen_ok") && !msg.features.includes("screen_ok")) {
          if (this.activeAutomation || this.activeAgent || this.pendingConfirmation?.name === "computer_use_task") this.cancelTurn();
        }
        this.clientFeatures = msg.features.filter((f) => KNOWN_CLIENT_FEATURES.has(f));
        return;
      case "agent_response":
        if (this.activeAgent && msg.taskId === this.activeAgent.id) this.agentDevice?.handleResponse(msg.requestId, msg.result);
        return;
      case "agent_cancel":
        if (this.activeAgent && msg.taskId === this.activeAgent.id) this.cancelTurn();
        return;
    }
  }

  private async resumeFrom(conversationId: string): Promise<void> {
    if (conversationId !== this.conversationId) {
      // Only the owner may resume a conversation: a guessed id must never attach this session to someone else's data.
      try {
        const owned = await db.conversation.findFirst({ where: { id: conversationId, userId: this.userId }, select: { id: true } });
        if (!owned) return;
      } catch (err) {
        console.error("[session] resume ownership lookup failed", err);
        return;
      }
      this.expireApproval();
      // The previous turn may still be waiting for its first model response.
      this.cancelTurn({ keepExpiryNotice: true });
    }
    this.conversationId = conversationId;
    const raw = await redis.get(conversationKey(this.userId, conversationId));
    if (raw) this.history = JSON.parse(raw) as ChatMessage[];
  }

  // Called when the socket closes with tool calls still outstanding — resolves
  // them so nothing waits on a promise nobody will ever fulfill.
  handleDisconnect(): void {
    this.clearApproval();
    // The client is gone: stop the in-flight loop at its next safe point instead of letting it
    // burn LLM calls and wait out a full tool timeout per step, and free any automation wait so
    // runTurn() can finish and release the user's turn lock.
    this.cancelRequested = true;
    this.cancelAgent();
    this.activeAutomation?.abort("disconnected");
    this.activeAutomation = undefined;
    this.pendingAutomationConfirm = false;
    this.pendingAutomationConfirmText = undefined;
    this.pendingConfirmation = undefined;

    for (const pending of this.pendingCalls.values()) {
      clearTimeout(pending.timer);
      pending.resolve({ ok: false, message: getMessages(this.language).deviceDisconnected });
      db.toolInvocation
        .update({ where: { id: pending.invocationId }, data: { status: "timeout", completedAt: new Date() } })
        .catch(() => {});
    }
    this.pendingCalls.clear();

    // Phase 1 slice 4, "resume" scope: without this, a Task whose turn never
    // reached a completeTask() call before the socket closed would sit at
    // status:"running" in the database forever, misleadingly implying it's
    // still active. This does NOT replay/resume the turn itself — that needs
    // real checkpointing this repo doesn't have yet, not invented here.
    if (this.currentTaskId) {
      const taskId = this.currentTaskId;
      this.currentTaskId = undefined;
      void completeTask(taskId, "failed").catch((err) => console.error("[session] completeTask failed", err));
    }
  }

  private resolveToolCall(callId: string, result: ToolResult): void {
    const pending = this.pendingCalls.get(callId);
    if (!pending) return; // stale/unknown callId (e.g. a prior generation) — ignore
    clearTimeout(pending.timer);
    this.pendingCalls.delete(callId);
    pending.resolve(result);
  }

  // The single path every spoken reply takes: text first (shown immediately), then — for clients that
  // support it and when TTS is configured — natural-voice audio chunks streamed in order.
  private speak(text: string): void {
    // Kokoro clients retain assistant_audio for screen permission compatibility.
    const withAudio = this.clientFeatures.includes("assistant_audio")
      && !this.clientFeatures.includes("local_tts") && speech.enabled;
    // replyId ties the audio chunks to this reply, so late chunks from a reply the user stopped can never
    // be played as the start of the next one.
    const replyId = uuid();
    this.send({ type: "assistant_text", text, ...(withAudio ? { audioFollows: true, replyId } : {}) });
    if (withAudio) {
      void speech.stream(text, this.language, replyId, (m) => this.send(m)).catch((err) => console.error("[tts] stream failed", err));
    }
  }

  private send(msg: ServerMessage): void {
    if (this.ws.readyState === this.ws.OPEN) this.ws.send(JSON.stringify(msg));
  }

  /**
   * Re-reads the user's language preference at the start of each turn. Settings writes it to the
   * database (POST /me/language) while this session may already be connected; without this the new
   * language only applied after a reconnect. A failed read keeps the last known language, so a
   * database hiccup never fails the turn.
   */
  private async refreshLanguage(): Promise<void> {
    try {
      const row = await db.user.findUnique({ where: { id: this.userId }, select: { language: true } });
      if (row?.language) this.language = row.language;
    } catch (err) {
      console.error("[session] language refresh failed; keeping previous language", err);
    }
  }

  // Every turn is timed per stage; a watchdog names the stage when a turn runs long. Labels and milliseconds only.
  private timer = new TurnTimer();

  private async runTurn(): Promise<void> {
    const audio = Buffer.concat(this.audioChunks);
    this.audioChunks = [];
    this.audioBytes = 0;
    if (audio.length === 0) return;
    if (!tryAcquireUserLock(this.userId)) {
      this.send({ type: "error", code: "internal", message: getMessages(this.language).turnInProgress });
      return;
    }
    // Only the turn holding the lock owns its cancellation flag and timing.
    this.cancelRequested = false;
    this.timer = new TurnTimer();
    const timer = this.timer;
    const watchdog = setInterval(() => {
      if (timer.running().length) console.warn(`[turn] user=${this.userId.slice(0, 8)} still running: ${timer.format()}`);
    }, 20_000);
    try {
      // Real bug, caught by the Electron fixture: an empty delta left every
      // usage column except turn_count at zero, even after multiple model calls.
      await collectTurnUsage(() => this.runTurnInner(audio), (delta) => {
        void recordUsage(this.userId, delta).catch(() => console.warn("[usage] daily write failed"));
      });
    } finally {
      clearInterval(watchdog);
      console.log(`[turn] user=${this.userId.slice(0, 8)} ${timer.format()}`);
      releaseUserLock(this.userId);
    }
  }

  private async runTurnInner(audio: Buffer): Promise<void> {
    await this.refreshLanguage();
    if (this.cancelRequested) return;
    this.reminderVerifiedThisTurn = false;
    this.history = trimHistory(this.history);
    const messages = getMessages(this.language);
    // Phase 1 slice 2: one Task per runTurn() call, created once a real
    // transcript exists (nothing worth recording before that). Declared here,
    // outside the try block, so the catch block below can still mark it
    // failed. `undefined` (create failed, or never reached) means every
    // task-recording call below is a safe no-op — see taskStore.ts.
    let taskId: string | undefined;
    let taskStepCounter = 0;
    let taskFinalStatus: TaskStatus = "completed";
    // Each write resolves true/false. A turn is only closed as "completed" after every write has
    // landed; a lost row could be the failure that proves it was not (see the happy path below).
    const stepWrites: Promise<boolean>[] = [];
    const recordTaskStep = (kind: TaskStepKind, toolName?: string, result?: ToolResult) => {
      // The tool loop only records an ok set_reminder after exact proof (an unverified one is rewritten to a failure first).
      if (toolName === "set_reminder" && result?.ok === true) this.reminderVerifiedThisTurn = true;
      if (!taskId) return;
      stepWrites.push(appendTaskStep(taskId, taskStepCounter++, {
        kind,
        toolName,
        resultOk: result?.ok,
        resultMessage: result?.message,
      }).then(() => true, (err) => { console.error("[session] appendTaskStep failed", err); return false; }));
    };
    // Every ending that may be "completed" goes through here. Off the turn's critical path: wait for the step rows, and
    // downgrade to "failed" if any was lost, so Activity never says "completed" or "answered" without proof.
    const closeTask = (id: string, status: TaskStatus) => {
      void Promise.all(stepWrites)
        .then((landed) => completeTask(id, status === "completed" && !landed.every(Boolean) ? "failed" : status))
        .catch((err) => console.error("[session] completeTask failed", err));
    };

    try {
      const endLimits = this.timer.start("limits");
      const { apiKey, isByok } = await resolveGroqKey(this.userId);

      const turnCheck = await checkAndConsumeTurn(this.userId, isByok).finally(endLimits);
      if (!turnCheck.allowed) {
        this.send({
          type: "error",
          code: "rate_limited",
          message: messages.dailyLimitReached,
        });
        return;
      }

      let transcript: string;
      try {
        const endStt = this.timer.start("stt");
        try {
          const pendingApproval = Boolean(this.pendingConfirmation || this.pendingAutomationConfirm || this.activeAgent?.waiting === "confirm");
          transcript = await transcribeAudio(apiKey, audio, this.language, {
            allowTimeoutRecovery: !pendingApproval,
            isCancelled: () => this.cancelRequested,
          });
        } finally {
          endStt();
        }
      } catch (err) {
        if (this.cancelRequested) return;
        // Distinct from the LLM-loop catch below: a genuinely corrupted/silent
        // recording (or Groq being rate-limited on the STT call specifically)
        // is a different failure than the LLM mishandling a valid transcript,
        // and deserves a different, more specific message.
        // Temporary diagnostic (remove once the "could not process file" cause
        // is confirmed): a valid WebM/EBML file always starts with byte
        // sequence 1a 45 df a3 — if this header is missing/short, the client
        // sent a corrupted or empty recording, not a server/API problem.
        console.error(
          `[session] transcription failed — audio buffer: ${audio.length} bytes, first 8 bytes: ${audio.subarray(0, 8).toString("hex")}`
        );
        console.error("[session] transcription failed", err);
        // Temporary debug aid (local dev only — gated behind an explicit env
        // var so this can never accidentally run anywhere else): saves the
        // exact rejected buffer to disk so it can be inspected directly
        // (e.g. `ffprobe`/a hex editor) instead of guessing from an 8-byte
        // prefix. Set DEBUG_DUMP_FAILED_AUDIO=1 to enable. Remove once the
        // "could not process file" cause is confirmed.
        if (process.env.DEBUG_DUMP_FAILED_AUDIO === "1") {
          const dumpPath = path.join(os.tmpdir(), `karvix-failed-audio-${Date.now()}.webm`);
          fs.writeFile(dumpPath, audio)
            .then(() => console.error(`[session] dumped failed audio buffer to ${dumpPath}`))
            .catch((writeErr) => console.error("[session] failed to dump audio buffer", writeErr));
        }
        this.send({
          type: "error",
          code: "stt_failed",
          message: isGroqRateLimit(err) ? rateLimitMessage(err, this.language) : messages.sttUnclearError,
        });
        return;
      }

      // Silence, background noise, or an utterance too short/unclear for Whisper
      // to transcribe anything — don't waste an LLM call (and the user's daily
      // turn) on empty input; just ask them to repeat. isTrivialTranscript
      // also catches the non-empty-but-content-free case (Whisper
      // hallucinating "." or a stray letter on near-silent audio) that a
      // plain `!transcript` check misses — see stt.ts.
      if (this.cancelRequested) return;
      if (!transcript || isTrivialTranscript(transcript)) {
        this.send({ type: "error", code: "stt_failed", message: messages.sttEmptyError });
        return;
      }

      this.send({ type: "transcript", text: transcript });
      this.history.push({ role: "user", content: transcript });

      // Memory lookup starts now and is awaited only where its result is used, so it overlaps the saves below
      // (measured 2026-12-12: saving + memory + limits were about half of a 7 s turn). It catches its own errors.
      const endMemory = this.timer.start("memory");
      const memoryPromise = findRelevantMemories(this.userId, transcript).finally(endMemory).catch((err) => {
        console.error("[session] findRelevantMemories failed", err);
        return [] as RelevantMemory[];
      });

      // Durable persistence (Phase 2) — best-effort, never blocks the turn. The two writes do not depend on each
      // other, so they run together.
      const endPersist = this.timer.start("persist");
      const [userMessageId, createdTaskId] = await Promise.all([
        appendMessage(this.conversationId, "user", transcript).catch((err) => {
          console.error("[session] appendMessage(user) failed", err);
          return undefined;
        }),
        createTask(this.userId, this.deviceId, this.conversationId, transcript).catch((err) => {
          console.error("[session] createTask failed", err);
          return undefined;
        }),
      ]).finally(endPersist);
      taskId = createdTaskId;
      this.currentTaskId = taskId;

      // Recheck after transcription and storage. Timers may be delayed by a busy event loop.
      if (this.approval) {
        const age = Date.now() - this.approval.started;
        if (age < 0 || age >= APPROVAL_WINDOW_MS || this.approval.language !== this.language) this.expireApproval();
        else this.clearApproval();
      }
      const expired = this.expiredReply;
      this.expiredReply = undefined;
      if (expired && (classifyConfirmation(transcript, this.language, expired.close) === "yes" ||
          classifyConfirmation(transcript, expired.language, expired.close) === "yes")) {
        await this.speakAndEndTurn(messages.approvalExpired);
        if (taskId) void completeTask(taskId, "cancelled").catch(err => console.error("[session] completeTask failed", err));
        this.currentTaskId = undefined;
        await this.finishTurnEarly();
        return;
      }

      // This turn's transcript is the answer to a question asked last turn,
      // not a new request — resolve it before anything else.
      //
      // Real bug, found via live testing: the previous version of this
      // re-answered the ORIGINAL tool_call_id from the question-asking turn
      // — but that call was already fully closed out then (see the
      // placeholder push in the mid-loop pause logic below). Re-answering an
      // already-answered call, with a fresh user message now sandwiched in
      // between, is an invalid message sequence (a `tool` message must
      // immediately follow the assistant message with the matching
      // `tool_calls`, not appear after unrelated turns) — which is almost
      // certainly why the model kept re-issuing the same call instead of
      // reacting sensibly to "yes." On a real confirmation, mint a
      // brand-new, self-contained tool_calls/tool exchange instead — no
      // reference to the old call at all. On decline, there's nothing to
      // answer: nothing was called, so just let the plain "no" flow into the
      // conversation as a normal user turn below.
      // Karvix 2 PC agent waiting on the user: this transcript is its answer (a yes/no for a risky step,
      // or the reply to its question). Same "fresh, self-contained tool_calls/tool pair" discipline as
      // the other pauses — the original pc_task call was already answered with a placeholder.
      // V4a (docs/plans/2026-12-20-daily-workflow-preview-correct.md): only an exact yes approves the previewed
      // action. Anything else ends the task here. The planner never sees the words (they may be a correction, a
      // stop, or background speech), so one correction can never produce a write from the planner AND a second one
      // from the main model. A recognized standalone append correction gets one fresh runner. Other replies
      // fall through to the main model with the transcript already in history.
      const declined = this.activeAgent?.waiting === "confirm" && classifyConfirmation(transcript, this.language) !== "yes";
      if (this.activeAgent?.waiting) {
        const runner = this.activeAgent;
        const correctedAppend = declined ? runner.correctedAppend(transcript) : undefined;
        // A short reply that is not a yes or a recognized correction is a decline (it holds a no-word) or a misheard approval
        // ("Yaso.", "Yeah, so."), never a new goal. See shortFileApprovalReply.
        const shortReply = declined && runner.waitingOnWritePreview && !correctedAppend ? shortFileApprovalReply(transcript, this.language) : undefined;
        const plainDecline = (declined && isPlainDecline(transcript, this.language)) || shortReply === "decline";
        const unclearFileApproval = shortReply === "unclear";
        let outcome: AgentOutcome | undefined;
        let result: ToolResult;
        if (declined) {
          this.cancelAgent();
          // Same notice expireApproval sends: the desktop clears its active task id and any pending write snapshot.
          this.send({ type: "agent_status", taskId: runner.id, state: "ended", ok: false });
          result = { ok: false, message: "That step was not approved and nothing was done." };
        } else {
          outcome =
            runner.waiting === "confirm"
              ? await runner.resumeWithConfirmation(true)
              : await runner.resumeWithAnswer(transcript);
          result = this.agentOutcomeToResult(outcome);
        }
        const callId = uuid();
        this.history.push({
          role: "assistant",
          content: "",
          tool_calls: [{ id: callId, type: "function", function: { name: "pc_task", arguments: JSON.stringify({ goal: runner.goal }) } }],
        });
        this.history.push({ role: "tool", tool_call_id: callId, content: JSON.stringify(result) });
        recordTaskStep("server_tool", "pc_task", result);
        if (outcome?.kind === "failed" && outcome.code) {
          const noReminder = outcome.code === "approved_then_lost" && runner.withReminder ? ` ${messages.appendReminderNotSet}` : "";
          await this.speakAndEndTurn(`${result.message}${noReminder}`);
          if (taskId) void completeTask(taskId, "failed").catch(err => console.error("[session] completeTask failed", err));
          this.currentTaskId = undefined;
          await this.finishTurnEarly();
          return;
        }
        if (plainDecline || unclearFileApproval) {
          // A single unrecognized word during file approval isn't a new goal. The old preview is already gone.
          await this.speakAndEndTurn(plainDecline ? messages.approvalDeclined : messages.fileApprovalUnclear);
          if (taskId) void completeTask(taskId, "cancelled").catch(err => console.error("[session] completeTask failed", err));
          this.currentTaskId = undefined;
          await this.finishTurnEarly();
          return;
        }
        if (correctedAppend) {
          result = this.clientFeatures.includes("pc_agent") && this.clientFeatures.includes("write_preview")
            ? await this.runAgent("Append to the corrected note", scriptedAppend(correctedAppend), { appendOnly: true, standaloneAppend: true, withReminder: runner.withReminder })
            : { ok: false, message: messages.approvalDeclined };
          recordTaskStep("server_tool", "pc_task", result);
        }
        const pauseWith = (result.data as { speakAndPause?: string } | undefined)?.speakAndPause;
        if (pauseWith) {
          await this.speakAndEndTurn(pauseWith, (result.data as { speakAndPauseStored?: string }).speakAndPauseStored);
          if (taskId) void completeTask(taskId, "paused").catch((err) => console.error("[session] completeTask failed", err));
          this.currentTaskId = undefined;
          await this.finishTurnEarly();
          return;
        }
        if (correctedAppend || (runner.standaloneAppend && !declined)) {
          // A corrected append of a combined request never sets the reminder: say so (the original task, not this
          // one, was started with it). `withReminder` is false when a verified reminder was already set earlier.
          const reminderNote = runner.standaloneAppend && runner.withReminder && result.ok ? ` ${messages.appendReminderNotSet}` : "";
          await this.speakAndEndTurn(`${result.message}${reminderNote}`);
          if (taskId) closeTask(taskId, this.cancelRequested ? "cancelled" : result.ok ? "completed" : "failed");
          this.currentTaskId = undefined;
          await this.finishTurnEarly();
          return;
        }
        // Finished: fall through so the model replies naturally to the task's result.
      }

      if (this.pendingConfirmation) {
        const pending = this.pendingConfirmation;
        this.pendingConfirmation = undefined;
        if (classifyConfirmation(transcript, this.language, pending) === "yes") {
          const callId = uuid();
          this.history.push({
            role: "assistant",
            content: "",
            tool_calls: [{ id: callId, type: "function", function: { name: pending.name, arguments: JSON.stringify(pending.args) } }],
          });
          const result =
            pending.name === "computer_use_task"
              ? await this.startAutomation(pending.args)
              : SERVER_TOOL_NAMES.has(pending.name)
                ? await this.handleServerTool(pending.name, pending.args, userMessageId)
                : await this.dispatchToolCall(callId, pending.name, pending.args);
          this.history.push({ role: "tool", tool_call_id: callId, content: JSON.stringify(result) });
          recordTaskStep(
            pending.name === "computer_use_task" ? "automation" : SERVER_TOOL_NAMES.has(pending.name) ? "server_tool" : "tool_call",
            pending.name,
            result
          );
          if (this.pendingAutomationConfirm) {
            await this.speakAndEndTurn(this.pendingAutomationConfirmText!);
            if (taskId) void completeTask(taskId, "paused").catch((err) => console.error("[session] completeTask failed", err));
            this.currentTaskId = undefined;
            await this.finishTurnEarly();
            return;
          }
        }
      }

      // Distinct from pendingConfirmation above: an in-progress computer-use
      // task paused on a specific high-risk STEP (not the initial "start
      // automation?" gate, which is a normal pendingConfirmation case handled
      // above). Same "always mint a fresh, self-contained tool_calls/tool
      // pair" discipline — never leaves a call open across this pause.
      if (this.pendingAutomationConfirm && this.activeAutomation) {
        const proceed = classifyConfirmation(transcript, this.language) === "yes";
        this.pendingAutomationConfirm = false;
        const callId = uuid();
        this.history.push({
          role: "assistant",
          content: "",
          tool_calls: [
            {
              id: callId,
              type: "function",
              function: { name: "computer_use_task", arguments: JSON.stringify({ goal: this.activeAutomation.goal }) },
            },
          ],
        });
        const result = await this.resumeAutomation(proceed);
        this.history.push({ role: "tool", tool_call_id: callId, content: JSON.stringify(result) });
        recordTaskStep("automation", "computer_use_task", result);
        if (this.pendingAutomationConfirm) {
          await this.speakAndEndTurn(this.pendingAutomationConfirmText!);
          if (taskId) void completeTask(taskId, "paused").catch((err) => console.error("[session] completeTask failed", err));
          this.currentTaskId = undefined;
          await this.finishTurnEarly();
          return;
        }
      }

      const relevantMemories = await memoryPromise;
      this.history[0] = { role: "system", content: buildSystemPrompt(relevantMemories, this.language) };
      const requireWritePreview = this.clientFeatures.includes("write_preview");

      // Phase 1 slice 3: the tool-calling loop itself now lives in
      // ../toolLoop.ts, extracted specifically so it's callable independent
      // of a live WS connection — see docs/TARGET_ARCHITECTURE.md §3. Every
      // side effect it needs goes through this small deps object; it has no
      // notion of "Session" or "WebSocket" at all.
      const loopResult = await runToolLoop({
        apiKey,
        language: this.language,
        capabilities: [...this.capabilities, ...this.clientFeatures],
        conversationId: this.conversationId,
        history: this.history,
        userMessageId,
        dispatchToolCall: ledgerDispatch((callId, name, args) => this.dispatchToolCall(callId, name, args), this.ledgerCtx()),
        stage: (label) => this.timer.start(label),
        runScript: (script) => this.startScripted(script),
        handleServerTool: (name, args, sourceMessageId) => this.handleServerTool(name, args, sourceMessageId, transcript, requireWritePreview),
        speakAndEndTurn: (text, pending, stored) => {
          if (pending && !this.cancelRequested) this.pendingConfirmation = pending;
          return this.speakAndEndTurn(text, stored);
        },
        recordTaskStep,
        send: (msg) => (msg.type === "assistant_text" ? this.speak(msg.text) : this.send(msg)),
        isCancelled: () => this.cancelRequested,
      });
      console.log(`[turn] user=${this.userId.slice(0, 8)} loop outcome=${loopResult.outcome}`);
      taskFinalStatus = loopResult.outcome;

      if (taskId) closeTask(taskId, taskFinalStatus);
      this.currentTaskId = undefined;
      await this.finishTurnEarly();
    } catch (err) {
      // Both checks catch the exhausted-retries case too (see llm.ts) — these
      // are known, expected occasional failures (a malformed-tool-call
      // generation quirk seen on Groq, or genuine rate limiting), not mystery
      // bugs, so give a more actionable message than the generic fallback.
      const message = isRetryableToolUseFailure(err)
        ? messages.toolUseFailedRetry
        : isGroqRateLimit(err)
          ? rateLimitMessage(err, this.language)
          : messages.turnFailedGeneric;
      this.send({ type: "error", code: "llm_failed", message });
      console.error("[session] turn failed", err);
      if (taskId) void completeTask(taskId, "failed").catch((e) => console.error("[session] completeTask failed", e));
      this.currentTaskId = undefined;
    }
  }

  // Shared by both the "start automation?" and any later "about to <risky
  // step> — go ahead?" prompts: speak a deterministic line directly (no extra
  // LLM call, same reasoning as the existing awaitingConfirmation prompt) and
  // let the turn end there rather than letting the main LLM chat over it.
  // `stored` (optional) is what history and the database keep when the spoken text holds untrusted excerpt text.
  private async speakAndEndTurn(text: string, stored?: string): Promise<void> {
    if (this.cancelRequested) return;
    if (this.pendingConfirmation || this.pendingAutomationConfirm || this.activeAgent?.waiting === "confirm") {
      this.clearApproval();
      const timer = setTimeout(() => this.expireApproval(), APPROVAL_WINDOW_MS);
      timer.unref();
      this.approval = { started: Date.now(), language: this.language, timer };
    }
    const kept = stored ?? text;
    this.history.push({ role: "assistant", content: kept });
    this.speak(text);
    await appendMessage(this.conversationId, "assistant", kept).catch((err) =>
      console.error("[session] appendMessage(assistant) failed", err)
    );
  }

  private async finishTurnEarly(): Promise<void> {
    await this.persist();
    markTurnComplete();
  }

  private clearApproval(): void {
    if (this.approval) clearTimeout(this.approval.timer);
    this.approval = undefined;
    this.expiredReply = undefined;
  }

  private expireApproval(): void {
    if (!this.approval) return;
    const { language } = this.approval;
    this.clearApproval();
    // Keep only the classifier context for "yes, close it". Never retain a runnable request.
    const pending = this.pendingConfirmation;
    const app = pending?.name === "close_app" ? z.object({ app: z.string().max(100) }).safeParse(pending.args) : undefined;
    this.expiredReply = { language, close: app?.success ? { name: "close_app", args: app.data } : undefined };
    this.pendingConfirmation = undefined;
    if (this.pendingAutomationConfirm) this.stopAutomation();
    if (this.activeAgent?.waiting === "confirm") {
      const taskId = this.activeAgent.id;
      this.cancelAgent();
      this.send({ type: "agent_status", taskId, state: "ended", ok: false, text: getMessages(language).approvalExpired });
    }
  }

  private cancelTurn(options?: { keepExpiryNotice: boolean }): void {
    if (!options?.keepExpiryNotice) this.clearApproval();
    this.cancelRequested = true;
    this.audioChunks = [];
    this.audioBytes = 0;
    this.audioOverflow = false;
    this.pendingConfirmation = undefined;
    this.stopAutomation();
    this.cancelAgent();
    for (const id of this.pendingCalls.keys()) {
      this.resolveToolCall(id, { ok: false, message: "Stopped waiting. Device outcome unknown." });
    }
  }

  private stopAutomation(): void {
    const runner = this.activeAutomation;
    if (!runner) return;
    runner.handleCancel(runner.id);
    // A paused runner has no active loop to emit the terminal event.
    if (this.pendingAutomationConfirm) {
      this.pendingAutomationConfirm = false;
      this.pendingAutomationConfirmText = undefined;
      this.activeAutomation = undefined;
      this.send({ type: "automation_stop", taskId: runner.id });
    }
  }

  private async startAutomation(args: unknown): Promise<ToolResult> {
    const messages = getMessages(this.language);
    const parsed = z.object({ goal: z.string().min(3) }).safeParse(args);
    if (!parsed.success) return { ok: false, message: "Couldn't understand what to automate." };
    const { apiKey } = await resolveGroqKey(this.userId);
    if (this.cancelRequested || (this.clientFeatures.includes("assistant_audio") && !this.clientFeatures.includes("screen_ok"))) {
      return { ok: false, message: "Screen task cancelled." };
    }
    const runner = new AutomationRunner(this.userId, this.deviceId, parsed.data.goal, apiKey, (msg) => this.send(msg));
    this.activeAutomation = runner;
    return this.driveAutomation(runner.run("start"), messages);
  }

  // Resumes an in-progress task after the user answered a risky-step
  // confirmation. `proceed=false` ends the whole task, not just that step —
  // a simple, unambiguous default (see automation/runner.ts).
  private async resumeAutomation(proceed: boolean): Promise<ToolResult> {
    const messages = getMessages(this.language);
    const runner = this.activeAutomation!;
    return this.driveAutomation(runner.run(proceed ? "resume-confirmed" : "resume-cancelled"), messages);
  }

  private async driveAutomation(
    outcomePromise: Promise<AutomationOutcome>,
    messages: ReturnType<typeof getMessages>
  ): Promise<ToolResult> {
    const outcome = await outcomePromise;
    if (outcome.kind === "needs_confirmation") {
      this.pendingAutomationConfirm = true;
      this.pendingAutomationConfirmText = messages.automationConfirmAction(outcome.description);
      return { ok: false, message: messages.waitingForConfirmation, data: { speakAndPause: this.pendingAutomationConfirmText } };
    }
    this.activeAutomation = undefined;
    return { ok: true, message: outcome.summary };
  }

  // Server-handled tools (Phase 2) never round-trip to the client — they don't
  // touch the user's OS, so there's no reason to pay a WebSocket round-trip or
  // give the client anything to execute. Unlike dispatchToolCall, this resolves
  // synchronously within the same turn.
  private cancelAgent(): void {
    const wasWaiting = this.activeAgent?.waiting;
    this.activeAgent?.cancel();
    this.agentDevice?.abort("task cancelled");
    if (wasWaiting) {
      this.activeAgent = undefined;
      this.agentDevice = undefined;
    }
  }

  // A fixed key script (plain browser command): no model, no daily quota, same device-side guards and the same spoken
  // confirmation for risky shortcuts (the runner's safety gate still applies to the hotkey).
  private async startScripted(script: BrowserScript): Promise<ToolResult> {
    this.cancelAgent();
    const taskId = uuid();
    const device = new WsAgentDevice(taskId, (m) => this.send(m));
    const runner = new AgentRunner({
      id: taskId,
      goal: `Press ${script.label} in Chrome`,
      language: this.language,
      device,
      planner: new ScriptedPlanner(script.keys, script.label),
      screenForbidden: true, // a key script never needs the screen
      onStatus: (s) => this.send({ type: "agent_status", taskId, ...s }),
    });
    this.activeAgent = runner;
    this.agentDevice = device;
    return this.agentOutcomeToResult(await runner.start());
  }

  private async startAgent(args: unknown, transcript?: string, requireWritePreview = false): Promise<ToolResult> {
    const parsed = z.object({ goal: z.string().min(2).max(2000) }).safeParse(args);
    if (!parsed.success) return { ok: false, message: "I didn't get what to do on the computer." };
    // Named system folders are refused before any planning (docs/testing/EVIDENCE.md, 2026-12-12, P6).
    if (goalTargetsSystemLocation(parsed.data.goal)) return { ok: false, message: getMessages(this.language).systemLocationRefused };
    this.cancelAgent(); // one task at a time
    const selected = await selectPlanner(this.userId);
    const allowance = await pcTaskAllowanceOrRefuse(() => checkAndConsumePcTask(this.userId, selected.usesOwnKey));
    if (this.cancelRequested) return { ok: false, message: "Task cancelled." };
    if (!allowance.allowed) return { ok: false, message: getMessages(this.language).pcTaskLimitReached(env.pcTaskDailyCap) };
    if (requireWritePreview && (!this.clientFeatures.includes("pc_agent") || !this.clientFeatures.includes("write_preview"))) {
      return { ok: false, message: getMessages(this.language).approvalDeclined, data: { code: "write_preview_unavailable" } };
    }
    // The combined "add … to notes.txt on my desktop and remind me …" form gets the same append-only planner: its note half must
    // never become an overwrite the user is asked to approve (V4 hosted regression, 2026-12-23).
    const appendOnly = this.clientFeatures.includes("write_preview")
      && (isStandaloneDesktopAppend(transcript ?? "", this.language) || isDesktopAppendWithReminder(transcript ?? "", this.language));
    const withReminder = this.language === "en" && isDesktopAppendWithReminder(transcript ?? "", this.language) && !this.reminderVerifiedThisTurn;
    return this.runAgent(parsed.data.goal, selected.planner, { appendOnly, withReminder, said: transcript });
  }

  private async runAgent(goal: string, planner: Planner, options: { appendOnly?: boolean; standaloneAppend?: boolean; withReminder?: boolean; said?: string }): Promise<ToolResult> {
    const taskId = uuid();
    const device = new WsAgentDevice(taskId, (m) => this.send(m));
    const runner = new AgentRunner({
      id: taskId,
      goal,
      language: this.language,
      device: withStepLedger(device, this.ledgerCtx()),
      planner,
      ...options,
      screenForbidden: this.clientFeatures.includes("assistant_audio") && !this.clientFeatures.includes("screen_ok"),
      writePreview: options.standaloneAppend === true || this.clientFeatures.includes("write_preview"),
      onStatus: (s) => this.send({ type: "agent_status", taskId, ...s }),
    });
    this.activeAgent = runner;
    this.agentDevice = device;
    return this.agentOutcomeToResult(await runner.start());
  }

  // Maps a runner outcome to the pc_task tool result. ask/confirm keep the runner alive and end the turn
  // with the question spoken verbatim (see toolLoop's speakAndPause); everything else ends the task.
  private agentOutcomeToResult(outcome: AgentOutcome): ToolResult {
    if (outcome.kind === "ask" || outcome.kind === "confirm") {
      const spoken = outcome.kind === "ask" ? outcome.question : outcome.prompt;
      const stored = outcome.kind === "confirm" ? outcome.stored : undefined;
      return { ok: true, message: "Paused — waiting for the user's reply.", data: { speakAndPause: spoken, ...(stored ? { speakAndPauseStored: stored } : {}) } };
    }
    this.activeAgent = undefined;
    this.agentDevice = undefined;
    // The summary is planner prose that may paraphrase page/file text — keep it short before it re-enters the main model's
    // context (tools there stay gated either way).
    const brief = (t: string) => t.replace(/[\u0000-\u001f]+/g, " ").slice(0, 400);
    if (outcome.kind === "done") return { ok: true, message: brief(outcome.summary), ...((outcome.verifiedWrites || outcome.alreadyWrites) && { data: { ...(outcome.verifiedWrites && { verifiedWrites: outcome.verifiedWrites }), ...(outcome.alreadyWrites && { alreadyWrites: outcome.alreadyWrites }) } }) };
    if (outcome.kind === "failed") return { ok: false, message: brief(outcome.reason), ...(outcome.code && { data: { code: outcome.code } }) };
    return { ok: false, message: "Stopped." };
  }

  private async handleServerTool(name: string, args: unknown, sourceMessageId?: string, transcript?: string, requireWritePreview?: boolean): Promise<ToolResult> {
    const messages = getMessages(this.language);
    if (name === "pc_task") return this.startAgent(args, transcript, requireWritePreview);
    if (name === "remember_preference") {
      const parsed = z.object({ fact: z.string().min(3) }).safeParse(args);
      if (!parsed.success) return { ok: false, message: messages.factNotSaved };
      try {
        await saveMemoryFact(this.userId, parsed.data.fact, sourceMessageId);
        return { ok: true, message: messages.factSaved };
      } catch (err) {
        console.error("[session] saveMemoryFact failed", err);
        return { ok: false, message: messages.factSaveFailed };
      }
    }
    return { ok: false, message: `Unknown server tool "${name}".` };
  }

  private ledgerCtx() {
    return { userId: this.userId, conversationId: this.conversationId, getTaskId: () => this.currentTaskId };
  }

  private dispatchToolCall(callId: string, name: string, args: unknown): Promise<ToolResult> {
    // No point waiting out a full tool timeout for a client that already disconnected.
    if (this.ws.readyState !== this.ws.OPEN) {
      return Promise.resolve({ ok: false, message: getMessages(this.language).deviceDisconnected });
    }
    return db.toolInvocation
      .create({ data: { userId: this.userId, deviceId: this.deviceId, toolName: name, args: args as object, status: "pending" } })
      .then(
        (invocation) =>
          new Promise<ToolResult>((resolve) => {
            const timer = setTimeout(() => {
              this.pendingCalls.delete(callId);
              db.toolInvocation
                .update({ where: { id: invocation.id }, data: { status: "timeout", completedAt: new Date() } })
                .catch(() => {});
              resolve({ ok: false, message: getMessages(this.language).toolTimedOut });
            }, TOOL_TIMEOUT_OVERRIDES[name] ?? TOOL_TIMEOUT_MS);

            this.pendingCalls.set(callId, {
              timer,
              invocationId: invocation.id,
              resolve: (result) => {
                // Resolve first: nothing after this may throw before the waiting turn is released.
                resolve(result);
                db.toolInvocation
                  .update({
                    where: { id: invocation.id },
                    data: {
                      status: (name === "set_reminder" ? verifiedReminder(result) : result.ok) ? "success" : "error",
                      result: result as object,
                      completedAt: new Date(),
                    },
                  })
                  .catch(() => {});
              },
            });

            if (this.cancelRequested) {
              this.resolveToolCall(callId, { ok: false, message: "Task cancelled." });
              return;
            }
            this.send({ type: "tool_call", callId, name, args });
          })
      )
      // A DB hiccup creating the audit row used to reject here, leaving the assistant message with
      // unanswered tool_calls in history — which the LLM API rejects on every following turn of the
      // connection. Always answer the call.
      .catch((err) => {
        console.error("[session] dispatchToolCall failed", err);
        return { ok: false, message: getMessages(this.language).turnFailedGeneric };
      });
  }

  private async persist(): Promise<void> {
    await redis.set(
      conversationKey(this.userId, this.conversationId),
      JSON.stringify(this.history),
      "EX",
      CONVERSATION_TTL_SECONDS
    );
  }
}
