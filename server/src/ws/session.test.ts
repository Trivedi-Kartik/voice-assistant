import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { ServerMessage, ToolResult } from "../protocol.js";

// Mock every I/O boundary Session touches. Left REAL and unmocked deliberately:
// i18n/confirmation.ts (classifyConfirmation — this is exactly the logic that
// had the trailing-punctuation bug), i18n/confirmationPrompts.ts,
// i18n/messages.ts, i18n/languages.ts, tools/schemas.ts (CONFIRMATION_PROMPTS,
// SERVER_TOOL_NAMES, AUTOMATION_TOOL_SCHEMAS — the actual gate logic under
// test), tools/toolNames.ts, ws/userLock.ts (pure in-memory, no I/O),
// stt.js's isTrivialTranscript (pure string logic — the real gate under test
// for the near-empty-transcript bug; only transcribeAudio itself is I/O).
vi.mock("../stt.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../stt.js")>()),
  transcribeAudio: vi.fn(),
}));
vi.mock("../llm.js", () => ({ runLlmStep: vi.fn() }));
vi.mock("../groqKey.js", () => ({
  resolveGroqKey: vi.fn().mockResolvedValue({ apiKey: "test-key", isByok: false }),
}));
vi.mock("../rateLimit.js", () => ({
  checkAndConsumeTurn: vi.fn().mockResolvedValue({ allowed: true }),
  recordUsage: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../redis.js", () => ({
  redis: { get: vi.fn().mockResolvedValue(null), set: vi.fn().mockResolvedValue("OK") },
  conversationKey: (userId: string, conversationId: string) => `conv:${userId}:${conversationId}`,
  CONVERSATION_TTL_SECONDS: 3600,
}));
vi.mock("../db.js", () => ({
  db: {
    // null by default: the session keeps the language it was created with. Tests override it.
    user: { findUnique: vi.fn().mockResolvedValue(null) },
    // Owned by default so the existing resume tests keep switching conversations; ownership tests override it.
    conversation: { findFirst: vi.fn().mockResolvedValue({ id: "owned" }) },
    toolInvocation: {
      create: vi.fn().mockResolvedValue({ id: "inv-1" }),
      update: vi.fn().mockResolvedValue({}),
    },
  },
}));
vi.mock("../memory/conversationStore.js", () => ({
  createConversation: vi.fn().mockResolvedValue(undefined),
  appendMessage: vi.fn().mockResolvedValue("msg-1"),
}));
vi.mock("../memory/memoryStore.js", () => ({
  saveMemoryFact: vi.fn().mockResolvedValue(undefined),
  findRelevantMemories: vi.fn().mockResolvedValue([]),
}));
// Phase 1 slice 2's fire-and-forget task recording — mocked the same
// best-effort way as everything else here; createTask must resolve to a
// truthy id, or every recordTaskStep/completeTask call becomes a no-op by
// design (see session.ts), which would silently hide these assertions.
vi.mock("../tasks/taskStore.js", () => ({
  createTask: vi.fn().mockResolvedValue("task-1"),
  appendTaskStep: vi.fn().mockResolvedValue(undefined),
  completeTask: vi.fn().mockResolvedValue(undefined),
}));

// vi.hoisted: the mock fn must exist before vi.mock's factory runs, and the
// factory itself runs before any import below — this is the idiomatic vitest
// way to let test bodies control what a mocked class's method resolves to.
const automationRunMock = vi.hoisted(() => vi.fn());
vi.mock("../automation/runner.js", () => {
  class AutomationRunner {
    id = "fixture-automation";
    goal: string;
    constructor(_userId: string, _deviceId: string, goal: string, _apiKey: string, _send: unknown) {
      this.goal = goal;
    }
    run = automationRunMock;
    handleObservation = vi.fn();
    handleActionResult = vi.fn();
    handleCancel = vi.fn();
  }
  return { AutomationRunner };
});

const { transcribeAudio } = await import("../stt.js");
const { runLlmStep } = await import("../llm.js");
const { checkAndConsumeTurn } = await import("../rateLimit.js");
const { Session } = await import("./session.js");
const { getMessages } = await import("../i18n/messages.js");
const { createTask, appendTaskStep, completeTask } = await import("../tasks/taskStore.js");

const messages = getMessages("en");

// Session's constructor is private (only Session.create() may construct one),
// so the usual `InstanceType<typeof Session>` doesn't type-check here — derive
// the instance type from the public factory's return type instead.
type SessionInstance = Awaited<ReturnType<typeof Session.create>>;

type ToolCallMsg = Extract<ServerMessage, { type: "tool_call" }>;
type AssistantTextMsg = Extract<ServerMessage, { type: "assistant_text" }>;
type ErrorMsg = Extract<ServerMessage, { type: "error" }>;

function fakeWs() {
  const sent: ServerMessage[] = [];
  const ws = {
    readyState: 1,
    OPEN: 1,
    send: (raw: string) => sent.push(JSON.parse(raw)),
  };
  return { ws: ws as unknown as import("ws").WebSocket, sent };
}

let userCounter = 0;
// Each test gets its own userId — ws/userLock.ts is a real, module-level,
// in-memory Set shared across the whole test file; a distinct userId per
// test makes lock state fully isolated regardless of how any one test ends.
function nextUserId(): string {
  return `user-${userCounter++}`;
}

