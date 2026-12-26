import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ServerMessage, ToolResult } from "./protocol.js";
import type { TaskStepKind } from "./tasks/taskStore.js";
import type { ToolLoopDeps } from "./toolLoop.js";
import type { ChatMessage } from "./llm.js";

// Only the two real I/O boundaries this module touches — everything else
// (tools/schemas.ts's CONFIRMATION_PROMPTS/SERVER_TOOL_NAMES,
// i18n/confirmationPrompts.ts, i18n/messages.ts) is left real and
// unmocked, same philosophy as ws/session.test.ts.
vi.mock("./llm.js", () => ({ runLlmStep: vi.fn() }));
vi.mock("./memory/conversationStore.js", () => ({ appendMessage: vi.fn().mockResolvedValue("msg-1") }));

const { runLlmStep } = await import("./llm.js");
const { runToolLoop } = await import("./toolLoop.js");
const { getMessages } = await import("./i18n/messages.js");

function llmToolCalls(calls: { id: string; name: string; args: unknown }[]) {
  return { assistantMessage: { role: "assistant" as const, content: "", tool_calls: [] }, toolCalls: calls };
}
function llmText(text: string) {
  return { assistantMessage: { role: "assistant" as const, content: text }, toolCalls: [] };
}

// This is the whole point of the extraction (docs/TARGET_ARCHITECTURE.md §3):
// no Session, no WebSocket, no mocked-module machinery beyond the two real
// I/O calls above — just plain vi.fn()s satisfying the deps interface.
function makeDeps(overrides: Partial<ToolLoopDeps> = {}): ToolLoopDeps & {
  sent: ServerMessage[];
  recordedSteps: { kind: TaskStepKind; toolName?: string; result?: ToolResult }[];
} {
  const sent: ServerMessage[] = [];
  const recordedSteps: { kind: TaskStepKind; toolName?: string; result?: ToolResult }[] = [];
  return {
    apiKey: "test-key",
    language: "en",
    capabilities: [],
    conversationId: "conv-1",
    history: [{ role: "system", content: "system prompt" }],
    userMessageId: "msg-user-1",
    dispatchToolCall: vi.fn().mockResolvedValue({ ok: true, message: "dispatched" }),
    handleServerTool: vi.fn().mockResolvedValue({ ok: true, message: "handled" }),
    speakAndEndTurn: vi.fn().mockResolvedValue(undefined),
    isCancelled: () => false,
    recordTaskStep: (kind, toolName, result) => recordedSteps.push({ kind, toolName, result }),
    send: (msg) => sent.push(msg),
    sent,
    recordedSteps,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(runLlmStep).mockReset(); // Discard queued replies after an intentional early exit.
});

it("a tool call written as text on every try is not a finished turn: nothing ran", async () => {
  vi.mocked(runLlmStep).mockResolvedValue(llmText("<function=web_search>"));
  const deps = makeDeps({ history: [{ role: "system", content: "s" }, { role: "user", content: "find me a kettle" }] });
  expect(await runToolLoop(deps)).toEqual({ outcome: "failed" });
  expect(deps.sent).toHaveLength(1); // the user is still told
});

describe("V4 hosted note approval without a tool", () => {
  const phantom = "Add that text to the end of notes.txt? Say yes to confirm.";
  const standalone = "In Notes.txt on my desktop, add eggs.";
  const combined = "Add a line saying read the report to notes.txt on my desktop and remind me in 21 minutes to review the agenda.";
  function noteDeps(content: string) {
    return makeDeps({ capabilities: ["pc_agent", "write_preview", "set_reminder"], history: [{ role: "system", content: "system prompt" }, { role: "user", content }] });
  }

  it("retries the combined note through the real preview path and leaves the reminder pending", async () => {
    const deps = noteDeps(combined);
    const preview = "Add 16 bytes to notes.txt? Say yes to confirm.";
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText(phantom))
      .mockResolvedValueOnce(llmToolCalls([{ id: "note", name: "pc_task", args: { goal: "Append read the report to notes.txt" } }]));
    vi.mocked(deps.handleServerTool).mockResolvedValue({ ok: true, message: "Paused", data: { speakAndPause: preview } });
    expect(await runToolLoop(deps)).toEqual({ outcome: "paused" });
    expect(vi.mocked(runLlmStep).mock.calls[1][2].map((tool) => tool.function.name)).toEqual(["pc_task"]);
    expect(deps.speakAndEndTurn).toHaveBeenCalledExactlyOnceWith(preview);
    expect(deps.dispatchToolCall).not.toHaveBeenCalled();
    expect(JSON.stringify(deps.history)).not.toContain(phantom);
  });

  it("reports a verified duplicate without forwarding an approval or asking the model again", async () => {
    const deps = noteDeps(standalone);
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText(phantom))
      .mockResolvedValueOnce(llmToolCalls([{ id: "note", name: "pc_task", args: { goal: "Append eggs to notes.txt" } }]));
    vi.mocked(deps.handleServerTool).mockResolvedValue({ ok: true, message: "Verified", data: { alreadyWrites: ["~/Desktop/notes.txt"] } });
    expect(await runToolLoop(deps)).toEqual({ outcome: "completed" });
    expect(deps.speakAndEndTurn).toHaveBeenCalledExactlyOnceWith("That exact text was already added to the note.");
    expect(runLlmStep).toHaveBeenCalledTimes(2);
    expect(deps.dispatchToolCall).not.toHaveBeenCalled();
  });

  it.each([llmText(phantom), llmToolCalls([{ id: "other", name: "set_reminder", args: { text: "premature" } }])])(
    "fails closed with a bounded retry when no usable PC task returns", async (second) => {
      const deps = noteDeps(combined);
      vi.mocked(runLlmStep).mockResolvedValueOnce(llmText(phantom)).mockResolvedValueOnce(second);
      expect(await runToolLoop(deps)).toEqual({ outcome: "failed" });
      expect(deps.speakAndEndTurn).toHaveBeenCalledExactlyOnceWith("I couldn't prepare the note preview.");
      expect(deps.handleServerTool).not.toHaveBeenCalled();
      expect(deps.dispatchToolCall).not.toHaveBeenCalled();
      expect(deps.sent).toEqual([]);
    });
});

