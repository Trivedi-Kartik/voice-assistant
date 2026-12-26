import { createHmac, createHash } from "node:crypto";
import { db } from "../db.js";
import type { AgentAction, AgentDevice, ActionResult } from "../agent/types.js";
import type { ToolResult } from "../protocol.js";
import { appendTaskStep } from "./taskStore.js";

// V4c-2 durable retry safety. A per (user, conversation) ledger of workflow steps, kept as `task_steps` rows of kind
// "workflow_step" (see prisma schema: step_key, step_verified). A step counts as DONE only when the device itself
// said so (writeVerified / reminderVerified). Anything else is recorded as UNCERTAIN: it is never treated as done
// and never replayed by this module; only the user's own new request can run it again.
//
// Two steps are "the same" when they have the same kind, the same normalised target and the same normalised text:
//   append "buy milk" to ~/a.txt  ==  append "  buy   milk " to ~//a.txt          (same step)
//   append "buy bread" to ~/a.txt, append "buy milk" to ~/b.txt, create "buy milk" in ~/a.txt  (all different)
// The key is NOT a hash of the arguments: planner-only fields (confirmed, expect, key order) never change it.
// Only the note text is digested, so the stored key never holds what the user wrote.

const WINDOW_MS = 60 * 60 * 1000; // same lifetime as the conversation history buffer in Redis

const normText = (s: string) =>
  s.normalize("NFC").replace(/\r\n?/g, "\n").split("\n").map(l => l.replace(/[ \t]+/g, " ").trim()).join("\n").trim();
// A backslash is a separator only in a Windows-style path (C:\\... or ~\\...); on Linux `a\\b.txt` is a different file.
const normPath = (s: string) => {
  const t = s.trim();
  const win = /^(?:[A-Za-z]:[\\/]|~\\)/.test(t);
  return (win ? t.replace(/\\/g, "/") : t).replace(/\/{2,}/g, "/").replace(/\/+$/, "");
};
// Keyed hash: equality inside the ledger is all that is needed, and a short note or a common path cannot be confirmed
// by guessing and hashing by anyone who can read the database (security review 2026-12-20).
const digest = (s: string) =>
  createHmac("sha256", createHash("sha256").update(`stepLedger:${process.env.JWT_SECRET || "karvix-ledger-dev"}`).digest()).update(s).digest("hex").slice(0, 32);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

export function stepKeyFor(toolName: string, args: unknown): string | null {
  const a = obj(args);
  if (toolName === "file_write") {
    const { path, content, mode } = a;
    if (typeof path !== "string" || typeof content !== "string" || !path.trim() || !normText(content)) return null;
    if (mode !== "append" && mode !== "create") return null; // overwrite is never skipped: the file may have changed since
    return `file_write|${mode}|${digest(normPath(path))}|${digest(normText(content))}`;
  }
  if (toolName === "set_reminder") {
    const { text, delayMinutes } = a;
    if (typeof text !== "string" || !normText(text) || typeof delayMinutes !== "number") return null;
    return `set_reminder|${delayMinutes}|${digest(normText(text).toLowerCase())}`;
  }
  return null;
}

export function isVerifiedStepResult(toolName: string, result: { ok: boolean; message?: string; data?: unknown }): boolean {
  if (!result.ok) return false;
  const data = obj(result.data);
  if (toolName === "file_write") return data.writeVerified === true;
  if (toolName === "set_reminder") return data.reminderVerified === true;
  return false;
}

async function find(userId: string, conversationId: string, stepKey: string, stepVerified: boolean): Promise<boolean> {
  const row = await db.taskStep.findFirst({
    where: { stepKey, stepVerified, createdAt: { gte: new Date(Date.now() - WINDOW_MS) }, task: { userId, conversationId } },
    select: { id: true },
  });
  return row !== null;
}
export const findVerifiedStep = (userId: string, conversationId: string, stepKey: string) => find(userId, conversationId, stepKey, true);
export const findUncertainStep = (userId: string, conversationId: string, stepKey: string) => find(userId, conversationId, stepKey, false);

export interface LedgerCtx {
  userId: string;
  conversationId: string;
  getTaskId: () => string | undefined; // the turn's Task row; without one nothing is recorded
}

let stepCounter = 0;
async function record(ctx: LedgerCtx, toolName: string, stepKey: string, verified: boolean, message: string) {
  const taskId = ctx.getTaskId();
  if (!taskId) return;
  // Ledger rows never fail a live turn. stepIndex is only an ordering hint (1000+ keeps clear of the loop's own steps).
  await appendTaskStep(taskId, 1000 + (stepCounter++ % 100000), {
    kind: "workflow_step", toolName, resultOk: verified, resultMessage: message, stepKey, stepVerified: verified,
  }).catch(err => console.error("[stepLedger] record failed", err));
}
async function newest(userId: string, conversationId: string, stepKey: string, stepVerified: boolean): Promise<{ createdAt: Date; taskId: string | null } | null> {
  const row = await db.taskStep.findFirst({
    where: { stepKey, stepVerified, createdAt: { gte: new Date(Date.now() - WINDOW_MS) }, task: { userId, conversationId } },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true, taskId: true },
  });
  return row ? { createdAt: row.createdAt, taskId: row.taskId ?? null } : null;
}