it("attributes overlapping transcription usage to the authenticated sessions even on silence", async () => {
  const { addGroqSeconds } = await import("../turnUsage.js");
  const { recordUsage } = await import("../rateLimit.js");
  const writes = vi.mocked(recordUsage);
  writes.mockClear();
  const users = [nextUserId(), nextUserId()];
  const sessions = await Promise.all(users.map((id) => Session.create(fakeWs().ws, id, "device-1", [], "en")));
  vi.mocked(transcribeAudio).mockImplementation(async (_, audio) => {
    await Promise.resolve();
    addGroqSeconds(audio[0]);
    return "";
  });
  await Promise.all(sessions.map(async (session, index) => {
    await session.handleMessage({ type: "audio_chunk", data: Buffer.from([index + 2]).toString("base64") });
    await session.handleMessage({ type: "audio_end" });
  }));
  expect(writes).toHaveBeenCalledTimes(2);
  users.forEach((id, index) => {
    expect(writes).toHaveBeenCalledWith(id, { sttSeconds: index + 2, tokensIn: 0, tokensOut: 0, turnCount: 0 });
  });
});

async function makeSession(language = "en") {
  const { ws, sent } = fakeWs();
  const session = await Session.create(ws, nextUserId(), "device-1", [], language);
  return { session, sent };
}

function llmToolCalls(calls: { id: string; name: string; args: unknown }[]) {
  return {
    assistantMessage: { role: "assistant" as const, content: "", tool_calls: [] },
    toolCalls: calls,
  };
}

function llmText(text: string) {
  return { assistantMessage: { role: "assistant" as const, content: text }, toolCalls: [] };
}

// Drives one full turn that resolves without ever needing a client-executed
// tool round-trip (no tool call, a gate/pause, or an already-mocked
// server-handled/automation outcome).
async function driveTurn(session: SessionInstance, transcript: string): Promise<void> {
  vi.mocked(transcribeAudio).mockResolvedValueOnce(transcript);
  await session.handleMessage({ type: "audio_chunk", data: Buffer.from("audio").toString("base64") });
  await session.handleMessage({ type: "audio_end" });
}

// Drives a turn that DOES dispatch a real client tool call (close_app,
// read_clipboard, etc. go through Session's private dispatchToolCall, which
// waits for a tool_result message before the turn can finish) — starts the
// turn, waits for the resulting tool_call, answers it, then lets the turn
// complete.
async function driveTurnWithToolDispatch(
  session: SessionInstance,
  transcript: string,
  sent: ServerMessage[],
  result: ToolResult
): Promise<ToolCallMsg> {
  vi.mocked(transcribeAudio).mockResolvedValueOnce(transcript);
  await session.handleMessage({ type: "audio_chunk", data: Buffer.from("audio").toString("base64") });
  const before = sent.length;
  const turnPromise = session.handleMessage({ type: "audio_end" });
  await vi.waitFor(() => {
    if (!sent.slice(before).some((m) => m.type === "tool_call")) throw new Error("tool_call not sent yet");
  });
  const call = sent.slice(before).find((m) => m.type === "tool_call") as ToolCallMsg;
  await session.handleMessage({ type: "tool_result", callId: call.callId, result });
  await turnPromise;
  return call;
}

function assistantTexts(msgs: ServerMessage[]): string[] {
  return msgs.filter((m): m is AssistantTextMsg => m.type === "assistant_text").map((m) => m.text);
}

beforeEach(() => {
  vi.clearAllMocks();
  // mockReset (not just clearAllMocks, which leaves queued mockResolvedValueOnce
  // values intact) — a cancellation test deliberately leaves a queued LLM
  // response unconsumed to prove the loop never makes that call; without this,
  // that leftover value would silently leak into the next test's first call.
  vi.mocked(runLlmStep).mockReset();
  vi.mocked(transcribeAudio).mockReset();
  vi.mocked(checkAndConsumeTurn).mockResolvedValue({ allowed: true, remaining: 24 } as never);
  automationRunMock.mockReset();
});