describe("direct commands", () => {
  it("dispatches once, records the result and never retries a device failure", async () => {
    const deps = makeDeps({ capabilities: ["open_app"], history: [{ role: "user", content: "Open Chrome." }] });
    const result = { ok: false, message: "Chrome is unavailable." };
    vi.mocked(deps.dispatchToolCall).mockResolvedValue(result);
    expect(await runToolLoop(deps)).toEqual({ outcome: "failed" });
    expect(deps.dispatchToolCall).toHaveBeenCalledExactlyOnceWith(expect.any(String), "open_app", { app: "chrome" });
    expect(deps.recordedSteps).toContainEqual({ kind: "tool_call", toolName: "open_app", result });
    expect(deps.speakAndEndTurn).toHaveBeenCalledWith("I couldn't confirm the app opened. Please check before trying again.");
    expect(runLlmStep).not.toHaveBeenCalled();
  });

  it.each(["missing capability", "different language", "resolved confirmation"])("leaves %s to the normal loop", async (scenario) => {
    const deps = makeDeps({
      capabilities: scenario === "missing capability" ? [] : ["control_media"],
      language: scenario === "different language" ? "hi" : "en",
      history: [{ role: "user", content: "Volume up" }],
    });
    if (scenario === "resolved confirmation") deps.history.push({ role: "tool", content: "declined", tool_call_id: "old" });
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("ok"));
    await runToolLoop(deps);
    expect(deps.dispatchToolCall).not.toHaveBeenCalled();
    expect(runLlmStep).toHaveBeenCalledOnce();
  });

  it("suppresses a late reply after Stop", async () => {
    let stopped = false;
    const deps = makeDeps({
      capabilities: ["control_media"], history: [{ role: "user", content: "Volume up" }],
      isCancelled: () => stopped,
      dispatchToolCall: async () => { stopped = true; return { ok: true, message: "Done." }; },
    });
    expect(await runToolLoop(deps)).toEqual({ outcome: "cancelled" });
    expect(deps.speakAndEndTurn).not.toHaveBeenCalled();
    expect(runLlmStep).not.toHaveBeenCalled();
  });
});

// docs/plans/2026-12-12-restore-computer-use-default.md: the old screen tool must stay available to every client;
// pc_task is an addition for clients that opted into the beta (pc_agent), never a replacement.
describe("tool offer for computer control", () => {
  function offeredNames(capabilities: string[]): string[] {
    const names: string[] = [];
    vi.mocked(runLlmStep).mockImplementationOnce(async (_k, _m, tools) => {
      names.push(...tools.map((t) => t.function.name));
      return llmText("ok");
    });
    return names;
  }

  it("offers computer_use_task and not pc_task to a client without the beta", async () => {
    const names = offeredNames([]);
    await runToolLoop(makeDeps({ capabilities: [] }));
    expect(names).toContain("computer_use_task");
    expect(names).not.toContain("pc_task");
  });

  it("offers both computer_use_task and pc_task to a beta client (pc_agent), not instead of each other", async () => {
    const names = offeredNames(["pc_agent"]);
    await runToolLoop(makeDeps({ capabilities: ["pc_agent"] }));
    expect(names).toContain("computer_use_task");
    expect(names).toContain("pc_task");
  });
});

describe("screen permission on the old computer-use path", () => {
  beforeEach(() => vi.mocked(runLlmStep).mockReset());
  it("asks for task confirmation before dispatching computer_use_task with screen_ok", async () => {
    const args = { goal: "open calculator" };
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmToolCalls([{ id: "c1", name: "computer_use_task", args }]));
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Done."));
    const deps = makeDeps({ capabilities: ["assistant_audio", "screen_ok"] });
    expect(await runToolLoop(deps)).toEqual({
      outcome: "paused",
      pendingConfirmation: { name: "computer_use_task", args },
    });
    expect(deps.speakAndEndTurn).toHaveBeenCalledWith(expect.stringContaining("Go ahead?"), { name: "computer_use_task", args });
    expect(deps.handleServerTool).not.toHaveBeenCalled();
    expect(deps.dispatchToolCall).not.toHaveBeenCalled();
  });

  it("still asks first for older clients (no screen_ok)", async () => {
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmToolCalls([{ id: "c2", name: "computer_use_task", args: { goal: "open calculator" } }]));
    const deps = makeDeps({ capabilities: [] });
    const result = await runToolLoop(deps);
    expect(deps.handleServerTool).not.toHaveBeenCalledWith("computer_use_task", expect.anything(), expect.anything());
    expect(result.outcome).toBe("paused");
  });
});

// Found 2026-12-12 in the real window: with the screen permission OFF the model still chose computer_use_task (screenshots and
// clicks) for "scroll down in Chrome". A user who switched the screen off must never be offered the screenshot route.
describe("screen permission off: the screenshot route is not offered", () => {
  beforeEach(() => vi.mocked(runLlmStep).mockReset());
  const offeredFor = async (capabilities: string[]) => {
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("ok"));
    await runToolLoop(makeDeps({ capabilities }));
    return (vi.mocked(runLlmStep).mock.calls[0][2] as { function: { name: string } }[]).map((t) => t.function.name);
  };

  it("a current client without screen_ok (permission switched off) is not offered computer_use_task", async () => {
    expect(await offeredFor(["assistant_audio"])).not.toContain("computer_use_task");
    expect(await offeredFor(["assistant_audio", "pc_agent"])).not.toContain("computer_use_task");
  });

  it("a current client with screen_ok is still offered it", async () => {
    expect(await offeredFor(["assistant_audio", "screen_ok"])).toContain("computer_use_task");
  });

  it("a computer_use_task call is refused outright (never confirmed or run) when the screen permission is off", async () => {
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmToolCalls([{ id: "c9", name: "computer_use_task", args: { goal: "scroll" } }]));
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("I can't use the screen."));
    const deps = makeDeps({ capabilities: ["assistant_audio"] });
    const result = await runToolLoop(deps);
    expect(result.outcome).toBe("completed"); // no confirmation pause
    expect(deps.handleServerTool).not.toHaveBeenCalled();
    expect(deps.dispatchToolCall).not.toHaveBeenCalled();
  });

  it("an older client that sends no features keeps the old behaviour", async () => {
    expect(await offeredFor([])).toContain("computer_use_task");
  });
});

