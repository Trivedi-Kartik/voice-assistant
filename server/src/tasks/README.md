# server/src/tasks

**Purpose:** A lean audit trail of what each voice turn did: one `Task` per `runTurn()` and one `TaskStep` per loop iteration. It only records; nothing branches on it.

## Files

| File | Responsibility |
|---|---|
| `activity.ts` | `listActivity(userId)`: read-only summary of the 20 newest turns for `GET /auth/me/activity`. Only action steps (`tool_call`, `server_tool`, `automation`) with allowlisted names, at most 12 each; outcome is completed, partial, blocked, stopped or unknown. `pc_task`/`computer_use_task`/unrecognised names never count as proof of success. Transcript, messages, paths and ids are not selected. |
| `taskStore.ts` | `createTask(userId, deviceId, conversationId, goal?)`, `appendTaskStep(taskId, stepIndex, step)`, `completeTask(taskId, status)`; types `TaskStatus` (`completed`, `paused`, `failed`, `cancelled`) and `TaskStepKind` (`tool_call`, `server_tool`, `automation`, `confirmation_gate`, `assistant_text`) |
| `stepLedger.ts` | V4c-2 retry ledger over `task_steps` rows of kind `workflow_step` (`step_key`, `step_verified`). `stepKeyFor` (kind + normalised target + digest of normalised text, never an argument hash), `findVerifiedStep`/`findUncertainStep` (always scoped by `task.userId` and `task.conversationId`, 1 h window), `withStepLedger(device, ctx)` wraps the PC agent device (identical verified `file_write` answered "already done"), `ledgerDispatch` wraps client tool dispatch (`set_reminder`). Verified = device marker `writeVerified` / `reminderVerified`; anything else is recorded uncertain and never replayed or counted as done. |

## How it fits

- Called only from `ws/session.ts` (`createTask` at turn start, `completeTask` at the end, on pause for confirmations, and `failed` on disconnect). `toolLoop.ts` records steps through its `recordTaskStep` dep and imports only the `TaskStepKind` type.
- Tables `tasks` and `task_steps` (cascade-delete with the user, conversation and device). Full per-call detail is in `tool_invocations` and `automation_steps`; task steps deliberately store only shape and a result message.
- Related: [tool-execution-and-confirmation](../../../docs/flows/tool-execution-and-confirmation.md), [voice-turn](../../../docs/flows/voice-turn.md).

## Invariants & gotchas

- **Fire-and-forget.** Every call is `.catch`-logged by the caller; a write failure must never affect the live turn. Keep it that way for new call sites.
- A paused turn (waiting for a spoken yes) completes its `Task` as `paused`; the resolving turn is a new `Task`.
- If the socket closes before `completeTask`, `handleDisconnect` marks the in-flight task `failed`, otherwise rows would stay `running` forever.
- `goal` is just the transcript, best effort; do not rely on it.
- Tasks here map 1:1 to turns. A separate PC-agent task id (`pc_task`, `agent_status.taskId`) is not this table's id (unverified that they are fully unrelated; the runner creates its own uuid).

- **Activity is a reader, not a recorder.** It trusts nothing it cannot verify: a recorded success is labelled "reported", wrapper tasks carry no result, a turn of only failures is `unknown`, a completed turn with no action is `unknown` plus `answered: true` (a new outcome value would break the list in installed apps), and `where: { userId }` must stay (mutation-checked against a real database).

## When you change X, also change Y

- A new tool name or task status: `activity.ts` (allowlist, outcome rules), `agent/src/shared/activity.ts` (response schema) and the action labels in `agent/src/renderer/i18n/activityCopy.ts` for all eight languages.
- A new `TaskStepKind` or `TaskStatus`: the comment/union in `prisma/schema.prisma`, `toolLoop.ts` callers, and `../ws/session.test.ts` ("task recording" tests).

## Tests

Activity: `activity.test.ts` (outcome table, mocked database), the route case in `../auth/routes.test.ts`, and `npm run activity:real-db` from `server/` (disposable pgvector Postgres, real migrations, two accounts; needs Docker). Recording is covered through `../ws/session.test.ts` ("Phase 1 slice 2: task recording", "slice 4: cancellation and disconnect cleanup"). No direct test file. Run `npx vitest run src/ws/session.test.ts` from `server/`.