describe("spoken approval window", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] }); });
  afterEach(() => { vi.useRealTimers(); });

  async function ask() {
    const c = await makeSession();
    vi.mocked(runLlmStep).mockResolvedValueOnce(
      llmToolCalls([{ id: "screen", name: "computer_use_task", args: { goal: "Open the calendar" } }])
    );
    await driveTurn(c.session, "open my calendar");
    automationRunMock.mockResolvedValueOnce({ kind: "done", summary: "Opened" });
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Next request"));
    return c;
  }

  it("allows a timely yes after silence without extending the deadline", async () => {
    const { session } = await ask();
    vi.advanceTimersByTime(50_000);
    await driveTurn(session, "");
    vi.advanceTimersByTime(9_999);
    await driveTurn(session, "yes");
    expect(automationRunMock).toHaveBeenCalledOnce();
  });

  it.each(["cutoff", "slow transcription", "clock rollback", "language", "conversation"])(
    "never starts automation on a stale yes after %s", async mode => {
      const { session, sent } = await ask();
      if (mode === "cutoff") vi.advanceTimersByTime(60_000);
      if (mode === "clock rollback") vi.setSystemTime(Date.now() - 10_000);
      if (mode === "language") {
        const { db } = await import("../db.js");
        vi.mocked(db.user.findUnique).mockResolvedValueOnce({ language: "es" } as never);
      }
      if (mode === "conversation") await session.handleMessage({ type: "resume", conversationId: "other" });
      if (mode === "slow transcription") {
        vi.mocked(transcribeAudio).mockImplementationOnce(async () => {
          vi.setSystemTime(Date.now() + 61_000);
          return "yes";
        });
        await session.handleMessage({ type: "audio_chunk", data: "YWJj" });
        await session.handleMessage({ type: "audio_end" });
      } else await driveTurn(session, mode === "language" ? "sí" : "yes");
      expect(automationRunMock).not.toHaveBeenCalled();
      expect(runLlmStep).toHaveBeenCalledOnce();
      expect(assistantTexts(sent).at(-1)).toMatch(/expired|caduc/i);
      await driveTurn(session, "what is the weather");
      expect(assistantTexts(sent).at(-1)).toBe("Next request");
    }
  );

  it("a pause with a stored version speaks the full text but keeps only the stored text in history and the database", async () => {
    const { appendMessage } = await import("../memory/conversationStore.js");
    const { session, sent } = await makeSession();
    vi.mocked(appendMessage).mockClear();
    await (session as unknown as { speakAndEndTurn(t: string, s?: string): Promise<void> })
      .speakAndEndTurn("Create notes.txt? It starts: 'SECRET-EXCERPT' Say yes.", "Create notes.txt? Say yes.");
    expect(assistantTexts(sent).at(-1)).toContain("SECRET-EXCERPT");
    const history = (session as unknown as { history: unknown[] }).history;
    expect(JSON.stringify(history)).not.toContain("SECRET-EXCERPT");
    expect(JSON.stringify(vi.mocked(appendMessage).mock.calls)).not.toContain("SECRET-EXCERPT");
    expect(JSON.stringify(vi.mocked(appendMessage).mock.calls)).toContain("Create notes.txt? Say yes.");
  });

  describe("resume only accepts a conversation the user owns (security review 2026-12-20)", () => {
    it("asks the database for THIS user's conversation, not just the id", async () => {
      const { db } = await import("../db.js");
      vi.mocked(db.conversation.findFirst).mockClear();
      const { session } = await makeSession();
      const userId = (session as unknown as { userId: string }).userId;
      await session.handleMessage({ type: "resume", conversationId: "mine" });
      expect(db.conversation.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "mine", userId } }));
      expect((session as unknown as { conversationId: string }).conversationId).toBe("mine");
    });
    it("ignores a resume for someone else's conversation: nothing is read, nothing is written under it", async () => {
      const { db } = await import("../db.js");
      const { appendMessage } = await import("../memory/conversationStore.js");
      const { redis } = await import("../redis.js");
      const { session } = await makeSession();
      const own = (session as unknown as { conversationId: string }).conversationId;
      vi.mocked(db.conversation.findFirst).mockResolvedValueOnce(null);
      vi.mocked(redis.get).mockClear();
      vi.mocked(appendMessage).mockClear();
      await session.handleMessage({ type: "resume", conversationId: "victims-conversation" });
      expect((session as unknown as { conversationId: string }).conversationId).toBe(own);
      expect(redis.get).not.toHaveBeenCalled();
      vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Hello."));
      await driveTurn(session, "hi there");
      for (const call of vi.mocked(appendMessage).mock.calls) expect(JSON.stringify(call)).not.toContain("victims-conversation");
    });
    it("a lookup failure keeps the current conversation", async () => {
      const { db } = await import("../db.js");
      const { session } = await makeSession();
      const own = (session as unknown as { conversationId: string }).conversationId;
      vi.mocked(db.conversation.findFirst).mockRejectedValueOnce(new Error("db down"));
      await session.handleMessage({ type: "resume", conversationId: "other" });
      expect((session as unknown as { conversationId: string }).conversationId).toBe(own);
    });
  });

  it("cannot install an old approval after switching conversations during inference", async () => {
    const { session, sent } = await makeSession();
    vi.mocked(runLlmStep).mockImplementationOnce(async () => {
      await session.handleMessage({ type: "resume", conversationId: "other" });
      return llmToolCalls([{ id: "old", name: "close_app", args: { app: "chrome" } }]);
    });
    await driveTurn(session, "close chrome");
    expect(assistantTexts(sent)).toEqual([]);
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Ready."));
    await driveTurn(session, "what time is it");
    expect(assistantTexts(sent)).toEqual(["Ready."]);
  });

  it("keeps separate approval deadlines on two connections and clears timers on disconnect", async () => {
    const first = await ask();
    vi.mocked(runLlmStep).mockReset();
    vi.advanceTimersByTime(40_000);
    const second = await ask();
    expect(vi.getTimerCount()).toBe(2);
    vi.advanceTimersByTime(20_000);
    await driveTurn(first.session, "yes");
    expect(assistantTexts(first.sent).at(-1)).toMatch(/expired/);
    expect(automationRunMock).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(1);
    second.session.handleDisconnect();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ends a confirmed overwrite with an uncertainty notice instead of a model follow-up", async () => {
    const { session, sent } = await makeSession();
    const resumeWithConfirmation = vi.fn(async () => ({
      kind: "failed", code: "unverified_write", reason: "Check your file.",
    }));
    Object.assign(session, { activeAgent: { waiting: "confirm", goal: "overwrite", resumeWithConfirmation } });
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Saved!"));
    await driveTurn(session, "yes");
    expect(resumeWithConfirmation).toHaveBeenCalledWith(true);
    expect(runLlmStep).not.toHaveBeenCalled();
    expect(assistantTexts(sent)).toEqual(["Check your file."]);
    expect(completeTask).toHaveBeenCalledWith("task-1", "failed");
  });

  it("keeps an ordinary clarification open without an approval timer", async () => {
    const { session, sent } = await makeSession();
    const resumeWithAnswer = vi.fn(async () => ({ kind: "done", summary: "Selected" }));
    Object.assign(session, { activeAgent: { waiting: "ask", goal: "choose a folder", resumeWithAnswer } });
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Selected."));
    vi.advanceTimersByTime(61_000);
    await driveTurn(session, "Downloads");
    expect(resumeWithAnswer).toHaveBeenCalledWith("Downloads");
    expect(assistantTexts(sent)).toContain("Selected.");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("still handles an unrelated new request after expiry", async () => {
    const { session, sent } = await ask();
    vi.advanceTimersByTime(70_000);
    await driveTurn(session, "what is the weather");
    expect(assistantTexts(sent).at(-1)).toBe("Next request");
    expect(automationRunMock).not.toHaveBeenCalled();
  });

  it("expires the actual PC shortcut prompt and ends its panel", async () => {
    const { session, sent } = await makeSession();
    await session.handleMessage({ type: "client_hello", features: ["pc_agent"] });
    const turn = driveTurn(session, "close this tab");
    await vi.waitFor(() => expect(sent.some(m => m.type === "agent_request")).toBe(true));
    const req = sent.find(m => m.type === "agent_request")!;
    await session.handleMessage({ type: "agent_response", taskId: req.taskId, requestId: req.requestId, result: { platform: "linux" } });
    await turn;
    expect(sent.some(m => m.type === "agent_status" && m.state === "waiting")).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(sent.at(-1)).toMatchObject({ type: "agent_status", state: "ended", ok: false });
    await driveTurn(session, "yes");
    expect(sent.some(m => m.type === "agent_request" && m.kind === "act")).toBe(false);
    expect(runLlmStep).not.toHaveBeenCalled();
  });
});

