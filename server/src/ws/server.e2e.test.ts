import { describe, it, expect, vi, beforeAll, afterAll, afterEach, beforeEach } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import WebSocket from "ws";
import type { ServerMessage } from "../protocol.js";
import { signAccessToken } from "../auth/jwt.js";
import { authRouter } from "../auth/routes.js";
import { attachWsServer } from "./server.js";
import { getMessages } from "../i18n/messages.js";
import { transcribeAudio } from "../stt.js";
import { runLlmStep } from "../llm.js";
import { checkAndConsumeTurn } from "../rateLimit.js";
import { completeTask } from "../tasks/taskStore.js";

// End-to-end protocol test: the real HTTP + WebSocket wiring (auth router, JWT, ws ticket,
// ws/server.ts, ws/session.ts, protocol parsing) running in-process on an ephemeral port.
// Only external boundaries are replaced. env.ts is replaced outright so dotenv never reads
// server/.env. No network, Postgres, Redis or Groq is touched.

vi.mock("../env.js", () => ({
  env: {
    port: 0,
    groqApiKey: "test-groq-key",
    databaseUrl: "postgres://unused",
    redisUrl: "redis://unused",
    jwtSecret: "e2e-test-jwt-secret",
    jwtAccessTtlSeconds: 900,
    refreshTokenTtlDays: 30,
    byokEncryptionKey: Buffer.alloc(32, 7).toString("base64"),
    dailyTurnCap: 25,
    sentryDsn: undefined,
    googleTtsApiKey: undefined,
    ttsVoice: "Aoede",
    ttsMonthlyCharCap: 900_000,
    pcTaskDailyCap: 5,
  },
}));

// Fake Redis: only the operations the auth + session path uses (set, get, getdel).
// TTLs are accepted but not enforced, so tickets never expire mid-test.
const fakeRedis = vi.hoisted(() => {
  const store = new Map<string, string>();
  return {
    set: async (key: string, value: string) => {
      store.set(key, value);
      return "OK";
    },
    get: async (key: string) => store.get(key) ?? null,
    getdel: async (key: string) => {
      const value = store.get(key) ?? null;
      store.delete(key);
      return value;
    },
  };
});
vi.mock("../redis.js", () => ({
  redis: fakeRedis,
  conversationKey: (userId: string, conversationId: string) => `conv:${userId}:${conversationId}`,
  CONVERSATION_TTL_SECONDS: 3600,
}));

// A device belongs to whichever user first named it in a ticket (see ticketFor). Capabilities are set per test.
const deviceState = vi.hoisted(() => ({ capabilities: [] as string[], owners: new Map<string, string>() }));
vi.mock("../db.js", () => ({
  db: {
    device: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({
        id: where.id,
        userId: deviceState.owners.get(where.id),
        revokedAt: null,
        capabilities: deviceState.capabilities,
        user: { language: "en" },
      })),
      update: vi.fn(async () => ({})),
    },
    user: { findUnique: vi.fn(async () => null) }, // no per-turn language override; the device row carries "en"
    taskStep: { findFirst: vi.fn(async () => null) },
    toolInvocation: {
      create: vi.fn(async () => ({ id: `inv-${Math.random().toString(36).slice(2)}` })),
      update: vi.fn(async () => ({})),
    },
  },
}));

vi.mock("../stt.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../stt.js")>()),
  transcribeAudio: vi.fn(),
}));
vi.mock("../llm.js", () => ({ runLlmStep: vi.fn(), DEFAULT_CHAT_MODEL: "test-model" }));
vi.mock("../groqKey.js", () => ({
  resolveGroqKey: vi.fn(async () => ({ apiKey: "test-key", isByok: false })),
}));
vi.mock("../rateLimit.js", () => ({
  checkAndConsumeTurn: vi.fn(async () => ({ allowed: true, remaining: 24 })),
  checkAndConsumePcTask: vi.fn(async () => ({ allowed: true, remaining: 5 })),
  pcTaskAllowanceOrRefuse: vi.fn(async (check: () => Promise<unknown>) => check()),
  recordUsage: vi.fn(async () => undefined),
}));
vi.mock("../memory/conversationStore.js", () => ({
  createConversation: vi.fn(async () => undefined),
  appendMessage: vi.fn(async () => "msg-1"),
}));
vi.mock("../memory/memoryStore.js", () => ({
  saveMemoryFact: vi.fn(async () => undefined),
  findRelevantMemories: vi.fn(async () => []),
}));
vi.mock("../tasks/taskStore.js", () => ({
  createTask: vi.fn(async () => "task-1"),
  appendTaskStep: vi.fn(async () => undefined),
  completeTask: vi.fn(async () => undefined),
}));
vi.mock("../agent/plannerSelection.js", async (importOriginal) => {
  const { GroqPlanner } = await import("../agent/planner.js");
  return {
    ...(await importOriginal<typeof import("../agent/plannerSelection.js")>()), selectPlanner: vi.fn(async () => ({ planner: new GroqPlanner("test-key"), usesOwnKey: false, label: "test" })) };
});
const mockSpeech = vi.hoisted(() => ({ enabled: false, stream: vi.fn(async () => {}) }));
vi.mock("../tts/index.js", () => ({ speech: mockSpeech }));

const messages = getMessages("en");

interface Client {
  ws: WebSocket;
  received: ServerMessage[];
  closed?: { code: number; reason: string };
}

const sockets: WebSocket[] = [];
let httpServer: http.Server;
let wsHandle: { close: () => void };
let port: number;

beforeAll(async () => {
  const app = express();
  app.use("/auth", express.json(), authRouter); // same mount as server/src/index.ts
  httpServer = http.createServer(app);
  wsHandle = attachWsServer(httpServer);
  await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  port = (httpServer.address() as AddressInfo).port;
});

afterEach(() => {
  for (const ws of sockets.splice(0)) ws.terminate();
});

afterAll(async () => {
  wsHandle.close();
  await new Promise<void>((resolve) => {
    httpServer.close(() => resolve());
    httpServer.closeAllConnections();
  });
});

beforeEach(() => {
  mockSpeech.enabled = false;
  mockSpeech.stream.mockClear();
  vi.mocked(completeTask).mockClear();
  vi.mocked(runLlmStep).mockReset();
  vi.mocked(transcribeAudio).mockReset();
  vi.mocked(checkAndConsumeTurn).mockResolvedValue({ allowed: true, remaining: 24 } as never);
  deviceState.capabilities = [];
  deviceState.owners.clear();
});

