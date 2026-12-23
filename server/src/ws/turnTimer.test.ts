import { describe, it, expect } from "vitest";
import { TurnTimer } from "./turnTimer.js";

// Added 2026-12-12: replies were slow or silent and the server recorded nothing about where the time went.
describe("TurnTimer", () => {
  it("records each stage with its duration and the total", () => {
    let now = 1000;
    const t = new TurnTimer(() => now);
    const stt = t.start("stt");
    now += 1200;
    stt();
    const tool = t.start("tool:open_app");
    now += 12000;
    tool();
    expect(t.stages()).toEqual([
      { label: "stt", ms: 1200 },
      { label: "tool:open_app", ms: 12000 },
    ]);
    expect(t.totalMs()).toBe(13200);
  });

  it("numbers repeated stages so a loop is visible", () => {
    let now = 0;
    const t = new TurnTimer(() => now);
    for (let i = 0; i < 3; i++) { const end = t.start("llm"); now += 100; end(); }
    expect(t.stages().map((s) => s.label)).toEqual(["llm#1", "llm#2", "llm#3"]);
  });

  it("reports a stage that never ended as still running (a stuck stage)", () => {
    let now = 0;
    const t = new TurnTimer(() => now);
    t.start("tool:open_app"); // never ended
    now += 45000;
    expect(t.running()).toEqual([{ label: "tool:open_app", ms: 45000 }]);
    expect(t.format()).toMatch(/running: tool:open_app=45000ms/);
  });

  it("formats one log line with no user text in it", () => {
    let now = 0;
    const t = new TurnTimer(() => now);
    const e = t.start("stt"); now += 500; e();
    expect(t.format()).toBe("stt=500ms total=500ms");
  });
});