describe("state machine 1: generic confirmation gate", () => {
  it("gates a confirmation-required tool call and speaks the deterministic question, without a second LLM call", async () => {
    const { session, sent } = await makeSession();
    vi.mocked(runLlmStep).mockResolvedValueOnce(
      llmToolCalls([{ id: "orig-1", name: "close_app", args: { app: "chrome" } }])
    );

    await driveTurn(session, "close chrome");

    expect(assistantTexts(sent)).toEqual(["Close chrome? Say yes to confirm."]);
    expect(vi.mocked(runLlmStep)).toHaveBeenCalledTimes(1);
    expect(sent.some((m) => m.type === "tool_call")).toBe(false);
  });

  it('resolves "Yes." (trailing punctuation) as yes, and mints a brand-new callId, never the gate turn\'s original', async () => {
    const { session, sent } = await makeSession();
    vi.mocked(runLlmStep).mockResolvedValueOnce(
      llmToolCalls([{ id: "orig-1", name: "close_app", args: { app: "chrome" } }])
    );
    await driveTurn(session, "close chrome");

    // continuation after the tool result resolves — model just acknowledges
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Done."));
    const call = await driveTurnWithToolDispatch(session, "Yes.", sent, { ok: true, message: "closed" });

    expect(call.name).toBe("close_app");
    expect(call.callId).not.toBe("orig-1");
    expect(assistantTexts(sent)).toContain("Done.");
  });

  it('resolves "no" as declined — the tool never dispatches, the utterance flows as a fresh request', async () => {
    const { session, sent } = await makeSession();
    vi.mocked(runLlmStep).mockResolvedValueOnce(
      llmToolCalls([{ id: "orig-1", name: "close_app", args: { app: "chrome" } }])
    );
    await driveTurn(session, "close chrome");

    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Okay, leaving it open."));
    await driveTurn(session, "no");

    expect(sent.some((m) => m.type === "tool_call")).toBe(false);
    expect(assistantTexts(sent)).toContain("Okay, leaving it open.");
  });

  it('treats an unclear reply ("maybe") the same as declined', async () => {
    const { session, sent } = await makeSession();
    vi.mocked(runLlmStep).mockResolvedValueOnce(
      llmToolCalls([{ id: "orig-1", name: "close_app", args: { app: "chrome" } }])
    );
    await driveTurn(session, "close chrome");

    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("No worries."));
    await driveTurn(session, "maybe");

    expect(sent.some((m) => m.type === "tool_call")).toBe(false);
  });

  it("only the first of two gated calls in one batch becomes resolvable; the second is dropped", async () => {
    const { session, sent } = await makeSession();
    vi.mocked(runLlmStep).mockResolvedValueOnce(
      llmToolCalls([
        { id: "orig-1", name: "close_app", args: { app: "chrome" } },
        { id: "orig-2", name: "read_clipboard", args: {} },
      ])
    );
    await driveTurn(session, "close chrome and check my clipboard");

    // Only close_app's question is ever spoken.
    expect(assistantTexts(sent)).toEqual(["Close chrome? Say yes to confirm."]);

    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Done."));
    const call = await driveTurnWithToolDispatch(session, "yes", sent, { ok: true, message: "closed" });

    // Resolving "yes" only ever dispatches close_app — read_clipboard is gone.
    expect(call.name).toBe("close_app");
    expect(sent.some((m) => m.type === "tool_call" && m.name === "read_clipboard")).toBe(false);
  });
});

