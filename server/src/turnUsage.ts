import { AsyncLocalStorage } from "node:async_hooks";

export interface TurnUsage {
  tokensIn: number;
  tokensOut: number;
  sttSeconds: number;
  turnCount: number;
}

// Only counters travel through nested planner calls. The session owns the user ID.
const turns = new AsyncLocalStorage<TurnUsage>();

export async function collectTurnUsage(work: () => Promise<void>, report: (delta: TurnUsage) => void): Promise<void> {
  const delta = { tokensIn: 0, tokensOut: 0, sttSeconds: 0, turnCount: 0 };
  try {
    await turns.run(delta, work);
  } finally {
    // Snapshot before any detached work can mutate a finished turn.
    if (Object.values(delta).some(Boolean)) report({ ...delta });
  }
}

function add(current: number, value: unknown): number {
  // PostgreSQL integer counters. Ignore malformed provider fields individually.
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 2_147_483_647 - current
    ? current + value : current;
}

export function addGroqTokens(usage: unknown): void {
  const delta = turns.getStore();
  if (!delta || !usage || typeof usage !== "object") return;
  if ("prompt_tokens" in usage) delta.tokensIn = add(delta.tokensIn, usage.prompt_tokens);
  if ("completion_tokens" in usage) delta.tokensOut = add(delta.tokensOut, usage.completion_tokens);
}

export function addGroqSeconds(duration: unknown): void {
  const delta = turns.getStore();
  if (delta && typeof duration === "number") delta.sttSeconds = add(delta.sttSeconds, Math.ceil(duration));
}

export function markTurnComplete(): void {
  const delta = turns.getStore();
  if (delta) delta.turnCount = 1;
}