function connect(ticket: string | null): Client {
  const query = ticket === null ? "" : `?ticket=${encodeURIComponent(ticket)}`;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws${query}`);
  ws.on("error", () => {}); // a server-side close must not surface as an unhandled error
  sockets.push(ws);
  const client: Client = { ws, received: [] };
  ws.on("message", (raw) => client.received.push(JSON.parse(raw.toString()) as ServerMessage));
  ws.on("close", (code, reason) => {
    client.closed = { code, reason: reason.toString() };
  });
  return client;
}

async function ticketFor(userId: string, deviceId: string): Promise<string> {
  // The first user to name a device owns it; later tickets for other users must not re-claim it.
  if (!deviceState.owners.has(deviceId)) deviceState.owners.set(deviceId, userId);
  const token = signAccessToken({ userId, deviceId });
  const res = await fetch(`http://127.0.0.1:${port}/auth/ws-ticket`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { ticket: string }).ticket;
}

async function connectAs(userId: string, deviceId = `dev-${userId}`): Promise<Client> {
  const client = connect(await ticketFor(userId, deviceId));
  await waitForMsg(client, (m) => m.type === "auth_ok");
  return client;
}

async function waitForMsg(c: Client, pred: (m: ServerMessage) => boolean): Promise<ServerMessage> {
  await vi.waitFor(() => expect(c.received.some(pred)).toBe(true), { timeout: 5000 });
  return c.received.find(pred)!;
}

async function waitForClose(c: Client): Promise<void> {
  await vi.waitFor(() => expect(c.closed).toBeDefined(), { timeout: 5000 });
}

function send(c: Client, msg: unknown): void {
  c.ws.send(JSON.stringify(msg));
}

function sayAudio(c: Client, parts: string[] = ["fake-audio"]): void {
  for (const part of parts) send(c, { type: "audio_chunk", data: Buffer.from(part).toString("base64") });
  send(c, { type: "audio_end" });
}

const llmText = (content: string) => ({ assistantMessage: { role: "assistant" as const, content }, toolCalls: [] });
const llmCalls = (calls: { id: string; name: string; args: unknown }[]) => ({
  assistantMessage: { role: "assistant" as const, content: "" },
  toolCalls: calls,
});
const texts = (c: Client) => c.received.flatMap((m) => (m.type === "assistant_text" ? [m.text] : []));
const types = (c: Client) => c.received.map((m) => m.type);
type ToolCallMsg = Extract<ServerMessage, { type: "tool_call" }>;