describe("state machine 2: automation-start gate", () => {
  it("gates computer_use_task with its fixed confirmation text, same as any other gated tool", async () => {
    const { session, sent } = await makeSession();
    vi.mocked(runLlmStep).mockResolvedValueOnce(
      llmToolCalls([{ id: "orig-1", name: "computer_use_task", args: { goal: "buy the thing" } }])
    );

    await driveTurn(session, "buy the thing on amazon");

    expect(assistantTexts(sent)).toEqual([
      "For this task, I'll send screenshots to cloud AI and may click and type on your screen. I could click or type in the wrong place. Use the Stop button at any time. Go ahead?",
    ]);
    expect(automationRunMock).not.toHaveBeenCalled();
  });

  it('on "yes" with a "done" outcome: constructs the runner, calls run("start"), and the main loop continues (LLM called again)', async () => {
    const { session, sent } = await makeSession();
    vi.mocked(runLlmStep).mockResolvedValueOnce(
      llmToolCalls([{ id: "orig-1", name: "computer_use_task", args: { goal: "buy the thing" } }])
    );
    await driveTurn(session, "buy the thing on amazon");

    automationRunMock.mockResolvedValueOnce({ kind: "done", summary: "Added it to the cart." });
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("All done, it's in your cart."));

    await driveTurn(session, "yes");

    expect(automationRunMock).toHaveBeenCalledWith("start");
    expect(vi.mocked(runLlmStep)).toHaveBeenCalledTimes(2); // gate decision + continuation
    expect(assistantTexts(sent)).toContain("All done, it's in your cart.");
  });

  it('on "yes" with a "needs_confirmation" outcome: speaks the specific risk prompt and ends the turn WITHOUT another LLM call', async () => {
    const { session, sent } = await makeSession();
    vi.mocked(runLlmStep).mockResolvedValueOnce(
      llmToolCalls([{ id: "orig-1", name: "computer_use_task", args: { goal: "buy the thing" } }])
    );
    await driveTurn(session, "buy the thing on amazon");

    automationRunMock.mockResolvedValueOnce({
      kind: "needs_confirmation",
      description: "Clicking the Place Order button",
    });
    const llmCallsBefore = vi.mocked(runLlmStep).mock.calls.length;

    await driveTurn(session, "yes");

    expect(assistantTexts(sent)).toContain(
      "Clicking the Place Order button — go ahead? Say yes to confirm."
    );
    expect(vi.mocked(runLlmStep).mock.calls.length).toBe(llmCallsBefore); // no continuation call this turn
  });

  it("never constructs the runner for an invalid/too-short goal", async () => {
    const { session } = await makeSession();
    vi.mocked(runLlmStep).mockResolvedValueOnce(
      llmToolCalls([{ id: "orig-1", name: "computer_use_task", args: { goal: "ab" } }])
    );
    await driveTurn(session, "do a thing");

    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Okay."));
    await driveTurn(session, "yes");

    expect(automationRunMock).not.toHaveBeenCalled();
  });
});

describe("state machine 3: automation-risk-step gate", () => {
  async function reachPendingRiskStep(session: SessionInstance, sent: ServerMessage[]) {
    vi.mocked(runLlmStep).mockResolvedValueOnce(
      llmToolCalls([{ id: "orig-1", name: "computer_use_task", args: { goal: "buy the thing" } }])
    );
    await driveTurn(session, "buy the thing on amazon");
    automationRunMock.mockResolvedValueOnce({ kind: "needs_confirmation", description: "Clicking Buy" });
    await driveTurn(session, "yes");
    expect(assistantTexts(sent)).toContain("Clicking Buy — go ahead? Say yes to confirm.");
  }

  it('resolves "yes" by calling run("resume-confirmed") and mints a fresh callId-bearing tool_calls/tool pair', async () => {
    const { session, sent } = await makeSession();
    await reachPendingRiskStep(session, sent);

    automationRunMock.mockResolvedValueOnce({ kind: "done", summary: "Order placed." });
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("All set, your order is placed."));

    await driveTurn(session, "yes");

    expect(automationRunMock).toHaveBeenLastCalledWith("resume-confirmed");
    expect(assistantTexts(sent)).toContain("All set, your order is placed.");
  });

  it("expires a paused risky step without waiting for another turn", async () => {
    vi.useFakeTimers();
    try {
      const { session, sent } = await makeSession();
      await reachPendingRiskStep(session, sent);
      vi.advanceTimersByTime(60_000);
      expect(sent.at(-1)).toMatchObject({ type: "automation_stop" });
      await driveTurn(session, "yes");
      expect(automationRunMock).toHaveBeenCalledOnce();
    } finally { vi.useRealTimers(); }
  });

  it("the automation panel Stop prevents a follow-up model call", async () => {
    const { session, sent } = await makeSession();
    await reachPendingRiskStep(session, sent);
    const count = vi.mocked(runLlmStep).mock.calls.length;
    automationRunMock.mockImplementationOnce(async () => {
      await session.handleMessage({ type: "automation_cancel", taskId: "fixture-automation" });
      return { kind: "done", summary: "Stopped." };
    });
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Unwanted follow-up"));
    await driveTurn(session, "yes");
    expect(runLlmStep).toHaveBeenCalledTimes(count);
  });

  it.each(["buffered", "transcribing"])("Stop drops %s audio", async phase => {
    const { session, sent } = await makeSession();
    vi.mocked(transcribeAudio).mockImplementationOnce(async () => {
      if (phase === "transcribing") await session.handleMessage({ type: "task_cancel" });
      return "open chrome";
    });
    await session.handleMessage({ type: "audio_chunk", data: "YWJj" });
    if (phase === "buffered") await session.handleMessage({ type: "task_cancel" });
    await session.handleMessage({ type: "audio_end" });
    expect(sent.some(m => m.type === "transcript")).toBe(false);
    expect(runLlmStep).not.toHaveBeenCalled();
  });

  it('resolves "no" by calling run("resume-cancelled")', async () => {
    const { session, sent } = await makeSession();
    await reachPendingRiskStep(session, sent);

    automationRunMock.mockResolvedValueOnce({ kind: "done", summary: "Stopped — that step wasn't confirmed." });
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Okay, I stopped there."));

    await driveTurn(session, "no");

    expect(automationRunMock).toHaveBeenLastCalledWith("resume-cancelled");
  });

  it("chains into a second pause if the resumed step also needs confirmation", async () => {
    const { session, sent } = await makeSession();
    await reachPendingRiskStep(session, sent);

    automationRunMock.mockResolvedValueOnce({ kind: "needs_confirmation", description: "Confirming payment" });
    const llmCallsBefore = vi.mocked(runLlmStep).mock.calls.length;

    await driveTurn(session, "yes");

    expect(assistantTexts(sent)).toContain("Confirming payment — go ahead? Say yes to confirm.");
    expect(vi.mocked(runLlmStep).mock.calls.length).toBe(llmCallsBefore);

    // and it's still resolvable again after the second pause
    automationRunMock.mockResolvedValueOnce({ kind: "done", summary: "Paid." });
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Payment done."));
    await driveTurn(session, "yes");

    expect(automationRunMock).toHaveBeenLastCalledWith("resume-confirmed");
    expect(assistantTexts(sent)).toContain("Payment done.");
  });
});

