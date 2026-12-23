import { describe, it, expect } from "vitest";
import { ScriptedPlanner } from "./scriptedPlanner.js";
import type { ChatMessage } from "../llm.js";

// Plain browser commands run a fixed script: press the key in the window that has the keyboard, then report ONLY what the key
// press returned. No model is involved, so it cannot claim "scrolled" without doing it (found 2026-12-12).
describe("ScriptedPlanner", () => {
  const tool = (ok: boolean, message: string): ChatMessage => ({ role: "tool", tool_call_id: "script-1", content: JSON.stringify({ ok, message }) });

  it("first asks the device to press the keys in the Chrome window", async () => {
    const p = new ScriptedPlanner(["pagedown"], "Page Down");
    const d = await p.next([]);
    expect(d.kind).toBe("action");
    if (d.kind !== "action") return;
    expect(d.action.name).toBe("hotkey");
    expect(d.action.args).toEqual({ keys: ["pagedown"], window: "Google Chrome" });
  });

  it("reports success only when the device says the keys were pressed", async () => {
    const p = new ScriptedPlanner(["pagedown"], "Page Down");
    await p.next([]);
    const d = await p.next([tool(true, "Pressed pagedown.")]);
    expect(d.kind).toBe("action");
    if (d.kind !== "action") return;
    expect(d.action.name).toBe("done");
    expect(String(d.action.args.summary)).toMatch(/Page Down/);
  });

  it("reports the device's own refusal when the keys were not pressed (wrong window in front)", async () => {
    const p = new ScriptedPlanner(["pagedown"], "Page Down");
    await p.next([]);
    const d = await p.next([tool(false, 'The keyboard is in "something else", not "Google Chrome".')]);
    expect(d.kind).toBe("action");
    if (d.kind !== "action") return;
    expect(d.action.name).toBe("fail");
    expect(String(d.action.args.reason)).toMatch(/keyboard is in/);
  });
});
