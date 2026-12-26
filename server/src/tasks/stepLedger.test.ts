import { describe, it, expect, vi, beforeEach } from "vitest";

// V4c-2 ledger. Only the database is replaced, by a small in-memory fake that APPLIES the where clause
// (userId and conversationId through the task, key, verified flag, age), so a missing scope shows up as a wrong match.
type Row = { taskId?: string; stepKey: string | null; stepVerified: boolean; createdAt: Date; task: { userId: string; conversationId: string }; toolName?: string };
const rows: Row[] = [];
let tick = 0; // strictly increasing "now" so ordering by createdAt is deterministic
let current = { userId: "", conversationId: "" };
vi.mock("../db.js", () => ({
  db: {
    taskStep: {
      findFirst: vi.fn(async ({ where, orderBy }: { where: { stepKey: string; stepVerified: boolean; createdAt: { gte: Date }; task: { userId: string; conversationId: string } }; orderBy?: unknown }) => {
        const hits = rows.filter(r =>
          r.stepKey === where.stepKey && r.stepVerified === where.stepVerified && r.createdAt >= where.createdAt.gte &&
          (where.task.userId === undefined || r.task.userId === where.task.userId) &&
          (where.task.conversationId === undefined || r.task.conversationId === where.task.conversationId));
        if (orderBy) hits.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return hits[0] ? { id: "row", createdAt: hits[0].createdAt, taskId: hits[0].taskId } : null;
      }),
      create: vi.fn(async ({ data }: { data: { taskId?: string; stepKey: string; stepVerified: boolean; toolName: string } }) => {
        rows.push({ taskId: data.taskId, stepKey: data.stepKey, stepVerified: data.stepVerified, createdAt: new Date(Date.now() + ++tick), task: { ...current }, toolName: data.toolName });
        return {};
      }),
    },
  },
}));

import { stepKeyFor, isVerifiedStepResult, findVerifiedStep, findUncertainStep, withStepLedger, ledgerDispatch } from "./stepLedger.js";
import type { AgentAction, AgentDevice, ActionResult } from "../agent/types.js";

const A = { userId: "alice", conversationId: "c1" };
const ctx = (who = A, taskId = "task-1") => ({ ...who, getTaskId: () => taskId });
const append = (path: string, content: string, extra: Record<string, unknown> = {}): AgentAction =>
  ({ name: "file_write", args: { path, content, mode: "append", ...extra } });
const verifiedWrite: ActionResult = { ok: true, message: "Appended to a.txt.", data: { writeVerified: true } };

function fakeDevice(result: ActionResult | Error) {
  const act = vi.fn(async (_a: AgentAction) => { if (result instanceof Error) throw result; return result; });
  const device: AgentDevice = { observe: vi.fn() as never, verify: vi.fn() as never, act };
  return { device, act };
}

beforeEach(() => { rows.length = 0; current = { ...A }; });

describe("stepKeyFor: when two steps are the same", () => {
  it("same file and same appended text is the same step, whatever else the planner changed", () => {
    const k = stepKeyFor("file_write", append("~/Notes/a.txt", "buy milk").args);
    expect(k).toBeTruthy();
    expect(stepKeyFor("file_write", { mode: "append", content: "  buy   milk \r\n", path: "~//Notes/a.txt", confirmed: true, expect: { x: 1 } })).toBe(k);
  });
  it("a different line, a different file or a different mode is a different step", () => {
    const k = stepKeyFor("file_write", append("~/a.txt", "buy milk").args);
    expect(stepKeyFor("file_write", append("~/a.txt", "buy bread").args)).not.toBe(k);
    expect(stepKeyFor("file_write", append("~/b.txt", "buy milk").args)).not.toBe(k);
    expect(stepKeyFor("file_write", { path: "~/a.txt", content: "buy milk", mode: "create" })).not.toBe(k);
  });
  it("reminders match on text and delay; tools with no workflow meaning have no key", () => {
    const k = stepKeyFor("set_reminder", { text: "Call Sam", delayMinutes: 10 });
    expect(stepKeyFor("set_reminder", { text: " call  sam ", delayMinutes: 10 })).toBe(k);
    expect(stepKeyFor("set_reminder", { text: "Call Sam", delayMinutes: 20 })).not.toBe(k);
    expect(stepKeyFor("open_app", { app: "chrome" })).toBeNull();
    expect(stepKeyFor("file_write", { path: "~/a.txt" })).toBeNull();
  });
  it("the key does not contain the note text", () => {
    expect(stepKeyFor("file_write", append("~/a.txt", "my secret plan").args)).not.toContain("secret");
    // Privacy (migration review 2026-12-20): a path can reveal a person's name or a folder like "medical", so it is digested too.
    const withPath = stepKeyFor("file_write", append("~/alice/medical/results.txt", "x1").args) ?? "";
    for (const leak of ["alice", "medical", "results", ".txt"]) expect(withPath).not.toContain(leak);
  });
});