describe("cross-cutting turn guards", () => {
  it("does nothing on an empty audio buffer", async () => {
    const { session, sent } = await makeSession();
    await session.handleMessage({ type: "audio_end" }); // no audio_chunk sent first

    expect(sent).toHaveLength(0);
    expect(vi.mocked(transcribeAudio)).not.toHaveBeenCalled();
  });

  it("stops before STT when the daily rate limit is exceeded", async () => {
    const { session, sent } = await makeSession();
    vi.mocked(checkAndConsumeTurn).mockResolvedValueOnce({ allowed: false, remaining: 0 } as never);

    await session.handleMessage({ type: "audio_chunk", data: Buffer.from("audio").toString("base64") });
    await session.handleMessage({ type: "audio_end" });

    expect(sent).toEqual([{ type: "error", code: "rate_limited", message: messages.dailyLimitReached }]);
    expect(vi.mocked(transcribeAudio)).not.toHaveBeenCalled();
  });

  it("reports stt_failed when transcription throws", async () => {
    const { session, sent } = await makeSession();
    vi.mocked(transcribeAudio).mockRejectedValueOnce(new Error("could not process file"));

    await session.handleMessage({ type: "audio_chunk", data: Buffer.from("audio").toString("base64") });
    await session.handleMessage({ type: "audio_end" });

    const err = sent[0] as ErrorMsg;
    expect(err).toMatchObject({ type: "error", code: "stt_failed", message: messages.sttUnclearError });
  });

  it("reports stt_failed (empty) when transcription returns nothing", async () => {
    const { session, sent } = await makeSession();
    vi.mocked(transcribeAudio).mockResolvedValueOnce("");

    await session.handleMessage({ type: "audio_chunk", data: Buffer.from("audio").toString("base64") });
    await session.handleMessage({ type: "audio_end" });

    expect(sent).toEqual([{ type: "error", code: "stt_failed", message: messages.sttEmptyError }]);
  });

  // Real bug, found via live testing: Whisper hallucinating "." or a stray
  // letter on near-silent audio (see stt.ts's isTrivialTranscript) was
  // sailing through the old `if (!transcript)` check and starting a real
  // turn. These pin the fix without re-testing isTrivialTranscript's own
  // threshold logic (that's stt.ts's job) — just that Session actually uses it.
  it.each([".", "I", "  . ", "!?"])(
    "reports stt_failed (empty) for a non-empty but trivial transcript (%j)",
    async (trivialTranscript) => {
      const { session, sent } = await makeSession();
      vi.mocked(transcribeAudio).mockResolvedValueOnce(trivialTranscript);

      await session.handleMessage({ type: "audio_chunk", data: Buffer.from("audio").toString("base64") });
      await session.handleMessage({ type: "audio_end" });

      expect(sent).toEqual([{ type: "error", code: "stt_failed", message: messages.sttEmptyError }]);
    }
  );

  it("still starts a real turn for a short-but-real transcript like 'Hi' or 'Ok'", async () => {
    const { session, sent } = await makeSession();
    vi.mocked(transcribeAudio).mockResolvedValueOnce("Hi");
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Hello!"));

    await session.handleMessage({ type: "audio_chunk", data: Buffer.from("audio").toString("base64") });
    await session.handleMessage({ type: "audio_end" });

    expect(sent[0]).toEqual({ type: "transcript", text: "Hi" });
  });
});