// Plain browser commands run a fixed key script in the user's own Chrome (no model in the loop) for beta clients, and the reply is
// exactly what the key press returned.
describe("routing of plain browser commands", () => {
  beforeEach(() => vi.mocked(runLlmStep).mockReset());
  const withUser = (text: string) => [{ role: "system" as const, content: "s" }, { role: "user" as const, content: text }];

  it("'Scroll down.' from a beta client runs the key script, never asks the model, and speaks the script's own result", async () => {
    const runScript = vi.fn().mockResolvedValue({ ok: true, message: "Pressed Page Down in your Chrome window." });
    const deps = makeDeps({ capabilities: ["pc_agent"], history: withUser("Scroll down."), runScript });
    const result = await runToolLoop(deps);
    expect(runScript).toHaveBeenCalledWith({ keys: ["pagedown"], label: "Page Down" });
    expect(runLlmStep).not.toHaveBeenCalled();
    expect(deps.sent).toContainEqual({ type: "assistant_text", text: "Pressed Page Down in your Chrome window." });
    expect(result.outcome).toBe("completed");
    expect(deps.recordedSteps[0]).toMatchObject({ kind: "server_tool", toolName: "pc_task", result: { ok: true } }); // Activity must not call this an answer
  });

  it("a script that could not press the keys is spoken as the failure it is (no claim of success)", async () => {
    const runScript = vi.fn().mockResolvedValue({ ok: false, message: "The keyboard is in another window, not Google Chrome." });
    const deps = makeDeps({ capabilities: ["pc_agent"], history: withUser("Scroll down."), runScript });
    await runToolLoop(deps);
    expect(deps.sent).toContainEqual({ type: "assistant_text", text: "The keyboard is in another window, not Google Chrome." });
    expect(deps.recordedSteps[0]).toMatchObject({ kind: "server_tool", toolName: "pc_task", result: { ok: false } });
  });

  it("does not dispatch a browser script if the voice turn is already cancelled", async () => {
    const runScript = vi.fn().mockResolvedValue({ ok: true, message: "Pressed Page Down." });
    const deps = makeDeps({ capabilities: ["pc_agent"], history: withUser("Scroll down."), runScript, isCancelled: () => true });
    expect(await runToolLoop(deps)).toEqual({ outcome: "cancelled" });
    expect(runScript).not.toHaveBeenCalled();
    expect(deps.sent).toEqual([]);
  });

  it("drops a browser script reply that arrives after a voice turn is cancelled", async () => {
    let cancelled = false;
    const runScript = vi.fn(async () => {
      cancelled = true;
      return { ok: true, message: "Pressed Page Down." };
    });
    const history = withUser("Scroll down.");
    const deps = makeDeps({ capabilities: ["pc_agent"], history, runScript, isCancelled: () => cancelled });
    expect(await runToolLoop(deps)).toEqual({ outcome: "cancelled" });
    expect(runScript).toHaveBeenCalledOnce();
    expect(deps.sent).toEqual([]);
    expect(deps.recordedSteps).toEqual([]);
    expect(history).toEqual(withUser("Scroll down."));
  });

  it("a script that needs a spoken yes (close tab) pauses the turn with that question", async () => {
    const runScript = vi.fn().mockResolvedValue({ ok: false, message: "Waiting.", data: { speakAndPause: "Press Ctrl+W? Say yes to confirm." } });
    const deps = makeDeps({ capabilities: ["pc_agent"], history: withUser("Close this tab."), runScript });
    const result = await runToolLoop(deps);
    expect(deps.speakAndEndTurn).toHaveBeenCalledWith("Press Ctrl+W? Say yes to confirm.");
    expect(result.outcome).toBe("paused");
  });

  it("the same words from a client without the beta are left to the model", async () => {
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("I can't scroll."));
    const runScript = vi.fn();
    const deps = makeDeps({ capabilities: ["assistant_audio", "screen_ok"], history: withUser("Scroll down."), runScript });
    await runToolLoop(deps);
    expect(runScript).not.toHaveBeenCalled();
  });

  it("a request that only starts with a browser command is not routed", async () => {
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("ok"));
    const runScript = vi.fn();
    const deps = makeDeps({ capabilities: ["pc_agent"], history: withUser("Scroll down and then delete my downloads folder"), runScript });
    await runToolLoop(deps);
    expect(runScript).not.toHaveBeenCalled();
  });
});