// An identical verified step is skipped and the user is told. It is NOT skipped when:
//  - the file was deleted, moved or overwritten after it (a "touched" marker is newer), or the reminder's delay has elapsed
//    (it already fired), because then "already there" would be false;
//  - the user asked for the very same thing again in a LATER request after being told (a marker from an earlier task is
//    newer than the verified step). The repeat goes through once and writes a new verified step, so it is no standing
//    permission. A marker from the SAME task never counts: the model re-issuing a step cannot release it.
// Language-independent on purpose: no guessing "again" in eight languages.
async function alreadyDone(ctx: LedgerCtx, toolName: string, key: string): Promise<boolean> {
  try {
    const verified = await newest(ctx.userId, ctx.conversationId, key, true);
    if (!verified) return false;
    const parts = key.split("|");
    if (parts[0] === "file_write") {
      const touched = await newest(ctx.userId, ctx.conversationId, `touched|${parts[2]}`, false);
      if (touched && touched.createdAt > verified.createdAt) return false;
    }
    if (parts[0] === "set_reminder") {
      const delay = Number(parts[1]);
      if (!(delay >= 0) || verified.createdAt.getTime() + delay * 60_000 <= Date.now()) return false;
    }
    const skipped = await newest(ctx.userId, ctx.conversationId, `refused|${key}`, false);
    if (skipped && skipped.createdAt > verified.createdAt && skipped.taskId !== (ctx.getTaskId() ?? null)) return false;
    await record(ctx, toolName, `refused|${key}`, false, "Skipped: an identical step was already verified.");
    return true;
  } catch (err) {
    console.error("[stepLedger] lookup failed", err);
    return false;
  }
}

// Paths a state-changing action touches: delete, move, overwrite. Any earlier verified step on them is no longer true.
function touchedTags(a: AgentAction): string[] {
  const x = obj(a.args);
  const changes = a.name === "file_delete" || a.name === "file_move" || (a.name === "file_write" && x.mode === "overwrite");
  if (!changes) return [];
  return ["path", "from", "to"].map(k => x[k]).filter((v): v is string => typeof v === "string" && v.trim() !== "").map(v => digest(normPath(v)));
}
const markTouched = (ctx: LedgerCtx, a: AgentAction) =>
  Promise.all(touchedTags(a).map(tag => record(ctx, a.name, `touched|${tag}`, false, "Path changed.")));

// Wraps the PC agent's device: an identical verified file write is answered "already done" (and counts as verified for
// the runner) instead of touching the file again. The runner and its approval logic are untouched.
export function withStepLedger(device: AgentDevice, ctx: LedgerCtx): AgentDevice {
  return {
    observe: () => device.observe(),
    verify: (e) => device.verify(e),
    async act(action: AgentAction): Promise<ActionResult> {
      const key = stepKeyFor(action.name, action.args);
      if (!key) {
        if (touchedTags(action).length === 0) return device.act(action);
        try {
          const changed = await device.act(action);
          if (!changed.needsConfirmation) await markTouched(ctx, action);
          return changed;
        } catch (err) {
          await markTouched(ctx, action); // a lost reply may still have changed the file
          throw err;
        }
      }
      if (await alreadyDone(ctx, action.name, key)) {
        return { ok: true, message: "That exact change was already made and verified, so I did not repeat it. If the user wants it again, they can ask again.", data: { writeVerified: true, alreadyDone: true } };
      }
      let result: ActionResult;
      try {
        result = await device.act(action);
      } catch (err) {
        await record(ctx, action.name, key, false, "No reply from the computer; the change is uncertain.");
        throw err;
      }
      if (!result.needsConfirmation) {
        const verified = (action.args.requireExisting !== true || action.confirmed === true) && isVerifiedStepResult(action.name, result);
        await record(ctx, action.name, key, verified, verified ? "Verified." : "Not verified; uncertain.");
      }
      return result;
    },
  };
}

// Same idea for client tools dispatched by the tool loop (set_reminder).
export function ledgerDispatch(
  dispatch: (callId: string, name: string, args: unknown) => Promise<ToolResult>,
  ctx: LedgerCtx,
): (callId: string, name: string, args: unknown) => Promise<ToolResult> {
  return async (callId, name, args) => {
    const key = stepKeyFor(name, args);
    if (!key) return dispatch(callId, name, args);
    if (await alreadyDone(ctx, name, key)) {
      return { ok: true, message: "That reminder is already set. If the user wants a second one, they can ask again.", data: { reminderVerified: true, alreadyDone: true } };
    }
    const result = await dispatch(callId, name, args);
    const verified = isVerifiedStepResult(name, result);
    await record(ctx, name, key, verified, verified ? "Verified." : "Not verified; uncertain.");
    return result;
  };
}