describe("isVerifiedStepResult", () => {
  it("needs the device's own verified marker, not a plain ok", () => {
    expect(isVerifiedStepResult("file_write", verifiedWrite)).toBe(true);
    expect(isVerifiedStepResult("file_write", { ok: true, message: "x" })).toBe(false);
    expect(isVerifiedStepResult("file_write", { ok: true, message: "x", data: { writeVerified: "true" } })).toBe(false);
    expect(isVerifiedStepResult("file_write", { ok: false, message: "x", data: { writeVerified: true } })).toBe(false);
    expect(isVerifiedStepResult("set_reminder", { ok: true, message: "x", data: { reminderVerified: true } })).toBe(true);
    expect(isVerifiedStepResult("set_reminder", { ok: true, message: "x" })).toBe(false);
  });
});

describe("withStepLedger (PC agent file writes)", () => {
  it("records a verified append and refuses the identical step again without touching the device", async () => {
    const first = fakeDevice(verifiedWrite);
    await withStepLedger(first.device, ctx()).act(append("~/a.txt", "buy milk"));
    expect(first.act).toHaveBeenCalledTimes(1);
    const again = fakeDevice(verifiedWrite);
    const r = await withStepLedger(again.device, ctx()).act(append("~/a.txt", "  buy milk  ", { confirmed: true }));
    expect(again.act).not.toHaveBeenCalled();
    expect(r.ok).toBe(true);
    expect((r.data as { alreadyDone?: boolean }).alreadyDone).toBe(true);
    expect(rows.filter(x => x.stepVerified)).toHaveLength(1); // the skip leaves only a marker row, never a second verified step
  });
  it("a different line in the same file still runs", async () => {
    await withStepLedger(fakeDevice(verifiedWrite).device, ctx()).act(append("~/a.txt", "buy milk"));
    const next = fakeDevice(verifiedWrite);
    await withStepLedger(next.device, ctx()).act(append("~/a.txt", "buy bread"));
    expect(next.act).toHaveBeenCalledTimes(1);
  });
  it("an uncertain write (no verified marker, or a lost reply) is recorded as uncertain and never counts as done", async () => {
    await withStepLedger(fakeDevice({ ok: true, message: "ok" }).device, ctx()).act(append("~/a.txt", "buy milk"));
    await expect(withStepLedger(fakeDevice(new Error("lost")).device, ctx()).act(append("~/a.txt", "buy bread"))).rejects.toThrow("lost");
    expect(rows.map(r => r.stepVerified)).toEqual([false, false]);
    const key = stepKeyFor("file_write", append("~/a.txt", "buy milk").args)!;
    expect(await findVerifiedStep("alice", "c1", key)).toBe(false);
    expect(await findUncertainStep("alice", "c1", key)).toBe(true);
    const retry = fakeDevice(verifiedWrite); // the ledger never replays by itself and never blocks the user's own request
    await withStepLedger(retry.device, ctx()).act(append("~/a.txt", "buy milk"));
    expect(retry.act).toHaveBeenCalledTimes(1);
  });
  it("a write waiting for a confirmation records nothing", async () => {
    const r = fakeDevice({ ok: false, message: "exists", needsConfirmation: { prompt: "Replace?", kind: "overwrite", target: "~/a.txt" } });
    await withStepLedger(r.device, ctx()).act({ name: "file_write", args: { path: "~/a.txt", content: "x", mode: "overwrite" } });
    expect(rows).toHaveLength(0);
  });
  it("another user's identical verified step, and the same user in another conversation, never match", async () => {
    await withStepLedger(fakeDevice(verifiedWrite).device, ctx()).act(append("~/a.txt", "buy milk"));
    const key = stepKeyFor("file_write", append("~/a.txt", "buy milk").args)!;
    expect(await findVerifiedStep("alice", "c1", key)).toBe(true);
    expect(await findVerifiedStep("bob", "c1", key)).toBe(false);
    expect(await findVerifiedStep("alice", "c2", key)).toBe(false);
    current = { userId: "bob", conversationId: "c1" };
    const bob = fakeDevice(verifiedWrite);
    await withStepLedger(bob.device, ctx({ userId: "bob", conversationId: "c1" })).act(append("~/a.txt", "buy milk"));
    expect(bob.act).toHaveBeenCalledTimes(1);
  });
  it("a verified step older than an hour no longer blocks", async () => {
    await withStepLedger(fakeDevice(verifiedWrite).device, ctx()).act(append("~/a.txt", "buy milk"));
    rows[0].createdAt = new Date(Date.now() - 2 * 3600_000);
    const later = fakeDevice(verifiedWrite);
    await withStepLedger(later.device, ctx()).act(append("~/a.txt", "buy milk"));
    expect(later.act).toHaveBeenCalledTimes(1);
  });
  it("a ledger read failure does not block the write", async () => {
    const { db } = await import("../db.js");
    vi.mocked(db.taskStep.findFirst).mockRejectedValueOnce(new Error("db down"));
    const d = fakeDevice(verifiedWrite);
    await withStepLedger(d.device, ctx()).act(append("~/a.txt", "x"));
    expect(d.act).toHaveBeenCalledTimes(1);
  });
});