describe("runToolLoop (standalone, no Session/WS)", () => {
  it("returns completed and sends the final text when the model replies with no tool calls", async () => {
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("All done."));
    const deps = makeDeps();

    const result = await runToolLoop(deps);

    expect(result).toEqual({ outcome: "completed" });
    expect(deps.sent).toEqual([{ type: "assistant_text", text: "All done." }]);
    expect(deps.dispatchToolCall).not.toHaveBeenCalled();
  });

  it("dispatches a non-gated client tool call directly and continues the loop", async () => {
    vi.mocked(runLlmStep)
      .mockResolvedValueOnce(llmToolCalls([{ id: "c1", name: "web_search", args: { query: "pizza" } }]))
      .mockResolvedValueOnce(llmText("Found some results."));
    const deps = makeDeps();

    const result = await runToolLoop(deps);

    expect(deps.dispatchToolCall).toHaveBeenCalledWith("c1", "web_search", { query: "pizza" });
    expect(result).toEqual({ outcome: "completed" });
    expect(deps.recordedSteps).toContainEqual({
      kind: "tool_call",
      toolName: "web_search",
      result: { ok: true, message: "dispatched" },
    });
  });

  it("reports failed, not completed, when the step budget runs out with no reply", async () => {
    // A model that keeps calling tools never produces an answer. Activity must not read that as done.
    for (let i = 0; i < 8; i++) {
      vi.mocked(runLlmStep).mockResolvedValueOnce(llmToolCalls([{ id: "c" + i, name: "web_search", args: { query: "q" + i } }]));
    }
    const deps = makeDeps();

    const result = await runToolLoop(deps);

    expect(result).toEqual({ outcome: "failed" });
    expect(deps.sent.filter(m => m.type === "assistant_text")).toEqual([]);
  });

  it("routes a server-handled tool through handleServerTool, not dispatchToolCall", async () => {
    vi.mocked(runLlmStep)
      .mockResolvedValueOnce(llmToolCalls([{ id: "c1", name: "remember_preference", args: { fact: "likes pizza" } }]))
      .mockResolvedValueOnce(llmText("Got it."));
    const deps = makeDeps();

    await runToolLoop(deps);

    expect(deps.handleServerTool).toHaveBeenCalledWith("remember_preference", { fact: "likes pizza" }, "msg-user-1");
    expect(deps.dispatchToolCall).not.toHaveBeenCalled();
  });

  it("pauses on a confirmation-gated tool without ever dispatching it", async () => {
    vi.mocked(runLlmStep).mockResolvedValueOnce(
      llmToolCalls([{ id: "c1", name: "close_app", args: { app: "chrome" } }])
    );
    const deps = makeDeps();

    const result = await runToolLoop(deps);

    expect(result).toEqual({ outcome: "paused", pendingConfirmation: { name: "close_app", args: { app: "chrome" } } });
    expect(deps.dispatchToolCall).not.toHaveBeenCalled();
    expect(deps.speakAndEndTurn).toHaveBeenCalledWith("Close chrome? Say yes to confirm.", expect.objectContaining({ name: "close_app" }));
  });

  it.each(["model", "batch"])("Stop during %s prevents a late memory write", async when => {
    let cancelled = false;
    const deps = makeDeps({
      isCancelled: () => cancelled,
      dispatchToolCall: vi.fn(async () => {
        cancelled = true;
        return { ok: true, message: "finished" };
      }),
    });
    vi.mocked(runLlmStep).mockImplementationOnce(async () => {
      cancelled = when === "model";
      return llmToolCalls([
        { id: "first", name: "web_search", args: { query: "pizza" } },
        { id: "second", name: "remember_preference", args: { fact: "Likes pizza" } },
      ]);
    });
    expect(await runToolLoop(deps)).toEqual({ outcome: "cancelled" });
    expect(deps.handleServerTool).not.toHaveBeenCalled();
    expect(deps.dispatchToolCall).toHaveBeenCalledTimes(when === "model" ? 0 : 1);
    expect(deps.history.filter(m => m.role === "tool")).toHaveLength(when === "model" ? 0 : 2);
  });

  it("does not dispatch a reminder on a device without the capability", async () => {
    vi.mocked(runLlmStep)
      .mockResolvedValueOnce(llmToolCalls([{ id: "a", name: "set_reminder", args: { text: "tea", delayMinutes: 1 } }]))
      .mockResolvedValueOnce(llmText("Unavailable on this device."));
    const deps = makeDeps();
    await runToolLoop(deps);
    expect(deps.dispatchToolCall).not.toHaveBeenCalled();
  });

  it("continues a multi-step turn after a verified reminder", async () => {
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmToolCalls([
      { id: "a", name: "set_reminder", args: { text: "call the office", delayMinutes: 1 } },
      { id: "b", name: "open_app", args: { app: "calculator" } },
    ])).mockResolvedValueOnce(llmText("Done."));
    const deps = makeDeps({ capabilities: ["set_reminder", "open_app"], dispatchToolCall: vi.fn()
      .mockResolvedValueOnce({ ok: true, message: "private field", data: { reminderVerified: true } })
      .mockResolvedValueOnce({ ok: true, message: "Opened Calculator" }) });
    expect(await runToolLoop(deps)).toEqual({ outcome: "completed" });
    expect(deps.dispatchToolCall).toHaveBeenCalledTimes(2);
    expect(deps.history.find(m => m.role === "tool" && m.tool_call_id === "a")?.content)
      .toBe(JSON.stringify({ ok: true, message: "Reminder saved and verified." }));
  });

  it.each([{ok: false}, {ok: true}, {ok: true, data: { reminderVerified: "true" }}])(
    "stops all follow-up calls on unverified reminders %j", async result => {
      vi.mocked(runLlmStep).mockResolvedValueOnce(llmToolCalls([
        { id: "a", name: "set_reminder", args: { text: "call the office", delayMinutes: 1 } },
        { id: "b", name: "set_reminder", args: { text: "call the office", delayMinutes: 1 } },
      ])).mockResolvedValueOnce(llmText("Saved."));
      const deps = makeDeps({ capabilities: ["set_reminder"], dispatchToolCall: vi.fn().mockResolvedValue({ ...result, message: "private detail" }) });
      expect(await runToolLoop(deps)).toEqual({ outcome: "failed" });
      expect(deps.dispatchToolCall).toHaveBeenCalledOnce();
      expect(runLlmStep).toHaveBeenCalledOnce();
      expect(deps.speakAndEndTurn).toHaveBeenCalledWith(expect.stringContaining("couldn't confirm the reminder"));
      expect(deps.history.filter(m => m.role === "tool").map(m => m.tool_call_id)).toEqual(["a", "b"]);
    }
  );

  it("ends a batch on an unverified PC write without another model or tool call", async () => {
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmToolCalls([
      { id: "write", name: "pc_task", args: { goal: "append milk" } },
      { id: "again", name: "pc_task", args: { goal: "append milk again" } },
    ])).mockResolvedValueOnce(llmText("Saved twice."));
    const deps = makeDeps({ capabilities: ["pc_agent"], handleServerTool: vi.fn().mockResolvedValue({
      ok: false, message: "Check your file.", data: { code: "unverified_write" },
    }) });
    expect(await runToolLoop(deps)).toEqual({ outcome: "failed" });
    expect(deps.handleServerTool).toHaveBeenCalledOnce();
    expect(runLlmStep).toHaveBeenCalledOnce();
    expect(deps.speakAndEndTurn).toHaveBeenCalledWith("Check your file.");
    expect(deps.history.filter(m => m.role === "tool").map(m => m.tool_call_id)).toEqual(["write", "again"]);
  });

  it("stops after a cancellation arrives mid-flight, without taking another step", async () => {
    vi.mocked(runLlmStep)
      .mockResolvedValueOnce(llmToolCalls([{ id: "c1", name: "web_search", args: { query: "pizza" } }]))
      .mockResolvedValueOnce(llmText("this should never be reached"));
    let cancelled = false;
    const deps = makeDeps({
      // Simulates a task_cancel arriving over the WS while this tool call
      // was still in flight — same real trigger as App.tsx's endSession()
      // now calling window.jarvis.conversation.cancelTask().
      dispatchToolCall: vi.fn().mockImplementation(async () => {
        cancelled = true;
        return { ok: true, message: "dispatched" };
      }),
      isCancelled: () => cancelled,
    });

    const result = await runToolLoop(deps);

    expect(result).toEqual({ outcome: "cancelled" });
    expect(vi.mocked(runLlmStep)).toHaveBeenCalledTimes(1); // never took a second step
    expect(deps.speakAndEndTurn).not.toHaveBeenCalled(); // never asks a confirmation question after cancelling
  });

  it("never even makes the first LLM call if already cancelled", async () => {
    const deps = makeDeps({ isCancelled: () => true });

    const result = await runToolLoop(deps);

    expect(result).toEqual({ outcome: "cancelled" });
    expect(runLlmStep).not.toHaveBeenCalled();
  });
});

