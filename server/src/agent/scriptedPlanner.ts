import type { ChatMessage } from "../llm.js";
import type { Planner, PlannerDecision } from "./planner.js";
import type { AgentAction } from "./types.js";

// A planner with no model: it presses fixed keys in the Chrome window and then reports ONLY what the device returned. Used for
// plain browser commands ("scroll down", "next tab") so the bot cannot answer "done" without doing anything.
export class ScriptedPlanner implements Planner {
  private step = 0;

  constructor(private readonly keys: string[], private readonly label: string) {}

  async next(messages: ChatMessage[]): Promise<PlannerDecision> {
    if (this.step === 0) {
      this.step = 1;
      const args = { keys: this.keys, window: "Google Chrome" }; // the device's keyboard guard refuses if another window has the keyboard
      return action("script-1", { name: "hotkey", args });
    }
    const result = lastScriptResult(messages);
    return result?.ok === true
      ? action("script-2", { name: "done", args: { summary: `Pressed ${this.label} in your Chrome window.` } })
      : action("script-2", { name: "fail", args: { reason: result?.message || "I couldn't do that." } });
  }
}

export function scriptedAppend(write: AgentAction): Planner {
  let started = false;
  return {
    async next(messages) {
      if (started) {
        return lastScriptResult(messages)?.ok === true
          ? action("script-2", { name: "done", args: { summary: "The note change is verified." } })
          : action("script-2", { name: "fail", args: { reason: "I couldn't verify the note change." } });
      }
      started = true;
      return action("script-1", write);
    },
  };
}

function lastScriptResult(messages: ChatMessage[]): { ok?: boolean; message?: string } | undefined {
  const content = [...messages].reverse().find((message) => message.role === "tool")?.content;
  try {
    const result = JSON.parse(content ?? "{}");
    return { ok: result?.ok === true, message: typeof result?.message === "string" ? result.message : undefined };
  } catch {
    return undefined;
  }
}

function action(id: string, value: AgentAction): PlannerDecision {
  return {
    kind: "action",
    action: value,
    assistant: { role: "assistant", content: "", tool_calls: [{ id, type: "function", function: { name: value.name, arguments: JSON.stringify(value.args) } }] },
    toolCallId: id,
  };
}