// Phase 1 slice 2 (docs/IMPLEMENTATION_ROADMAP.md): "just start recording
// what already happens" — these assert the new Task/TaskStep recording is
// wired to the right outcome, WITHOUT re-testing the state machines above
// (already covered) and without ever letting a recording failure affect
// anything user-visible.
describe("Phase 1 slice 2: task recording (no behavior change)", () => {
  it("creates a task once a transcript exists, and marks it completed on a plain reply", async () => {
    const { session } = await makeSession();
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Hello!"));

    await driveTurn(session, "hi karvix");

    expect(createTask).toHaveBeenCalledTimes(1);
    expect(completeTask).toHaveBeenCalledWith("task-1", "completed");
  });

  it("marks the task paused when a turn ends on a confirmation gate", async () => {
    const { session } = await makeSession();
    vi.mocked(runLlmStep).mockResolvedValueOnce(
      llmToolCalls([{ id: "orig-1", name: "close_app", args: { app: "chrome" } }])
    );

    await driveTurn(session, "close chrome");

    expect(appendTaskStep).toHaveBeenCalledWith("task-1", 0, expect.objectContaining({ kind: "confirmation_gate", toolName: "close_app" }));
    expect(completeTask).toHaveBeenCalledWith("task-1", "paused");
  });

  it("marks the task failed when the turn throws", async () => {
    const { session } = await makeSession();
    vi.mocked(runLlmStep).mockRejectedValueOnce(new Error("groq is down"));

    await driveTurn(session, "do something");

    expect(completeTask).toHaveBeenCalledWith("task-1", "failed");
  });

  it("does not mark a turn completed when one of its step records was lost", async () => {
    const { session } = await makeSession();
    vi.mocked(appendTaskStep).mockRejectedValueOnce(new Error("db unavailable"));
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Hello!"));

    await driveTurn(session, "hi karvix");

    await vi.waitFor(() => expect(completeTask).toHaveBeenCalled());
    expect(completeTask).toHaveBeenCalledWith("task-1", "failed");
    expect(completeTask).not.toHaveBeenCalledWith("task-1", "completed");
  });

  it("does not mark an approved note completed when its step record was lost", async () => {
    const { session } = await makeSession();
    Object.assign(session, { activeAgent: { waiting: "confirm", goal: "append to notes", standaloneAppend: true, cancel: vi.fn(),
      correctedAppend: () => undefined, resumeWithConfirmation: vi.fn(async () => ({ kind: "done", summary: "Added." })) } });
    vi.mocked(appendTaskStep).mockRejectedValueOnce(new Error("db unavailable"));

    await driveTurn(session, "yes");

    await vi.waitFor(() => expect(completeTask).toHaveBeenCalled());
    expect(vi.mocked(completeTask).mock.calls).toEqual([["task-1", "failed"]]);
    expect(runLlmStep).not.toHaveBeenCalled(); // the note's own ending, not the model's
  });

  it("closes the task only after every step write has settled", async () => {
    const { session } = await makeSession();
    let release!: () => void;
    vi.mocked(appendTaskStep).mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Hello!"));

    await driveTurn(session, "hi karvix");
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(completeTask).not.toHaveBeenCalled();
    release();
    await vi.waitFor(() => expect(completeTask).toHaveBeenCalledWith("task-1", "completed"));
  });

  it("never lets a task-recording failure affect the turn", async () => {
    const { session, sent } = await makeSession();
    vi.mocked(createTask).mockRejectedValueOnce(new Error("db unavailable"));
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Still works."));

    await driveTurn(session, "hi karvix");

    expect(assistantTexts(sent)).toEqual(["Still works."]);
  });
});

// Phase 1 slice 4 (docs/IMPLEMENTATION_ROADMAP.md): cooperative cancellation
// and abandoned-task cleanup on disconnect. Fixes a real gap found while
// designing this slice — agent/src/renderer/App.tsx's endSession() never told
// the server anything, so pressing "stop" mid-turn didn't actually stop the
// server from finishing the whole tool loop anyway.
describe("Phase 1 slice 4: cancellation and disconnect cleanup", () => {
  it("stops the turn when task_cancel arrives while a tool call is in flight, and marks the task cancelled", async () => {
    const { session, sent } = await makeSession();
    vi.mocked(runLlmStep)
      .mockResolvedValueOnce(llmToolCalls([{ id: "c1", name: "web_search", args: { query: "pizza" } }]))
      .mockResolvedValueOnce(llmText("this should never be reached"));
    vi.mocked(transcribeAudio).mockResolvedValueOnce("search for pizza");

    await session.handleMessage({ type: "audio_chunk", data: Buffer.from("audio").toString("base64") });
    const turnPromise = session.handleMessage({ type: "audio_end" });
    await vi.waitFor(() => {
      if (!sent.some((m) => m.type === "tool_call")) throw new Error("tool_call not sent yet");
    });
    const call = sent.find((m) => m.type === "tool_call") as ToolCallMsg;

    // Simulates the user pressing stop while the tool call was still
    // in-flight — cancel arrives BEFORE the tool_result does.
    await session.handleMessage({ type: "task_cancel" });
    await turnPromise; // release the user lock even if the desktop never replies
    await session.handleMessage({ type: "tool_result", callId: call.callId, result: { ok: true, message: "done" } });


    expect(vi.mocked(runLlmStep)).toHaveBeenCalledTimes(1); // never took a second step
    expect(assistantTexts(sent)).toEqual([]); // never speaks after a cancel
    expect(completeTask).toHaveBeenCalledWith("task-1", "cancelled");
  });

  it("marks an in-flight task failed if the connection drops before it completes", async () => {
    const { session, sent } = await makeSession();
    vi.mocked(runLlmStep).mockResolvedValueOnce(
      llmToolCalls([{ id: "c1", name: "web_search", args: { query: "pizza" } }])
    );
    vi.mocked(transcribeAudio).mockResolvedValueOnce("search for pizza");

    await session.handleMessage({ type: "audio_chunk", data: Buffer.from("audio").toString("base64") });
    const turnPromise = session.handleMessage({ type: "audio_end" });
    await vi.waitFor(() => {
      if (!sent.some((m) => m.type === "tool_call")) throw new Error("tool_call not sent yet");
    });

    // The socket closes while dispatchToolCall is still waiting on a
    // tool_result that will now never arrive.
    session.handleDisconnect();

    expect(completeTask).toHaveBeenCalledWith("task-1", "failed");

    // Clean up the now-permanently-pending turn so this test doesn't leak a
    // dangling timer/lock into later tests: handleDisconnect() already
    // resolved the pending call with a device-disconnected result.
    await turnPromise;
  });
});