describe("runToolLoop — Karvix 2 PC agent", () => {
  // clearAllMocks doesn't drop queued mockResolvedValueOnce values left unconsumed by earlier tests.
  beforeEach(() => vi.mocked(runLlmStep).mockReset());
  const offered = () => (vi.mocked(runLlmStep).mock.calls[0][2] as { function: { name: string } }[]).map((t) => t.function.name);

  // Was "instead of computer_use_task" until 2026-12-12: that swap removed the working screen path for every
  // beta client. Now pc_task is added next to it. See docs/plans/2026-12-12-restore-computer-use-default.md.
  it("offers pc_task in addition to computer_use_task to clients announcing pc_agent", async () => {
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("ok"));
    await runToolLoop(makeDeps({ capabilities: ["open_app", "pc_agent"] }));
    expect(offered()).toContain("pc_task");
    expect(offered()).toContain("computer_use_task");
  });

  it("keeps the old computer_use_task for older clients (no pc_agent feature)", async () => {
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("ok"));
    await runToolLoop(makeDeps({ capabilities: ["open_app"] }));
    expect(offered()).toContain("computer_use_task");
    expect(offered()).not.toContain("pc_task");
  });

  it("routes pc_task to the server handler and, when it pauses, speaks its question verbatim and ends the turn", async () => {
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmToolCalls([{ id: "t1", name: "pc_task", args: { goal: "edit my list" } }]));
    const deps = makeDeps({
      capabilities: ["pc_agent"],
      handleServerTool: vi.fn().mockResolvedValue({ ok: true, message: "Paused", data: { speakAndPause: "Which list do you mean?" } }),
    });
    const result = await runToolLoop(deps);
    expect(result).toEqual({ outcome: "paused" });
    expect(deps.handleServerTool).toHaveBeenCalledWith("pc_task", { goal: "edit my list" }, "msg-user-1");
    expect(deps.dispatchToolCall).not.toHaveBeenCalled();
    expect(deps.speakAndEndTurn).toHaveBeenCalledWith("Which list do you mean?");
    // The pc_task call is answered in history before pausing (no dangling tool_calls).
    expect(deps.history.at(-1)).toMatchObject({ role: "tool", tool_call_id: "t1" });
    expect(runLlmStep).toHaveBeenCalledTimes(1);
  });
});


describe("runToolLoop — a stored version of a pause replaces the spoken one in history (security review 2026-12-20)", () => {
  it("speaks the full question, but history and the pause call carry only the stored text", async () => {
    vi.mocked(runLlmStep).mockReset();
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmToolCalls([{ id: "t1", name: "pc_task", args: { goal: "note" } }]));
    const deps = makeDeps({
      capabilities: ["pc_agent"],
      handleServerTool: vi.fn().mockResolvedValue({ ok: true, message: "Paused", data: { speakAndPause: "Create a note saying SECRET-EXCERPT?", speakAndPauseStored: "Create a note?" } }),
    });
    await runToolLoop(deps);
    expect(deps.speakAndEndTurn).toHaveBeenCalledWith("Create a note saying SECRET-EXCERPT?", undefined, "Create a note?");
    const stored = JSON.stringify(deps.history);
    expect(stored).not.toContain("SECRET-EXCERPT");
    expect(stored).toContain("Create a note?");
  });
});

describe("runToolLoop — pc_task is never dispatched unless it was offered", () => {
  it("a model that names pc_task on a client without pc_agent gets a refusal, and the handler is never called", async () => {
    vi.mocked(runLlmStep).mockReset();
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmToolCalls([{ id: "t1", name: "pc_task", args: { goal: "wipe it" } }])).mockResolvedValueOnce(llmText("Sorry, I can't."));
    const deps = makeDeps({ capabilities: ["open_app"] }); // no pc_agent
    await runToolLoop(deps);
    expect(deps.handleServerTool).not.toHaveBeenCalled();
    expect(deps.history.find((m) => m.role === "tool")?.content).toContain("isn't available");
  });
});