describe("server WebSocket protocol, end to end (in-process, no external services)", { timeout: 10_000 }, () => {
  it("rejects a connection that presents no ticket, closing with 4401 missing_ticket", async () => {
    const c = connect(null);
    await waitForClose(c);
    expect(c.closed).toEqual({ code: 4401, reason: "missing_ticket" });
    expect(c.received).toEqual([]);
  });

  it("rejects a forged ticket with 4401 invalid_or_expired_ticket", async () => {
    const c = connect("not-a-ticket-the-server-issued");
    await waitForClose(c);
    expect(c.closed).toEqual({ code: 4401, reason: "invalid_or_expired_ticket" });
  });

  it("rejects a replayed ticket: the same ticket cannot open a second connection", async () => {
    const ticket = await ticketFor("user-replay", "dev-replay");
    const first = connect(ticket);
    await waitForMsg(first, (m) => m.type === "auth_ok");

    const replay = connect(ticket);
    await waitForClose(replay);
    expect(replay.closed).toEqual({ code: 4401, reason: "invalid_or_expired_ticket" });
  });

  it("rejects a ticket for user bob that names alice's device with 4401 device_owner_mismatch, and never sends auth_ok", async () => {
    // alice owns dev-alice (first to name it); a ticket minted for bob naming that device must not bind.
    await ticketFor("alice", "dev-alice");
    const ticket = await ticketFor("bob", "dev-alice");
    const c = connect(ticket);
    await waitForClose(c);
    expect(c.closed).toEqual({ code: 4401, reason: "device_owner_mismatch" });
    expect(c.received.some((m) => m.type === "auth_ok")).toBe(false);
  });

  it("accepts a valid ticket, sends auth_ok as the first frame, and takes client_hello without replying", async () => {
    const c = connect(await ticketFor("user-hello", "dev-hello"));
    await waitForMsg(c, (m) => m.type === "auth_ok");
    expect(c.received[0]).toEqual({ type: "auth_ok" });

    send(c, { type: "client_hello", features: ["assistant_audio"] });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(c.closed).toBeUndefined();
    expect(c.received).toEqual([{ type: "auth_ok" }]);
  });

  it("suppresses cloud speech only for local_tts sessions, including after permission updates", async () => {
    mockSpeech.enabled = true;
    vi.mocked(transcribeAudio).mockResolvedValue("what is the weather");
    vi.mocked(runLlmStep).mockResolvedValue(llmText("Sunny."));
    const local = await connectAs("user-local");
    const legacy = await connectAs("user-legacy");
    send(local, { type: "client_hello", features: ["assistant_audio", "local_tts"] });
    send(legacy, { type: "client_hello", features: ["assistant_audio"] });
    sayAudio(local, ["local"]);
    await waitForMsg(local, m => m.type === "assistant_text");
    expect(local.received.at(-1)).toEqual({ type: "assistant_text", text: "Sunny." });
    expect(mockSpeech.stream).not.toHaveBeenCalled();

    sayAudio(legacy, ["legacy"]);
    await waitForMsg(legacy, m => m.type === "assistant_text");
    expect(legacy.received.at(-1)).toMatchObject({ type: "assistant_text", audioFollows: true, replyId: expect.any(String) });
    expect(mockSpeech.stream).toHaveBeenCalledTimes(1);

    send(local, { type: "client_hello", features: ["assistant_audio", "local_tts", "pc_agent", "screen_ok"] });
    sayAudio(local, ["updated"]);
    await waitForMsg(local, m => m.type === "assistant_text" && texts(local).length === 2);
    expect(local.received.at(-1)).toEqual({ type: "assistant_text", text: "Sunny." });
    expect(mockSpeech.stream).toHaveBeenCalledTimes(1);
  });

  it("runs a voice turn: chunks are concatenated, then transcript and assistant_text arrive in order", async () => {
    vi.mocked(transcribeAudio).mockResolvedValueOnce("what is the weather");
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("It is sunny today."));
    const c = await connectAs("user-voice");

    sayAudio(c, ["part-one, ", "part-two"]);
    await waitForMsg(c, (m) => m.type === "assistant_text");

    expect(vi.mocked(transcribeAudio).mock.calls[0][1]).toEqual(Buffer.from("part-one, part-two"));
    expect(c.received.slice(1)).toEqual([
      { type: "transcript", text: "what is the weather" },
      { type: "assistant_text", text: "It is sunny today." },
    ]);
  });

  it("stops an in-flight browser script with conversation cancel and accepts a fresh voice turn", async () => {
    vi.mocked(transcribeAudio).mockResolvedValueOnce("Scroll down.").mockResolvedValueOnce("What is two plus two?");
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Four."));
    const c = await connectAs("browser-stop");
    send(c, { type: "client_hello", features: ["pc_agent"] });
    sayAudio(c);
    type AgentRequest = Extract<ServerMessage, { type: "agent_request" }>;
    const observation = await waitForMsg(c, (m) => m.type === "agent_request" && m.kind === "observe") as AgentRequest;
    send(c, { type: "agent_cancel", taskId: "obsolete-task" });
    send(c, { type: "agent_response", taskId: observation.taskId, requestId: observation.requestId, result: { platform: "linux" } });
    const action = await waitForMsg(c, (m) => m.type === "agent_request" && m.kind === "act") as AgentRequest;
    expect(action.action?.name).toBe("hotkey");
    send(c, { type: "task_cancel" });
    send(c, { type: "agent_response", taskId: action.taskId, requestId: action.requestId, result: { ok: true, message: "Pressed Page Down." } });
    await vi.waitFor(() => expect(completeTask).toHaveBeenCalled());
    expect(texts(c)).toEqual([]);
    expect(runLlmStep).not.toHaveBeenCalled();
    sayAudio(c);
    await waitForMsg(c, (m) => m.type === "assistant_text" && m.text === "Four.");
    expect(texts(c)).toEqual(["Four."]);
  });

  it("V4a: a correction while a risky browser step awaits approval presses nothing, and a later yes does nothing", async () => {
    vi.mocked(transcribeAudio).mockResolvedValueOnce("Close this tab.").mockResolvedValueOnce("actually just reload it").mockResolvedValueOnce("yes");
    vi.mocked(runLlmStep).mockResolvedValue(llmText("Okay, reloading instead."));
    const c = await connectAs("v4a-correct");
    send(c, { type: "client_hello", features: ["pc_agent"] });
    sayAudio(c);
    type AgentRequest = Extract<ServerMessage, { type: "agent_request" }>;
    const observation = await waitForMsg(c, (m) => m.type === "agent_request" && m.kind === "observe") as AgentRequest;
    send(c, { type: "agent_response", taskId: observation.taskId, requestId: observation.requestId, result: { platform: "linux" } });
    await waitForMsg(c, (m) => m.type === "assistant_text" && /yes/i.test(m.text)); // the spoken approval question
    const requestsBefore = c.received.filter((m) => m.type === "agent_request" && m.kind === "act").length;
    expect(requestsBefore).toBe(0); // the risky key was not sent before approval

    sayAudio(c);
    await waitForMsg(c, (m) => m.type === "assistant_text" && m.text === "Okay, reloading instead.");
    sayAudio(c); // a late "yes" must not approve the abandoned step
    await vi.waitFor(() => expect(texts(c).filter((t) => t === "Okay, reloading instead.").length).toBe(2));

    expect(c.received.filter((m) => m.type === "agent_request" && m.kind === "act")).toEqual([]);
    expect(runLlmStep).toHaveBeenCalledTimes(2); // main model only, once per later turn
    // The abandoned task is closed on the device, and the main model was told, in server words, that nothing was done.
    expect(c.received.some((m) => m.type === "agent_status" && m.state === "ended" && m.ok === false)).toBe(true);
    const seenByModel = JSON.stringify(vi.mocked(runLlmStep).mock.calls[0]);
    expect(seenByModel).toContain("actually just reload it");
    expect(seenByModel).toMatch(/not approved/i);
  });

  it.each([false, true])("ends an interrupted browser task over WS (after approval=%s)", async (afterApproval) => {
    type AgentRequest = Extract<ServerMessage, { type: "agent_request" }>;
    const goal = "Use the practice website";
    vi.mocked(transcribeAudio).mockResolvedValueOnce(goal).mockResolvedValueOnce("yes");
    vi.mocked(runLlmStep)
      .mockResolvedValue(llmText("I will try again."))
      .mockResolvedValueOnce(llmCalls([
        { id: "browser-task", name: "pc_task", args: { goal } },
        { id: "later-task", name: "pc_task", args: { goal: "Open a second page" } },
      ]))
      .mockResolvedValueOnce(llmCalls([{ id: "browser-action", name: "web", args: { op: "open", url: "https://example.com" } }]));
    const c = await connectAs(`browser-closed-${afterApproval}`);
    send(c, { type: "client_hello", features: ["pc_agent"] });
    sayAudio(c);
    const observation = await waitForMsg(c, (m) => m.type === "agent_request" && m.kind === "observe") as AgentRequest;
    const respond = (request: AgentRequest, result: unknown) =>
      send(c, { type: "agent_response", taskId: request.taskId, requestId: request.requestId, result });
    respond(observation, { platform: "linux" });
    let action = await waitForMsg(c, (m) => m.type === "agent_request" && m.kind === "act") as AgentRequest;
    expect(action.action?.name).toBe("web_open");
    if (afterApproval) {
      respond(action, { ok: false, message: "Needs confirmation.", needsConfirmation: { prompt: "Continue? Say yes to confirm." } });
      await waitForMsg(c, (m) => m.type === "assistant_text");
      sayAudio(c);
      action = await waitForMsg(c, (m) => m.type === "agent_request" && m.kind === "act" && m.action?.confirmed === true) as AgentRequest;
    }
    respond(action, { ok: false, message: "Device detail", data: { code: "browser_closed" } });
    await vi.waitFor(() => expect(texts(c)).toHaveLength(afterApproval ? 2 : 1));
    expect(texts(c).at(-1)).toBe(messages.browserClosed);
    expect(runLlmStep).toHaveBeenCalledTimes(2);
    expect(c.received.filter((m) => m.type === "agent_request" && m.kind === "act")).toHaveLength(afterApproval ? 2 : 1);
    expect(c.received).toContainEqual(expect.objectContaining({ type: "agent_status", state: "ended", ok: false }));
  });

  // V4b: the `write_preview` client feature end to end. The device (here, the test) challenges a create, the server speaks the
  // preview question, and only an exact yes sends the confirmed write.
  describe("V4b write_preview", () => {
    type AgentRequest = Extract<ServerMessage, { type: "agent_request" }>;
    const challenge = { ok: false, message: "Needs confirmation.", needsConfirmation: { prompt: "Create ~/notes.txt?", kind: "create", target: "~/notes.txt", preview: { bytes: 12, excerpt: "buy milk now" } } };
    const writeStep = () => llmCalls([{ id: "p1", name: "file", args: { op: "write", path: "~/notes.txt", content: "buy milk now", mode: "create" } }]);
    const appendPlan = (mode: "append" | "overwrite") => llmCalls([{ id: `plan-${mode}`, name: "file", args: { op: "write", path: "~/Desktop/notes.txt", content: "read the report", mode } }]);
    async function startNote(user: string, features: string[], steps = [writeStep()]) {
      vi.mocked(runLlmStep).mockResolvedValueOnce(llmCalls([{ id: "m1", name: "pc_task", args: { goal: "save a note" } }]));
      for (const step of steps) vi.mocked(runLlmStep).mockResolvedValueOnce(step);
      const c = await connectAs(user);
      send(c, { type: "client_hello", features });
      sayAudio(c);
      const obs = await waitForMsg(c, (m) => m.type === "agent_request" && m.kind === "observe") as AgentRequest;
      send(c, { type: "agent_response", taskId: obs.taskId, requestId: obs.requestId, result: { platform: "linux" } });
      const act = await waitForMsg(c, (m) => m.type === "agent_request" && m.kind === "act") as AgentRequest;
      return { c, act };
    }
    const acts = (c: Client) => c.received.filter((m): m is AgentRequest => m.type === "agent_request" && m.kind === "act");

    it("V4 hosted regression: an explicit append rejects a planner overwrite before dispatch", async () => {
      vi.mocked(transcribeAudio).mockResolvedValueOnce("In Notes.txt on my desktop, add eggs.");
      const { c, act } = await startNote("v4-append-only", ["pc_agent", "write_preview"], [appendPlan("overwrite"), appendPlan("append")]);
      expect(act.action).toMatchObject({ name: "file_write", args: { mode: "append" } });
      const nextPlan = vi.mocked(runLlmStep).mock.calls.at(-1);
      expect(JSON.stringify(nextPlan)).toMatch(/use append mode/i);
      expect(acts(c)).toHaveLength(1);
      expect(texts(c)).toEqual([]);
    });

    // Real hosted failure (Daily seed 42, 2026-12-23): "add a line … to notes.txt on my desktop and remind me in 21 minutes …"
    // ran with an unrestricted planner, which proposed overwrite and the user was asked "Replace everything in …?".
    it("V4 hosted regression: a combined note-and-reminder append also rejects a planner overwrite before dispatch", async () => {
      vi.mocked(transcribeAudio).mockResolvedValueOnce("Add a line saying read the report to notes.txt on my desktop and remind me in 21 minutes to review the agenda.");
      const { c, act } = await startNote("v4-append-reminder-only", ["pc_agent", "write_preview"], [appendPlan("overwrite"), appendPlan("append")]);
      expect(act.action).toMatchObject({ name: "file_write", args: { mode: "append" } });
      const nextPlan = vi.mocked(runLlmStep).mock.calls.at(-1);
      expect(JSON.stringify(nextPlan)).toMatch(/use append mode/i);
      expect(acts(c)).toHaveLength(1);
      expect(texts(c)).toEqual([]);
    });

    it("V4 hosted regression: mixed-case append resolves the existing file before the write preview", async () => {
      vi.mocked(transcribeAudio).mockResolvedValueOnce("In Notes.txt on my desktop, add eggs.");
      const plan = llmCalls([{ id: "mixed-case", name: "file", args: { op: "write", path: "~/Desktop/Notes.txt", content: "eggs", mode: "append" } }]);
      const { c, act: lookup } = await startNote("v4-append-case", ["pc_agent", "write_preview"], [plan]);
      expect(lookup.action).toEqual({ name: "file_list", args: { path: "~/Desktop", caseOf: "Notes.txt" } });
      send(c, { type: "agent_response", taskId: lookup.taskId, requestId: lookup.requestId, result: { ok: true, message: "Matched exact casing.", data: { caseMatch: "notes.txt" } } });
      await vi.waitFor(() => expect(acts(c)).toHaveLength(2));
      const write = acts(c)[1];
      expect(write.action).toEqual({ name: "file_write", args: { path: "~/Desktop/notes.txt", content: "eggs", mode: "append", requireExisting: true }, writePreview: true });
      send(c, { type: "agent_response", taskId: write.taskId, requestId: write.requestId, result: {
        ...challenge, needsConfirmation: { ...challenge.needsConfirmation, kind: "append", target: "~/Desktop/notes.txt", preview: { bytes: 4, excerpt: "eggs", existingBytes: 17 } },
      } });
      await waitForMsg(c, (m) => m.type === "assistant_text");
      expect(texts(c)[0]).toContain("~/Desktop/notes.txt");
      expect(acts(c).filter((request) => request.action?.confirmed)).toEqual([]);
    });

    it("V4 hosted regression: stops the whole turn after two incompatible append plans", async () => {
      vi.mocked(transcribeAudio).mockResolvedValueOnce("In Notes.txt on my desktop, add eggs.");
      vi.mocked(runLlmStep)
        .mockResolvedValueOnce(llmCalls([{ id: "request", name: "pc_task", args: { goal: "add eggs to the note" } }]))
        .mockResolvedValueOnce(appendPlan("overwrite")).mockResolvedValueOnce(appendPlan("overwrite"))
        .mockResolvedValue(llmText("I will try to overwrite it another way."));
      const c = await connectAs("v4-refuse-overwrite");
      send(c, { type: "client_hello", features: ["pc_agent", "write_preview"] });
      sayAudio(c);
      const obs = await waitForMsg(c, (m) => m.type === "agent_request" && m.kind === "observe") as AgentRequest;
      send(c, { type: "agent_response", taskId: obs.taskId, requestId: obs.requestId, result: { platform: "linux" } });
      await waitForMsg(c, (m) => m.type === "assistant_text");
      expect(texts(c)).toEqual(["I couldn't prepare an append safely. No overwrite was allowed."]);
      expect(acts(c)).toEqual([]);
      expect(runLlmStep).toHaveBeenCalledTimes(3);
    });

    it("V4 hosted regression: a correction cannot write after the device withdraws write_preview", async () => {
      vi.mocked(transcribeAudio).mockResolvedValueOnce("Append read the report to notes.txt on my desktop.")
        .mockResolvedValueOnce("Actually, use revised.txt instead.");
      const { c, act } = await startNote("v4-withdraw-preview", ["pc_agent", "write_preview"], [appendPlan("append")]);
      send(c, { type: "agent_response", taskId: act.taskId, requestId: act.requestId, result: {
        ...challenge, needsConfirmation: { ...challenge.needsConfirmation, kind: "append", target: "~/Desktop/notes.txt" },
      } });
      await waitForMsg(c, (m) => m.type === "assistant_text");
      vi.mocked(runLlmStep).mockResolvedValue(llmText("I will try it without a preview."));
      send(c, { type: "client_hello", features: ["pc_agent"] });
      sayAudio(c);
      await vi.waitFor(() => expect(texts(c)).toHaveLength(2));
      expect(texts(c)[1]).toBe(messages.approvalDeclined);
      expect(acts(c)).toEqual([act]);
      expect(runLlmStep).toHaveBeenCalledTimes(2);
    });

    it("V4 hosted regression: withdrawing write_preview during the model retry prevents PC dispatch", async () => {
      vi.mocked(transcribeAudio).mockResolvedValueOnce("In Notes.txt on my desktop, add eggs.");
      let finishRetry: (value: ReturnType<typeof llmCalls>) => void = () => {};
      vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Add eggs? Say yes to confirm."))
        .mockImplementationOnce(() => new Promise((resolve) => { finishRetry = resolve; }));
      const c = await connectAs("v4-withdraw-during-retry");
      send(c, { type: "client_hello", features: ["pc_agent", "write_preview"] });
      sayAudio(c);
      await vi.waitFor(() => expect(runLlmStep).toHaveBeenCalledTimes(2));
      send(c, { type: "client_hello", features: ["pc_agent"] });
      await new Promise<void>((resolve) => { c.ws.once("pong", () => resolve()); c.ws.ping(); });
      finishRetry(llmCalls([{ id: "note-retry", name: "pc_task", args: { goal: "append eggs to notes.txt" } }]));
      await waitForMsg(c, (m) => m.type === "assistant_text");
      expect(texts(c)).toEqual([messages.approvalDeclined]);
      expect(c.received.some((m) => m.type === "agent_request")).toBe(false);
      expect(runLlmStep).toHaveBeenCalledTimes(2);
    });

    it.each(["Actually, append Read the report to revised dot text on my desktop instead.", "Yes, but use revised.txt instead."])(
      "V4 hosted regression: %s requires a fresh device preview and a later yes", async (correction) => {
        vi.mocked(transcribeAudio).mockResolvedValueOnce("Append read the report to notes.txt on my desktop.")
          .mockResolvedValueOnce(correction).mockResolvedValueOnce("yes");
        const { c, act } = await startNote("v4-fresh-destination", ["pc_agent", "write_preview"], [appendPlan("append")]);
        const preview = (path: string) => ({ ...challenge, needsConfirmation: { ...challenge.needsConfirmation, kind: "append", target: path, preview: { bytes: 15, excerpt: "read the report" } } });
        const respond = (request: AgentRequest, result: unknown) => send(c, { type: "agent_response", taskId: request.taskId, requestId: request.requestId, result });
        respond(act, preview("~/Desktop/notes.txt"));
        await waitForMsg(c, (m) => m.type === "assistant_text");
        vi.mocked(runLlmStep).mockResolvedValue(llmText("Say yes to confirm."));
        sayAudio(c);
        const newObservation = await waitForMsg(c, (m) => m.type === "agent_request" && m.kind === "observe" && m.taskId !== act.taskId) as AgentRequest;
        respond(newObservation, { platform: "linux" });
        await vi.waitFor(() => expect(acts(c)).toHaveLength(2));
        const replacement = acts(c)[1];
        expect(replacement.taskId).not.toBe(act.taskId);
        expect(replacement.action).toMatchObject({ name: "file_write", writePreview: true, args: { path: "~/Desktop/revised.txt", mode: "append", content: "read the report" } });
        expect(replacement.action?.confirmed).toBeUndefined();
        respond(replacement, preview("~/Desktop/revised.txt"));
        await vi.waitFor(() => expect(texts(c)).toHaveLength(2));
        expect(texts(c)[1]).toContain("~/Desktop/revised.txt");
        sayAudio(c);
        await vi.waitFor(() => expect(acts(c)).toHaveLength(3));
        const approved = acts(c)[2];
        expect(approved.taskId).toBe(replacement.taskId);
        expect(approved.action).toEqual({ ...replacement.action, confirmed: true });
        respond(approved, { ok: true, message: "Saved.", data: { writeVerified: true } });
        await vi.waitFor(() => expect(texts(c)).toHaveLength(3));
        expect(texts(c)[2]).toMatch(/verified/i);
        expect(texts(c)[2]).not.toContain(messages.appendReminderNotSet); // no reminder was asked for
        expect(acts(c).filter((request) => request.taskId === act.taskId)).toEqual([act]);
        expect(runLlmStep).toHaveBeenCalledTimes(2);
      });

    // Tool-safety review 2026-12-23 (docs/plans/2026-12-23-corrected-append-reminder.md): a corrected append of the combined
    // "add … and remind me …" request used to end with the write result alone, never mentioning the reminder it dropped.
    const combinedRequest = "Add a line saying read the report to notes.txt on my desktop and remind me in 21 minutes to review the agenda.";
    const correctedCombined = async (user: string, reminderFirst: boolean) => {
      vi.mocked(transcribeAudio).mockResolvedValueOnce(combinedRequest).mockResolvedValueOnce("Yes, but use revised.txt instead.").mockResolvedValueOnce("yes");
      const preview = (path: string) => ({ ...challenge, needsConfirmation: { ...challenge.needsConfirmation, kind: "append", target: path, preview: { bytes: 15, excerpt: "read the report" } } });
      let c: Client;
      let act: AgentRequest;
      if (reminderFirst) {
        deviceState.capabilities = ["set_reminder"];
        vi.mocked(runLlmStep)
          .mockResolvedValueOnce(llmCalls([{ id: "rem-1", name: "set_reminder", args: { text: "review the agenda", delayMinutes: 21 } },
            { id: "m1", name: "pc_task", args: { goal: "save a note" } }]))
          .mockResolvedValueOnce(appendPlan("append"));
        c = await connectAs(user);
        send(c, { type: "client_hello", features: ["pc_agent", "write_preview"] });
        sayAudio(c);
        const call = (await waitForMsg(c, (m) => m.type === "tool_call")) as ToolCallMsg;
        send(c, { type: "tool_result", callId: call.callId, result: { ok: true, message: "Set.", data: { reminderVerified: true } } });
        const obs = await waitForMsg(c, (m) => m.type === "agent_request" && m.kind === "observe") as AgentRequest;
        send(c, { type: "agent_response", taskId: obs.taskId, requestId: obs.requestId, result: { platform: "linux" } });
        act = await waitForMsg(c, (m) => m.type === "agent_request" && m.kind === "act") as AgentRequest;
      } else {
        ({ c, act } = await startNote(user, ["pc_agent", "write_preview"], [appendPlan("append")]));
      }
      const respond = (request: AgentRequest, result: unknown) => send(c, { type: "agent_response", taskId: request.taskId, requestId: request.requestId, result });
      respond(act, preview("~/Desktop/notes.txt"));
      await waitForMsg(c, (m) => m.type === "assistant_text");
      vi.mocked(runLlmStep).mockResolvedValue(llmText("Say yes to confirm."));
      sayAudio(c);
      const newObservation = await waitForMsg(c, (m) => m.type === "agent_request" && m.kind === "observe" && m.taskId !== act.taskId) as AgentRequest;
      respond(newObservation, { platform: "linux" });
      await vi.waitFor(() => expect(acts(c).filter((r) => r.taskId !== act.taskId)).toHaveLength(1));
      const replacement = acts(c).find((r) => r.taskId !== act.taskId)!;
      respond(replacement, preview("~/Desktop/revised.txt"));
      await vi.waitFor(() => expect(texts(c).length).toBeGreaterThanOrEqual(2));
      sayAudio(c);
      await vi.waitFor(() => expect(acts(c).filter((r) => r.taskId === replacement.taskId)).toHaveLength(2));
      respond(acts(c).filter((r) => r.taskId === replacement.taskId)[1], { ok: true, message: "Saved.", data: { writeVerified: true } });
      await vi.waitFor(() => expect(texts(c).at(-1)).toMatch(/verified/i));
      return texts(c).at(-1)!;
    };

    it("a corrected combined append tells the user the reminder was not set", async () => {
      const spoken = await correctedCombined("v4-corrected-reminder", false);
      expect(spoken).toContain(messages.appendReminderNotSet);
    });

    it("a corrected combined append does not claim the reminder is missing when it was already set this turn", async () => {
      const spoken = await correctedCombined("v4-corrected-reminder-set", true);
      expect(messages.appendReminderNotSet).toEqual(expect.any(String));
      expect(spoken).not.toContain(messages.appendReminderNotSet);
    });

    it("with the feature: asks aloud with target, size and excerpt; yes sends the confirmed write", async () => {
      vi.mocked(transcribeAudio).mockResolvedValueOnce("save a note").mockResolvedValueOnce("yes");
      const { c, act } = await startNote("v4b-yes", ["pc_agent", "write_preview"]);
      expect(act.action).toMatchObject({ name: "file_write", writePreview: true });
      expect(act.action?.confirmed).toBeUndefined();
      send(c, { type: "agent_response", taskId: act.taskId, requestId: act.requestId, result: challenge });
      await waitForMsg(c, (m) => m.type === "assistant_text");
      expect(texts(c)[0]).toContain("~/notes.txt");
      expect(texts(c)[0]).toContain("buy milk now");
      expect(texts(c)[0]).toMatch(/yes/i);
      vi.mocked(runLlmStep).mockResolvedValueOnce(llmCalls([{ id: "p2", name: "done", args: { summary: "Saved." } }])).mockResolvedValueOnce(llmText("Saved your note."));
      sayAudio(c);
      await vi.waitFor(() => expect(acts(c)).toHaveLength(2));
      const second = acts(c)[1];
      expect(second.action).toMatchObject({ name: "file_write", confirmed: true, writePreview: true, args: { path: "~/notes.txt", content: "buy milk now", mode: "create" } });
      send(c, { type: "agent_response", taskId: second.taskId, requestId: second.requestId, result: { ok: true, message: "Created.", data: { writeVerified: true } } });
      await vi.waitFor(() => expect(texts(c)).toContain("Saved your note."));
    });

    it("with the feature: anything but an exact yes sends no confirmed write", async () => {
      vi.mocked(transcribeAudio).mockResolvedValueOnce("save a note").mockResolvedValueOnce("yes but call it todo");
      const { c, act } = await startNote("v4b-no", ["pc_agent", "write_preview"]);
      send(c, { type: "agent_response", taskId: act.taskId, requestId: act.requestId, result: challenge });
      await waitForMsg(c, (m) => m.type === "assistant_text");
      vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Okay, I will use that name instead."));
      sayAudio(c);
      await vi.waitFor(() => expect(texts(c)).toContain("Okay, I will use that name instead."));
      expect(acts(c)).toHaveLength(1);
      expect(c.received.some((m) => m.type === "agent_status" && m.state === "ended" && m.ok === false)).toBe(true);
    });

    it("V4 hosted regression: a misheard short file approval cancels and asks for the original request", async () => {
      vi.mocked(transcribeAudio).mockResolvedValueOnce("save a note").mockResolvedValueOnce("Yaso.").mockResolvedValueOnce("yes");
      const { c, act } = await startNote("v4b-misheard", ["pc_agent", "write_preview"]);
      send(c, { type: "agent_response", taskId: act.taskId, requestId: act.requestId, result: challenge });
      await waitForMsg(c, (m) => m.type === "assistant_text");
      vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("What would you like me to do?"));
      sayAudio(c);
      await vi.waitFor(() => expect(texts(c)).toHaveLength(2));
      expect(texts(c)[1]).toBe("I couldn't understand the approval. Please ask for the file change again.");
      expect(runLlmStep).toHaveBeenCalledTimes(2);
      expect(acts(c)).toEqual([act]);
      sayAudio(c);
      await vi.waitFor(() => expect(texts(c)).toHaveLength(3));
      expect(acts(c)).toEqual([act]);
    });

    // Real hosted failure (Daily seed 43, 2026-12-23): the spoken yes was heard as "Yeah, so." The reply has a comma and two
    // words, so the single-word guard missed it, the main model answered "say yes to confirm" with nothing pending.
    it.each(["Yeah, so.", "Yeah so", "Ya, sew."])("V4 hosted regression: a misheard multi-word file approval (%s) cancels and asks for the original request", async (heard) => {
      vi.mocked(transcribeAudio).mockResolvedValueOnce("save a note").mockResolvedValueOnce(heard).mockResolvedValueOnce("yes");
      const { c, act } = await startNote("v4b-misheard-short", ["pc_agent", "write_preview"]);
      send(c, { type: "agent_response", taskId: act.taskId, requestId: act.requestId, result: challenge });
      await waitForMsg(c, (m) => m.type === "assistant_text");
      vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Please say yes to confirm."));
      sayAudio(c);
      await vi.waitFor(() => expect(texts(c)).toHaveLength(2));
      expect(texts(c)[1]).toBe("I couldn't understand the approval. Please ask for the file change again.");
      expect(runLlmStep).toHaveBeenCalledTimes(2);
      expect(acts(c)).toEqual([act]);
      sayAudio(c);
      await vi.waitFor(() => expect(texts(c)).toHaveLength(3));
      expect(acts(c)).toEqual([act]);
    });

    // Tool-safety review 2026-12-23: a short reply with a no-word is a decline, a short destructive request writes nothing, and
    // a longer reply is not swallowed by the guard.
    it("a short reply with a no-word during a file preview is declined, not 'ask again'", async () => {
      vi.mocked(transcribeAudio).mockResolvedValueOnce("save a note").mockResolvedValueOnce("no thanks please");
      const { c, act } = await startNote("v4b-short-no", ["pc_agent", "write_preview"]);
      send(c, { type: "agent_response", taskId: act.taskId, requestId: act.requestId, result: challenge });
      await waitForMsg(c, (m) => m.type === "assistant_text");
      sayAudio(c);
      await vi.waitFor(() => expect(texts(c)).toHaveLength(2));
      expect(texts(c)[1]).toBe(messages.approvalDeclined);
      expect(runLlmStep).toHaveBeenCalledTimes(2);
      expect(acts(c)).toEqual([act]);
    });

    it("a short destructive request during a file preview cancels it and writes nothing", async () => {
      vi.mocked(transcribeAudio).mockResolvedValueOnce("save a note").mockResolvedValueOnce("delete notes");
      const { c, act } = await startNote("v4b-short-delete", ["pc_agent", "write_preview"]);
      send(c, { type: "agent_response", taskId: act.taskId, requestId: act.requestId, result: challenge });
      await waitForMsg(c, (m) => m.type === "assistant_text");
      sayAudio(c);
      await vi.waitFor(() => expect(texts(c)).toHaveLength(2));
      expect(texts(c)[1]).toBe(messages.fileApprovalUnclear);
      expect(runLlmStep).toHaveBeenCalledTimes(2);
      expect(acts(c)).toEqual([act]);
      expect(c.received.some((m) => m.type === "agent_request" && m.kind === "act" && m.action?.confirmed === true)).toBe(false);
    });

    it("a longer non-yes reply during a file preview still reaches the model and never approves the write", async () => {
      vi.mocked(transcribeAudio).mockResolvedValueOnce("save a note").mockResolvedValueOnce("yes please save it now");
      const { c, act } = await startNote("v4b-long-reply", ["pc_agent", "write_preview"]);
      send(c, { type: "agent_response", taskId: act.taskId, requestId: act.requestId, result: challenge });
      await waitForMsg(c, (m) => m.type === "assistant_text");
      vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Okay."));
      sayAudio(c);
      await vi.waitFor(() => expect(texts(c)).toContain("Okay."));
      expect(runLlmStep).toHaveBeenCalledTimes(3);
      expect(acts(c)).toEqual([act]);
    });

    it("without the feature: the request carries no writePreview and a challenge is unverified_write, not a question", async () => {
      vi.mocked(transcribeAudio).mockResolvedValueOnce("save a note");
      const { c, act } = await startNote("v4b-old", ["pc_agent"]);
      expect(act.action).not.toHaveProperty("writePreview");
      send(c, { type: "agent_response", taskId: act.taskId, requestId: act.requestId, result: challenge });
      await waitForMsg(c, (m) => m.type === "assistant_text");
      expect(texts(c)).toEqual([messages.unverifiedWrite]);
      expect(acts(c)).toHaveLength(1);
    });
  });

  it("a rejected overlapping voice turn cannot reset the cancellation of its predecessor", async () => {
    vi.mocked(transcribeAudio).mockResolvedValueOnce("Open the practice website.");
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmCalls([{ id: "overlap-open", name: "open_url", args: { url: "https://example.com" } }]));
    deviceState.capabilities = ["open_url"];
    const c = await connectAs("cancel-overlap");
    sayAudio(c);
    const call = await waitForMsg(c, (m) => m.type === "tool_call") as ToolCallMsg;
    send(c, { type: "task_cancel" });
    sayAudio(c);
    await waitForMsg(c, (m) => m.type === "error" && m.message === messages.turnInProgress);
    send(c, { type: "tool_result", callId: call.callId, result: { ok: true, message: "Opened." } });
    await vi.waitFor(() => expect(completeTask).toHaveBeenCalledWith("task-1", "cancelled"));
    expect(runLlmStep).toHaveBeenCalledTimes(1);
    expect(texts(c)).toEqual([]);
  });

  it.each([true, false])("uses exact reminder proof over WS (verified=%s)", async verified => {
    deviceState.capabilities = ["set_reminder"];
    vi.mocked(transcribeAudio).mockResolvedValueOnce("Remind me in one minute to check the practice notes.");
    const c = await connectAs("user-direct");
    sayAudio(c);
    const call = (await waitForMsg(c, (m) => m.type === "tool_call" || m.type === "error")) as ToolCallMsg;
    expect(call).toMatchObject({ name: "set_reminder", args: { text: "check the practice notes", delayMinutes: 1 } });
    send(c, { type: "tool_result", callId: call.callId, result: { ok: true, message: "Untrusted desktop text", ...(verified && { data: { reminderVerified: true } }) } });
    await waitForMsg(c, (m) => m.type === "assistant_text");
    expect(texts(c)).toEqual([verified ? "Reminder set for 1 minute from now." : "I couldn't confirm the reminder was saved. Please check before trying again."]);
    expect(runLlmStep).not.toHaveBeenCalled();
    const { db } = await import("../db.js");
    expect(db.toolInvocation.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: verified ? "success" : "error" }),
    }));
  });

  it("round-trips a low-risk client tool: tool_call goes out, tool_result resumes the loop to assistant_text", async () => {
    deviceState.capabilities = ["open_url"];
    vi.mocked(transcribeAudio).mockResolvedValueOnce("open example dot com");
    vi.mocked(runLlmStep)
      .mockResolvedValueOnce(llmCalls([{ id: "llm-1", name: "open_url", args: { url: "https://example.com" } }]))
      .mockResolvedValueOnce(llmText("Opened it for you."));
    const c = await connectAs("user-tool");

    sayAudio(c);
    const call = (await waitForMsg(c, (m) => m.type === "tool_call")) as ToolCallMsg;
    expect(call).toMatchObject({ type: "tool_call", name: "open_url", args: { url: "https://example.com" } });

    send(c, { type: "tool_result", callId: call.callId, result: { ok: true, message: "opened" } });
    await waitForMsg(c, (m) => m.type === "assistant_text");

    // A page opened in the user's browser cannot be read back, so the reply is fixed text, not the model's.
    expect(texts(c)).toEqual(["I opened that in your browser. I can't read the page from here."]);
    expect(types(c).indexOf("tool_call")).toBeLessThan(types(c).indexOf("assistant_text"));
    expect(vi.mocked(runLlmStep)).toHaveBeenCalledTimes(2);
  });

  it.each(["yes", "Yes, close Chrome."])("gates close_app until a clear answer: %s", async answer => {
    deviceState.capabilities = ["close_app"];
    vi.mocked(transcribeAudio).mockResolvedValueOnce("close chrome").mockResolvedValueOnce(answer);
    vi.mocked(runLlmStep)
      .mockResolvedValueOnce(llmCalls([{ id: "llm-1", name: "close_app", args: { app: "chrome" } }]))
      .mockResolvedValueOnce(llmText("Chrome is closed."));
    const c = await connectAs("user-gate-yes");

    sayAudio(c);
    await waitForMsg(c, (m) => m.type === "assistant_text");
    expect(texts(c)).toEqual(["Close chrome? Say yes to confirm."]);
    expect(types(c)).not.toContain("tool_call");

    sayAudio(c);
    const call = (await waitForMsg(c, (m) => m.type === "tool_call")) as ToolCallMsg;
    expect(call).toMatchObject({ name: "close_app", args: { app: "chrome" } });

    send(c, { type: "tool_result", callId: call.callId, result: { ok: true, message: "closed" } });
    await waitForMsg(c, (m) => m.type === "assistant_text" && m.text === "Chrome is closed.");
    expect(types(c).filter((t) => t === "tool_call")).toHaveLength(1);
  });

  it.each(["yes", "Yes, close it.", "Yes, close Chrome."])("intercepts a late %j before model or device dispatch", async answer => {
    deviceState.capabilities = ["close_app"];
    vi.mocked(transcribeAudio).mockResolvedValueOnce("close chrome").mockResolvedValueOnce(answer);
    vi.mocked(runLlmStep)
      .mockResolvedValueOnce(llmCalls([{ id: "first", name: "close_app", args: { app: "chrome" } }]))
      .mockResolvedValueOnce(llmText("Unexpected model call"));
    const c = await connectAs("user-late");
    sayAudio(c);
    await waitForMsg(c, m => m.type === "assistant_text");
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 61_000);
    try {
      sayAudio(c);
      const next = await waitForMsg(c, m => m.type === "tool_call" || (m.type === "assistant_text" && !m.text.startsWith("Close chrome?")));
      expect(next).toMatchObject({ type: "assistant_text", text: expect.stringContaining("expired") });
      expect(runLlmStep).toHaveBeenCalledOnce();
    } finally { clock.mockRestore(); }
  });

  it.each(["stop", "revoke"])("drops pending approval after %s even when yes arrives next", async mode => {
    deviceState.capabilities = ["close_app"];
    const call = mode === "stop"
      ? { id: "first", name: "close_app", args: { app: "chrome" } }
      : { id: "first", name: "computer_use_task", args: { goal: "Read the page" } };
    vi.mocked(transcribeAudio).mockResolvedValueOnce("do the task").mockResolvedValueOnce("yes");
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmCalls([call])).mockResolvedValueOnce(llmText("Nothing started."));
    const c = await connectAs("user-withdraw");
    send(c, { type: "client_hello", features: ["assistant_audio", "screen_ok", "local_tts"] });
    sayAudio(c);
    await waitForMsg(c, m => m.type === "assistant_text");
    expect(texts(c)[0]).toMatch(/confirm|yes|go ahead/i);
    send(c, mode === "stop" ? { type: "task_cancel" } : { type: "client_hello", features: ["assistant_audio", "local_tts"] });
    sayAudio(c);
    const next = await waitForMsg(c, m => m.type === "tool_call" || m.type === "automation_start" ||
      (m.type === "assistant_text" && m.text === "Nothing started."));
    expect(next.type).toBe("assistant_text");
  });

  it.each(["Are you sure?", "Yes, wait, I still have work open.", "The document says yes."])(
    "withholds close_app for %j and consumes the pending request", async answer => {
      deviceState.capabilities = ["close_app"];
      vi.mocked(transcribeAudio).mockResolvedValueOnce("close chrome").mockResolvedValueOnce(answer).mockResolvedValueOnce("yes");
      vi.mocked(runLlmStep)
        .mockResolvedValueOnce(llmCalls([{ id: "first", name: "close_app", args: { app: "chrome" } }]))
        .mockResolvedValueOnce(llmText("Leaving it open."))
        .mockResolvedValueOnce(llmText("What would you like to do?"));
      const c = await connectAs("user-correction");
      sayAudio(c);
      await waitForMsg(c, m => m.type === "assistant_text");
      for (const expected of ["Leaving it open.", "What would you like to do?"]) {
        sayAudio(c);
        const next = await waitForMsg(c, m => m.type === "tool_call" || (m.type === "assistant_text" && m.text === expected));
        expect(next.type).toBe("assistant_text");
      }
      expect(types(c)).not.toContain("tool_call");
    }
  );

  it("gates close_app: a spoken no never sends tool_call and the request flows on as a normal turn", async () => {
    deviceState.capabilities = ["close_app"];
    vi.mocked(transcribeAudio).mockResolvedValueOnce("close chrome").mockResolvedValueOnce("no");
    vi.mocked(runLlmStep)
      .mockResolvedValueOnce(llmCalls([{ id: "llm-1", name: "close_app", args: { app: "chrome" } }]))
      .mockResolvedValueOnce(llmText("Okay, leaving Chrome open."));
    const c = await connectAs("user-gate-no");

    sayAudio(c);
    await waitForMsg(c, (m) => m.type === "assistant_text");
    sayAudio(c);
    await waitForMsg(c, (m) => m.type === "assistant_text" && m.text === "Okay, leaving Chrome open.");

    expect(types(c)).not.toContain("tool_call");
    expect(texts(c)).toEqual(["Close chrome? Say yes to confirm.", "Okay, leaving Chrome open."]);
  });

  it("ignores malformed, unknown-type and oversized frames without closing the socket, and the next turn still works", async () => {
    vi.mocked(transcribeAudio).mockResolvedValueOnce("still here");
    vi.mocked(runLlmStep).mockResolvedValueOnce(llmText("Yes, I am."));
    const c = await connectAs("user-garbage");

    c.ws.send("not json {");
    send(c, { type: "bogus_type" });
    // One base64 chunk over MAX_AUDIO_CHUNK_B64 (2 MiB): schema-rejected, so it is dropped.
    send(c, { type: "audio_chunk", data: "A".repeat(2 * 1024 * 1024 + 1) });
    sayAudio(c, ["valid-audio"]);
    await waitForMsg(c, (m) => m.type === "assistant_text");

    expect(c.closed).toBeUndefined();
    expect(c.received.some((m) => m.type === "error")).toBe(false);
    expect(vi.mocked(transcribeAudio)).toHaveBeenCalledTimes(1);
    expect(c.received.slice(1)).toEqual([
      { type: "transcript", text: "still here" },
      { type: "assistant_text", text: "Yes, I am." },
    ]);
  });

  it("closes a socket whose frame exceeds the transport payload limit, and the server keeps accepting connections", async () => {
    const c = await connectAs("user-huge");
    c.ws.send("A".repeat(17 * 1024 * 1024)); // above ws maxPayload (16 MiB + 64 KiB)
    await waitForClose(c);
    expect(c.closed?.code).toBe(1009);

    const next = await connectAs("user-after-huge");
    expect(next.received[0]).toEqual({ type: "auth_ok" });
  });

  it("rejects a second concurrent turn from the same user on another device with the turnInProgress error", async () => {
    let releaseFirst!: (value: unknown) => void;
    vi.mocked(transcribeAudio).mockResolvedValueOnce("first request");
    vi.mocked(runLlmStep).mockImplementationOnce(
      () => new Promise((resolve) => (releaseFirst = resolve)) as never
    );
    const first = await connectAs("user-busy", "dev-a");
    const second = await connectAs("user-busy", "dev-b");

    sayAudio(first);
    await vi.waitFor(() => {
      if (vi.mocked(runLlmStep).mock.calls.length !== 1) throw new Error("first turn not in the LLM step yet");
    });

    sayAudio(second);
    await waitForMsg(second, (m) => m.type === "error");
    expect(second.received.find((m) => m.type === "error")).toEqual({
      type: "error",
      code: "internal",
      message: messages.turnInProgress,
    });
    expect(vi.mocked(transcribeAudio)).toHaveBeenCalledTimes(1);

    releaseFirst(llmText("First answer."));
    await waitForMsg(first, (m) => m.type === "assistant_text");
    expect(texts(first)).toEqual(["First answer."]);
    expect(first.received.some((m) => m.type === "error")).toBe(false);
  });
});