describe("language preference is read per turn", () => {
  it("uses the language saved in the database on the next turn, without reconnecting", async () => {
    const { db } = await import("../db.js");
    const { session } = await makeSession(); // connected as "en"
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({ language: "hi" } as never);

    await driveTurn(session, "नमस्ते");

    // transcribeAudio(apiKey, audio, language): the third argument is the language for this turn.
    expect(vi.mocked(transcribeAudio).mock.calls.at(-1)?.[2]).toBe("hi");
  });

  it("keeps the last known language when the preference cannot be read, and still completes the turn", async () => {
    const { db } = await import("../db.js");
    const { session, sent } = await makeSession(); // connected as "en"
    vi.mocked(db.user.findUnique).mockRejectedValueOnce(new Error("db down"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await driveTurn(session, "hello there");

    expect(vi.mocked(transcribeAudio).mock.calls.at(-1)?.[2]).toBe("en");
    expect(assistantTexts(sent).length + sent.filter((m) => m.type === "error").length).toBeGreaterThan(0);
    errorSpy.mockRestore();
  });
});

// V4a (docs/plans/2026-12-20-daily-workflow-preview-correct.md): a reply that is not an exact yes ends the
// pending PC task. The main model alone acts on a correction, so one correction cannot cause two writes.
describe("V4a: declining a pending PC approval", () => {
  const pending = () => {
    const resumeWithConfirmation = vi.fn(async () => ({ kind: "done", summary: "should not run" }));
    const cancel = vi.fn();
    return { resumeWithConfirmation, cancel, agent: { waiting: "confirm", goal: "append the key points to my notes", resumeWithConfirmation, cancel, correctedAppend: () => undefined } };
  };
  const corrections: [string, string][] = [
    ["en", "actually use my launch notes"],
    ["en", "no, use my launch notes"],
    ["en", "yes, but use my launch notes"],
    ["en", "hmm let me think about that"],
    ["es", "no, usa mis notas de lanzamiento"],
    ["fr", "non, utilise mes notes de lancement"],
    ["de", "nein, nimm meine Startnotizen"],
  ];
  const plainDeclines: [string, string][] = [
    ["en", "no"], ["en", "stop"], ["en", "cancel that"], ["en", "never mind"],
    ["hi", "नहीं"], ["es", "no"], ["es", "detente"], ["fr", "annule"], ["de", "nein"],
    ["it", "annulla"], ["pt", "cancela"], ["th", "ยกเลิก"],
  ];

  it.each(corrections)("(%s) correction %j cancels the task, never resumes the planner, and the main model answers once", async (language, said) => {
    const { session, sent } = await makeSession(language);
    const p = pending();
    Object.assign(session, { activeAgent: p.agent });
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Okay."));

    await driveTurn(session, said);

    expect(p.resumeWithConfirmation).not.toHaveBeenCalled();
    expect(p.cancel).toHaveBeenCalledTimes(1);
    expect((session as unknown as { activeAgent?: unknown }).activeAgent).toBeUndefined();
    expect(runLlmStep).toHaveBeenCalledTimes(1);
    expect(assistantTexts(sent)).toEqual(["Okay."]);
    expect(sent.some(m => m.type === "agent_status" && m.state === "ended" && m.ok === false)).toBe(true);
  });

  it.each(plainDeclines)("(%s) a bare %j ends the task with a fixed line and the model is never asked", async (language, said) => {
    const { session, sent } = await makeSession(language);
    const p = pending();
    Object.assign(session, { activeAgent: p.agent });
    vi.mocked(runLlmStep).mockResolvedValue(llmToolCalls([{ id: "again", name: "pc_task", args: { goal: "restart it" } }]));

    await driveTurn(session, said);

    expect(p.resumeWithConfirmation).not.toHaveBeenCalled();
    expect(p.cancel).toHaveBeenCalledTimes(1);
    expect(runLlmStep).not.toHaveBeenCalled();
    expect(assistantTexts(sent)).toEqual([getMessages(language).approvalDeclined]);
    expect(completeTask).toHaveBeenCalledWith("task-1", "cancelled");
    expect(sent.some(m => m.type === "agent_status" && m.state === "ended" && m.ok === false)).toBe(true);
  });

  it("gives the main model the correction and a fixed 'not approved, nothing was done' result, once", async () => {
    const { session } = await makeSession();
    const p = pending();
    Object.assign(session, { activeAgent: p.agent });
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Using launch notes."));

    await driveTurn(session, "actually use my launch notes");

    expect(runLlmStep).toHaveBeenCalledTimes(1);
    const seen = JSON.stringify(vi.mocked(runLlmStep).mock.calls[0]);
    expect(seen).toContain("actually use my launch notes");
    expect(seen).toMatch(/not approved/i);
    expect(seen).toMatch(/nothing was done/i);
  });

  it("an exact yes still approves the previewed action (regression)", async () => {
    const { session } = await makeSession();
    const p = pending();
    Object.assign(session, { activeAgent: p.agent });
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Done."));

    await driveTurn(session, "yes");

    expect(p.resumeWithConfirmation).toHaveBeenCalledWith(true);
    expect(p.cancel).not.toHaveBeenCalled();
  });

  it("a late yes after a correction does not approve anything (regression)", async () => {
    const { session } = await makeSession();
    const p = pending();
    Object.assign(session, { activeAgent: p.agent });
    vi.mocked(runLlmStep).mockResolvedValue(llmText("Okay."));

    await driveTurn(session, "actually use my launch notes");
    await driveTurn(session, "yes");

    expect(p.resumeWithConfirmation).not.toHaveBeenCalled();
  });

  it("a question the planner asked is still answered by the next words (unchanged)", async () => {
    const { session } = await makeSession();
    const resumeWithAnswer = vi.fn(async () => ({ kind: "done", summary: "ok" }));
    const cancel = vi.fn();
    Object.assign(session, { activeAgent: { waiting: "ask", goal: "pick a folder", resumeWithAnswer, cancel } });
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Selected."));

    await driveTurn(session, "Downloads");

    expect(resumeWithAnswer).toHaveBeenCalledWith("Downloads");
    expect(cancel).not.toHaveBeenCalled();
  });
});