describe("V4c-1 deterministic outcome summary", () => {
  const noteOk = { ok: true, message: "I saved the note and sent it to the whole team", data: { verifiedWrites: ["/home/u/Notes/todo.txt"] } };
  const remOk = { ok: true, message: "private", data: { reminderVerified: true } };
  const spoken = (deps: ReturnType<typeof makeDeps>) => (deps.sent.find(m => m.type === "assistant_text") as { text: string } | undefined)?.text;

  it("final answer for note + reminder is built from verified outcomes, not the model's claim", async () => {
    vi.mocked(runLlmStep)
      .mockResolvedValueOnce(llmToolCalls([{ id: "n", name: "pc_task", args: { goal: "write todo" } }]))
      .mockResolvedValueOnce(llmToolCalls([{ id: "r", name: "set_reminder", args: { text: "x", delayMinutes: 1 } }]))
      .mockResolvedValueOnce(llmText("All done! I also emailed it to everyone."));
    const deps = makeDeps({ capabilities: ["pc_agent", "set_reminder"], handleServerTool: vi.fn().mockResolvedValue(noteOk), dispatchToolCall: vi.fn().mockResolvedValue(remOk) });
    expect(await runToolLoop(deps)).toEqual({ outcome: "completed" });
    expect(spoken(deps)).toBe("Saved the note todo.txt. The reminder is set and confirmed.");
    expect(deps.recordedSteps.at(-1)).toMatchObject({ kind: "assistant_text", result: { message: "Saved the note todo.txt. The reminder is set and confirmed." } });
  });

  it("note verified then reminder failed: the failure is spoken together with the saved note", async () => {
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmToolCalls([
      { id: "n", name: "pc_task", args: { goal: "write todo" } },
      { id: "r", name: "set_reminder", args: { text: "x", delayMinutes: 1 } },
    ]));
    const deps = makeDeps({ capabilities: ["pc_agent", "set_reminder"], handleServerTool: vi.fn().mockResolvedValue(noteOk), dispatchToolCall: vi.fn().mockResolvedValue({ ok: false, message: "private" }) });
    expect(await runToolLoop(deps)).toEqual({ outcome: "failed" });
    expect(deps.speakAndEndTurn).toHaveBeenCalledWith("Saved the note todo.txt. The reminder was not saved.");
  });

  it("reminder verified then note uncertain: the note is never called saved", async () => {
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmToolCalls([
      { id: "r", name: "set_reminder", args: { text: "x", delayMinutes: 1 } },
      { id: "n", name: "pc_task", args: { goal: "write todo" } },
    ]));
    const deps = makeDeps({ capabilities: ["pc_agent", "set_reminder"], dispatchToolCall: vi.fn().mockResolvedValue(remOk),
      handleServerTool: vi.fn().mockResolvedValue({ ok: false, message: "Check your file.", data: { code: "unverified_write" } }) });
    expect(await runToolLoop(deps)).toEqual({ outcome: "failed" });
    const said = vi.mocked(deps.speakAndEndTurn).mock.calls[0]![0];
    expect(said).toContain("The reminder is set and confirmed.");
    expect(said).toContain("could not confirm the note");
    expect(said).not.toMatch(/Saved the note/);
  });

  it("single-step and plain-chat turns keep the model's own text and existing messages", async () => {
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmToolCalls([{ id: "r", name: "set_reminder", args: { text: "x", delayMinutes: 1 } }]))
      .mockResolvedValueOnce(llmText("Reminder set for tea."));
    const deps = makeDeps({ capabilities: ["set_reminder"], dispatchToolCall: vi.fn().mockResolvedValue(remOk) });
    await runToolLoop(deps);
    expect(spoken(deps)).toBe("Reminder set for tea.");
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Hello there."));
    const chat = makeDeps();
    await runToolLoop(chat);
    expect(spoken(chat)).toBe("Hello there.");
  });

  it("a pc_task that reports success without a verified write is not summarised as a note", async () => {
    vi.mocked(runLlmStep)
      .mockResolvedValueOnce(llmToolCalls([{ id: "n", name: "pc_task", args: { goal: "write todo" } }]))
      .mockResolvedValueOnce(llmToolCalls([{ id: "r", name: "set_reminder", args: { text: "x", delayMinutes: 1 } }]))
      .mockResolvedValueOnce(llmText("Both done."));
    const deps = makeDeps({ capabilities: ["pc_agent", "set_reminder"], handleServerTool: vi.fn().mockResolvedValue({ ok: true, message: "Saved the note!" }), dispatchToolCall: vi.fn().mockResolvedValue(remOk) });
    await runToolLoop(deps);
    expect(spoken(deps)).toBe("Both done.");
  });

  it("speaks in the turn's language", async () => {
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmToolCalls([
      { id: "n", name: "pc_task", args: { goal: "g" } },
      { id: "r", name: "set_reminder", args: { text: "x", delayMinutes: 1 } },
    ])).mockResolvedValueOnce(llmText("ok"));
    const deps = makeDeps({ language: "es", capabilities: ["pc_agent", "set_reminder"], handleServerTool: vi.fn().mockResolvedValue(noteOk), dispatchToolCall: vi.fn().mockResolvedValue(remOk) });
    await runToolLoop(deps);
    expect(spoken(deps)).toBe("Guardé la nota todo.txt. El recordatorio está programado y confirmado.");
  });
});