describe("ledgerDispatch (client tools)", () => {
  it("a verified reminder is not set twice; an unverified one is not remembered as done", async () => {
    const dispatch = vi.fn(async () => ({ ok: true, message: "set", data: { reminderVerified: true } }));
    const args = { text: "Call Sam", delayMinutes: 10 };
    await ledgerDispatch(dispatch, ctx())("1", "set_reminder", args);
    const again = await ledgerDispatch(dispatch, ctx())("2", "set_reminder", { ...args, text: "call sam" });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(again.ok).toBe(true);
    expect((again.data as { reminderVerified?: boolean }).reminderVerified).toBe(true);

    rows.length = 0;
    const unverified = vi.fn(async () => ({ ok: true, message: "set" }));
    await ledgerDispatch(unverified, ctx())("3", "set_reminder", args);
    await ledgerDispatch(unverified, ctx())("4", "set_reminder", args);
    expect(unverified).toHaveBeenCalledTimes(2);
  });
  it("other tools pass straight through", async () => {
    const dispatch = vi.fn(async () => ({ ok: true, message: "x" }));
    await ledgerDispatch(dispatch, ctx())("1", "open_app", { app: "chrome" });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(rows).toHaveLength(0);
  });

  describe("deliberate repeat (the owner can ask again)", () => {
    const run = async (taskId: string, action: AgentAction, who = A) => {
      current = { ...who };
      const d = fakeDevice(verifiedWrite);
      await withStepLedger(d.device, ctx(who, taskId)).act(action);
      return d;
    };
    it("tells the model the step was skipped and that the user can ask again", async () => {
      await run("t1", append("~/a.txt", "buy milk"));
      current = { ...A };
      const again = fakeDevice(verifiedWrite);
      const r = await withStepLedger(again.device, ctx(A, "t2")).act(append("~/a.txt", "buy milk"));
      expect(again.act).not.toHaveBeenCalled();
      expect(r.message).toMatch(/ask again/i);
    });
    it("asking again in a LATER request goes through once; the next identical repeat is refused again", async () => {
      await run("t1", append("~/a.txt", "buy milk"));
      expect((await run("t2", append("~/a.txt", "buy milk"))).act).not.toHaveBeenCalled(); // refused, user told
      expect((await run("t3", append("~/a.txt", "buy milk"))).act).toHaveBeenCalledTimes(1); // user asked again
      expect((await run("t4", append("~/a.txt", "buy milk"))).act).not.toHaveBeenCalled(); // not a standing permission
    });
    it("the model re-issuing the same step inside the SAME task cannot release it", async () => {
      await run("t1", append("~/a.txt", "buy milk"));
      expect((await run("t2", append("~/a.txt", "buy milk"))).act).not.toHaveBeenCalled();
      expect((await run("t2", append("~/a.txt", "buy milk"))).act).not.toHaveBeenCalled(); // same task as the refusal
    });
    it("another user's refusal never frees this user's repeat, and a different step is its own thing", async () => {
      const BOB = { userId: "bob", conversationId: "c9" };
      await run("t1", append("~/a.txt", "buy milk"));
      expect((await run("b1", append("~/a.txt", "buy milk"), BOB)).act).toHaveBeenCalledTimes(1);
      expect((await run("t2", append("~/a.txt", "buy milk"))).act).not.toHaveBeenCalled();
      expect((await run("b2", append("~/a.txt", "buy milk"), BOB)).act).not.toHaveBeenCalled();
      expect((await run("t3", append("~/a.txt", "buy bread"))).act).toHaveBeenCalledTimes(1);
      expect((await run("t4", append("~/a.txt", "buy milk"))).act).toHaveBeenCalledTimes(1); // alice asks again
    });
    it("applies to reminders too", async () => {
      const remind = { name: "set_reminder", args: { text: "call mom", delayMinutes: 5 } };
      const fn = vi.fn(async () => ({ ok: true, message: "ok", data: { reminderVerified: true } }));
      const turn = (taskId: string) => { current = { ...A }; return ledgerDispatch(fn, ctx(A, taskId))("1", remind.name, remind.args); };
      await turn("t1");
      const refused = await turn("t2");
      expect(fn).toHaveBeenCalledTimes(1);
      expect(refused.message).toMatch(/ask again/i);
      await turn("t3");
      expect(fn).toHaveBeenCalledTimes(2);
    });
  });

  describe("safety of the skip (security and tool-safety review 2026-12-20)", () => {
    const act = async (taskId: string, action: AgentAction, result: ActionResult = verifiedWrite) => {
      current = { ...A };
      const d = fakeDevice(result);
      const r = await withStepLedger(d.device, ctx(A, taskId)).act(action);
      return { d, r };
    };
    it("overwrite is never keyed or skipped", async () => {
      expect(stepKeyFor("file_write", { path: "~/a.txt", content: "x", mode: "overwrite" })).toBeNull();
      await act("t1", { name: "file_write", args: { path: "~/a.txt", content: "new text", mode: "overwrite" } });
      const { d } = await act("t2", { name: "file_write", args: { path: "~/a.txt", content: "new text", mode: "overwrite" } });
      expect(d.act).toHaveBeenCalledTimes(1);
    });
    it("a verified append is not 'already there' after the file was deleted or replaced in between", async () => {
      await act("t1", append("~/a.txt", "buy milk"));
      await act("t2", { name: "file_delete", args: { path: "~/a.txt" } }, { ok: true, message: "deleted" });
      const { d } = await act("t3", append("~/a.txt", "buy milk"));
      expect(d.act).toHaveBeenCalledTimes(1);
    });
    it("moving the file away and overwriting it also invalidate the earlier step", async () => {
      await act("t1", append("~/a.txt", "buy milk"));
      await act("t2", { name: "file_move", args: { from: "~/a.txt", to: "~/b.txt" } }, { ok: true, message: "moved" });
      expect((await act("t3", append("~/a.txt", "buy milk"))).d.act).toHaveBeenCalledTimes(1);
      await act("t4", { name: "file_write", args: { path: "~/a.txt", content: "fresh", mode: "overwrite" } });
      expect((await act("t5", append("~/a.txt", "buy milk"))).d.act).toHaveBeenCalledTimes(1);
    });
    it("a deleted other file does not invalidate this one", async () => {
      await act("t1", append("~/a.txt", "buy milk"));
      await act("t2", { name: "file_delete", args: { path: "~/other.txt" } }, { ok: true, message: "deleted" });
      expect((await act("t3", append("~/a.txt", "buy milk"))).d.act).not.toHaveBeenCalled();
    });
    it("a reminder that has already fired is not 'already set'", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        const fn = vi.fn(async () => ({ ok: true, message: "ok", data: { reminderVerified: true } }));
        const turn = (taskId: string) => { current = { ...A }; return ledgerDispatch(fn, ctx(A, taskId))("1", "set_reminder", { text: "stretch", delayMinutes: 10 }); };
        await turn("t1");
        vi.setSystemTime(Date.now() + 30 * 60_000); // it fired 20 minutes ago
        await turn("t2");
        expect(fn).toHaveBeenCalledTimes(2);
      } finally { vi.useRealTimers(); }
    });
    it("a reminder still pending is skipped", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        const fn = vi.fn(async () => ({ ok: true, message: "ok", data: { reminderVerified: true } }));
        const turn = (taskId: string) => { current = { ...A }; return ledgerDispatch(fn, ctx(A, taskId))("1", "set_reminder", { text: "stretch", delayMinutes: 10 }); };
        await turn("t1");
        vi.setSystemTime(Date.now() + 3 * 60_000);
        await turn("t2");
        expect(fn).toHaveBeenCalledTimes(1);
      } finally { vi.useRealTimers(); }
    });
    it("keys are keyed hashes: a different server secret gives a different key", () => {
      const before = process.env.JWT_SECRET;
      try {
        process.env.JWT_SECRET = "secret-one";
        const a = stepKeyFor("file_write", append("~/a.txt", "buy milk").args);
        process.env.JWT_SECRET = "secret-two";
        const b = stepKeyFor("file_write", append("~/a.txt", "buy milk").args);
        expect(a).not.toBeNull(); expect(a).not.toBe(b);
      } finally { process.env.JWT_SECRET = before; }
    });
    it("a backslash is not a slash on every platform, but a Windows drive path still normalises", () => {
      const k = (path: string) => stepKeyFor("file_write", append(path, "x1").args);
      expect(k("~/a\\b.txt")).not.toBe(k("~/a/b.txt"));
      expect(k("C:\\Users\\me\\a.txt")).toBe(k("C:/Users/me/a.txt"));
    });
  });
});
