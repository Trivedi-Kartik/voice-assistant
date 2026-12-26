import { describe, it, expect, vi, beforeEach } from "vitest";

// Outcome rules for recent Activity. Only the database is replaced; the rules under test are real.
vi.mock("../db.js", () => ({ db: { task: { findMany: vi.fn() } } }));

import { db } from "../db.js";
import { listActivity } from "./activity.js";

const startedAt = new Date("2026-12-20T10:00:00Z");
type Step = { toolName: string; resultOk: boolean | null };
const task = (status: string, steps: Step[]) => ({ id: "t", startedAt, status, steps });
const ok = (toolName: string): Step => ({ toolName, resultOk: true });
const bad = (toolName: string): Step => ({ toolName, resultOk: false });

async function outcome(status: string, steps: Step[]) {
  vi.mocked(db.task.findMany).mockResolvedValueOnce([task(status, steps)] as never);
  return (await listActivity("u"))[0];
}

beforeEach(() => vi.mocked(db.task.findMany).mockReset());

describe("Activity outcome rules", () => {
  it("a running turn is unknown even with a recorded success", async () => {
    expect((await outcome("running", [ok("set_reminder")])).outcome).toBe("unknown");
  });
  it("only failures is unknown, not completed or partial", async () => {
    expect((await outcome("failed", [bad("open_app")])).outcome).toBe("unknown");
    expect((await outcome("completed", [bad("open_app")])).outcome).toBe("unknown");
  });
  it("a success next to a failure is partial, also when the turn is marked failed", async () => {
    expect((await outcome("completed", [ok("set_reminder"), bad("open_app")])).outcome).toBe("partial");
    expect((await outcome("failed", [ok("set_reminder")])).outcome).toBe("partial");
  });
  it("a real success next to a PC wrapper with no proof is partial", async () => {
    const result = await outcome("completed", [ok("set_reminder"), ok("pc_task")]);
    expect(result.outcome).toBe("partial");
    expect(result.actions).toEqual([{ name: "set_reminder", ok: true }, { name: "pc_task", ok: null }]);
  });
  it("a failed PC wrapper is still shown as a reported failure", async () => {
    expect((await outcome("completed", [ok("open_app"), bad("pc_task")])).actions[1]).toEqual({ name: "pc_task", ok: false });
  });
  it("unknown tool names are replaced with other and carry no result", async () => {
    const result = await outcome("completed", [ok("rm -rf /")]);
    expect(result.actions).toEqual([{ name: "other", ok: null }]);
    expect(result.outcome).toBe("unknown");
  });
  it("a finished turn that needed no action is answered, and older apps still get an outcome they accept", async () => {
    expect(await outcome("completed", [])).toMatchObject({ outcome: "unknown", answered: true, actions: [] });
  });
  it("nothing else is ever answered", async () => {
    for (const status of ["running", "failed", "paused", "cancelled"]) expect((await outcome(status, [])).answered, status).toBe(false);
    for (const step of [ok("set_reminder"), bad("open_app"), ok("pc_task"), ok("made_up")]) {
      expect((await outcome("completed", [step])).answered, step.toolName).toBe(false);
    }
  });
  it("cancelled and paused win over recorded steps", async () => {
    expect((await outcome("cancelled", [ok("open_app")])).outcome).toBe("stopped");
    expect((await outcome("paused", [ok("open_app")])).outcome).toBe("blocked");
  });
});