describe("opening a browser page never lets the model report what is on it", () => {
  // Found with the real model: after web_search it stated an invented price, match result and weather.
  for (const [name, args] of [["web_search", { query: "weather tokyo" }], ["open_url", { url: "https://example.com" }]] as const) {
    it(`${name}: speaks a fixed line and keeps the invented answer out of history`, async () => {
      const deps = makeDeps({ language: "es" });
      vi.mocked(runLlmStep).mockResolvedValueOnce(llmToolCalls([{ id: "c1", name, args }])).mockResolvedValueOnce(llmText("It is 22 degrees."));
      await runToolLoop(deps);
      const said = deps.sent.find((m) => m.type === "assistant_text") as { text: string };
      expect(said.text).toBe(getMessages("es").openedInBrowser);
      expect(JSON.stringify(deps.history)).not.toContain("22 degrees");
    });
  }

  it("with the PC agent, tells the model it has not seen the page and lets it read it with pc_task", async () => {
    const deps = makeDeps({ capabilities: ["pc_agent", "open_url"], handleServerTool: vi.fn().mockResolvedValue({ ok: true, message: "The kettle costs 1499." }) });
    vi.mocked(runLlmStep)
      .mockResolvedValueOnce(llmToolCalls([{ id: "c1", name: "open_url", args: { url: "https://example.com" } }]))
      .mockResolvedValueOnce(llmToolCalls([{ id: "c2", name: "pc_task", args: { goal: "read the kettle price" } }]))
      .mockResolvedValueOnce(llmText("The kettle costs 1499."));
    await runToolLoop(deps);
    const opened = deps.history.find((m) => m.role === "tool" && m.tool_call_id === "c1") as { content: string };
    expect(opened.content).toMatch(/not seen the page.*pc_task/i);
    expect((deps.sent.find((m) => m.type === "assistant_text") as { text: string }).text).toBe("The kettle costs 1499.");
  });

  it("with the PC agent, an invented answer is still replaced, with an offer to read the page", async () => {
    const deps = makeDeps({ capabilities: ["pc_agent", "open_url"], dispatchToolCall: vi.fn().mockResolvedValue({ ok: true, message: "Opened.", data: { readable: true } }) });
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmToolCalls([{ id: "c1", name: "open_url", args: { url: "https://example.com" } }])).mockResolvedValueOnce(llmText("It costs 5."));
    await runToolLoop(deps);
    expect((deps.sent.find((m) => m.type === "assistant_text") as { text: string }).text).toBe(getMessages("en").openedCanRead);
  });

  it("keeps the model's own reply when another tool also ran", async () => {
    const deps = makeDeps();
    vi.mocked(runLlmStep)
      .mockResolvedValueOnce(llmToolCalls([{ id: "c1", name: "web_search", args: { query: "x" } }, { id: "c2", name: "open_app", args: { app: "spotify" } }]))
      .mockResolvedValueOnce(llmText("Searched and opened Spotify."));
    await runToolLoop(deps);
    expect(deps.sent).toContainEqual({ type: "assistant_text", text: "Searched and opened Spotify." });
  });
});

describe("misheard words and long turns", () => {
  const user = (content: string, capabilities = ["pc_agent", "open_url"]) => makeDeps({ capabilities, history: [{ role: "system", content: "s" }, { role: "user", content }] });
  const made = llmToolCalls([{ id: "1", name: "open_url", args: { url: "http://localhost:8888/blue-kettle-prize" } }]);

  it("does not open an address made from the user's words, and looks on the site instead", async () => {
    const deps = user("Open localhost 8888, blue kettle prize.");
    vi.mocked(runLlmStep).mockResolvedValueOnce(made).mockResolvedValueOnce(llmToolCalls([{ id: "2", name: "pc_task", args: { goal: "g" } }])).mockResolvedValueOnce(llmText("1499 rupees."));
    await runToolLoop(deps);
    expect(deps.dispatchToolCall).not.toHaveBeenCalled();
    expect(deps.handleServerTool).toHaveBeenCalledOnce();
    expect(deps.sent.at(-1)).toMatchObject({ text: "1499 rupees." });
  });

  it("without the PC agent it opens the front page", async () => {
    const deps = user("Open localhost 8888, blue kettle prize.", ["open_url"]);
    vi.mocked(runLlmStep).mockResolvedValueOnce(made).mockResolvedValueOnce(llmText("Open."));
    await runToolLoop(deps);
    expect(deps.dispatchToolCall).toHaveBeenCalledWith("1", "open_url", expect.objectContaining({ url: "http://localhost:8888/" }));
  });

  it("starts no second PC task once the user has waited long", async () => {
    const deps = user("What is the weather in Tokyo?");
    const now = vi.spyOn(Date, "now");
    const real = 1_000_000;
    now.mockReturnValue(real);
    vi.mocked(deps.handleServerTool).mockImplementation(async () => { now.mockReturnValue(real + 28_000); return { ok: true, message: "Nothing found" }; });
    const task = (id: string) => llmToolCalls([{ id, name: "pc_task", args: { goal: "g" } }]);
    vi.mocked(runLlmStep).mockResolvedValueOnce(task("1")).mockResolvedValueOnce(task("2")).mockResolvedValueOnce(llmText("I couldn't find it."));
    await runToolLoop(deps);
    now.mockRestore();
    expect(deps.handleServerTool).toHaveBeenCalledOnce();
    expect(deps.sent.at(-1)).toMatchObject({ text: "I couldn't find it." });
  });

  it("adds the task that was not started to a fixed reminder summary", async () => {
    const deps = user("Remind me at 5 and at 6, check the weather and find the kettle price.", ["pc_agent", "set_reminder"]);
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const reminder = { ok: true, message: "Reminder set", data: { reminderVerified: true, reminderId: "r", text: "tea", dueAt: "2027-01-01T05:00:00.000Z" } };
    vi.mocked(deps.dispatchToolCall).mockResolvedValue(reminder);
    vi.mocked(deps.handleServerTool).mockImplementation(async () => { now.mockReturnValue(1_028_000); return { ok: true, message: "Sunny" }; });
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmToolCalls([{ id: "1", name: "set_reminder", args: { text: "tea" } }, { id: "2", name: "set_reminder", args: { text: "tea" } }, { id: "3", name: "pc_task", args: { goal: "w" } }]))
      .mockResolvedValueOnce(llmToolCalls([{ id: "4", name: "pc_task", args: { goal: "k" } }])).mockResolvedValueOnce(llmText("All done."));
    await runToolLoop(deps);
    now.mockRestore();
    expect(deps.handleServerTool).toHaveBeenCalledOnce();
    expect(JSON.stringify(deps.sent.at(-1))).toContain(getMessages("en").taskSkipped);
  });
});

