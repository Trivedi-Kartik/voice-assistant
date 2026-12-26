import { db } from "../db.js";
import { TOOL_NAMES } from "../tools/toolNames.js";

const actionNames = new Set<string>([...TOOL_NAMES, "remember_preference", "pc_task", "computer_use_task"]);
const coarseActions = new Set(["pc_task", "computer_use_task"]);
const maxSteps = 12;

type Action = { name: string; ok: boolean | null };
type Outcome = "completed" | "partial" | "blocked" | "stopped" | "unknown";

function outcomeFor(status: string, actions: Action[], truncated: boolean): Outcome {
  if (status === "cancelled") return "stopped";
  if (status === "paused") return "blocked";
  if (status === "running" || truncated) return "unknown";
  const successful = actions.some(action => action.ok === true);
  const unsuccessful = actions.some(action => action.ok !== true);
  if (successful && (unsuccessful || status === "failed")) return "partial";
  return status === "completed" && successful ? "completed" : "unknown";
}

export async function listActivity(userId: string) {
  const rows = await db.task.findMany({
    where: { userId },
    orderBy: [{ startedAt: "desc" }, { id: "desc" }],
    take: 20,
    select: {
      id: true,
      startedAt: true,
      status: true,
      steps: {
        where: { kind: { in: ["tool_call", "server_tool", "automation"] }, toolName: { not: null } },
        orderBy: [{ stepIndex: "asc" }, { id: "asc" }],
        take: maxSteps + 1,
        select: { toolName: true, resultOk: true },
      },
    },
  });
  return rows.map(row => {
    const actions: Action[] = row.steps.slice(0, maxSteps).map(step => {
      const name = step.toolName && actionNames.has(step.toolName) ? step.toolName : "other";
      // These wrappers don't report each PC substep. Their success is not proof.
      const ok = (coarseActions.has(name) || name === "other") && step.resultOk !== false ? null : step.resultOk;
      return { name, ok };
    });
    const truncated = row.steps.length > maxSteps;
    // A finished turn without any action only needed words. Its own field, not a new outcome: installed apps refuse the
    // whole list when they meet an outcome they do not know.
    const answered = row.status === "completed" && actions.length === 0;
    return { id: row.id, startedAt: row.startedAt.toISOString(), outcome: outcomeFor(row.status, actions, truncated), answered, actions, truncated };
  });
}