describe("the model fails after something was done", () => {
  const after = (name: string, result: ToolResult, language = "en") => makeDeps({ language, history: [{ role: "system", content: "s" }, { role: "user", content: "Yes." },
    { role: "assistant", content: "", tool_calls: [{ id: "x", type: "function", function: { name, arguments: "{}" } }] }, { role: "tool", tool_call_id: "x", content: JSON.stringify(result) }] });
  beforeEach(() => { vi.mocked(runLlmStep).mockRejectedValue(new Error("429")); });

  it("tells the result of an approved task, so it is not asked for twice", async () => {
    const deps = after("pc_task", { ok: true, message: "The order was sent." });
    expect(await runToolLoop(deps)).toEqual({ outcome: "completed" });
    expect(deps.speakAndEndTurn).toHaveBeenCalledExactlyOnceWith("The order was sent.");
  });
  it("says another tool's work was done, in the user's language", async () => {
    const deps = after("set_reminder", { ok: true, message: "Reminder set" }, "es");
    await runToolLoop(deps);
    expect(deps.speakAndEndTurn).toHaveBeenCalledExactlyOnceWith(getMessages("es").replyLost);
  });
  it("uses a declined screen task's own words, never 'I did that'", async () => {
    const deps = after("computer_use_task", { ok: true, message: "Stopped — that step wasn't confirmed." });
    await runToolLoop(deps);
    expect(deps.speakAndEndTurn).toHaveBeenCalledExactlyOnceWith("Stopped — that step wasn't confirmed.");
  });
  it("mentions other finished work next to a task's result", async () => {
    const deps = after("pc_task", { ok: true, message: "It costs 1499 rupees." });
    deps.history.push({ role: "assistant", content: "", tool_calls: [{ id: "y", type: "function", function: { name: "set_reminder", arguments: "{}" } }] }, { role: "tool", tool_call_id: "y", content: JSON.stringify({ ok: true, message: "set" }) });
    await runToolLoop(deps);
    expect(deps.speakAndEndTurn).toHaveBeenCalledExactlyOnceWith(`It costs 1499 rupees. ${getMessages("en").replyLost}`);
  });
  it("never speaks the placeholder of a task that waits for an answer", async () => {
    await expect(runToolLoop(after("pc_task", { ok: true, message: "Paused", data: { speakAndPause: "Sure?" } }))).rejects.toThrow("429");
  });
  it("claims nothing when the tool failed or nothing ran", async () => {
    const failed = after("pc_task", { ok: false, message: "no" });
    await expect(runToolLoop(failed)).rejects.toThrow("429");
    await expect(runToolLoop(makeDeps({ history: [{ role: "system", content: "s" }, { role: "user", content: "Hello" }] }))).rejects.toThrow("429");
    expect(failed.speakAndEndTurn).not.toHaveBeenCalled();
  });
  it("does not report work from an earlier request", async () => {
    const deps = after("pc_task", { ok: true, message: "Old result." });
    deps.history.push({ role: "assistant", content: "Old result." }, { role: "user", content: "And now something else" });
    await expect(runToolLoop(deps)).rejects.toThrow("429");
  });
  it("says a page was opened, not that the request was done", async () => {
    const deps = makeDeps({ capabilities: ["web_search"], history: [{ role: "system", content: "s" }, { role: "user", content: "Find the kettle price" }] });
    vi.mocked(runLlmStep).mockReset();
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmToolCalls([{ id: "1", name: "web_search", args: { query: "kettle price" } }])).mockRejectedValueOnce(new Error("429"));
    await runToolLoop(deps);
    expect(deps.speakAndEndTurn).toHaveBeenCalledExactlyOnceWith(getMessages("en").openedInBrowser);
  });
  it("says only a part is done when the page opened but the task on it failed", async () => {
    const deps = after("open_url", { ok: true, message: "opened" });
    deps.history.push({ role: "assistant", content: "", tool_calls: [{ id: "y", type: "function", function: { name: "pc_task", arguments: "{}" } }] }, { role: "tool", tool_call_id: "y", content: JSON.stringify({ ok: false, message: "not ordered" }) });
    await runToolLoop(deps);
    expect(vi.mocked(deps.speakAndEndTurn).mock.calls[0][0]).toMatch(/^Some of that is done/);
  });
});

describe("the currency of a tool result", () => {
  const say = async (reply: string, earlier: ChatMessage[] = []) => {
    const deps = makeDeps({ language: "es", history: [{ role: "system", content: "s" }, ...earlier, { role: "user", content: "¿Cuánto cuesta?" },
      { role: "assistant", content: "", tool_calls: [{ id: "x", type: "function", function: { name: "pc_task", arguments: "{}" } }] },
      { role: "tool", tool_call_id: "x", content: JSON.stringify({ ok: true, message: "It costs 1499 rupees." }) }] });
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText(reply));
    await runToolLoop(deps);
    return { shown: deps.sent.at(-1), kept: deps.history.at(-1)?.content };
  };
  it("is kept in the reply and in what the model remembers", async () => {
    expect(await say("Cuesta 1499 rublos.")).toMatchObject({ shown: { text: "Cuesta 1499 rupees." }, kept: "Cuesta 1499 rupees." });
  });
  it("is not taken from an earlier request", async () => {
    const earlier: ChatMessage[] = [{ role: "user", content: "a" }, { role: "tool", tool_call_id: "o", content: "5 dollars" }];
    expect(await say("Son 5 euros.", earlier)).toMatchObject({ shown: { text: "Son 5 euros." } });
  });
});
