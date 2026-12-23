# server/src/automation

**Purpose:** The `computer_use_task` screenshot and action loop can coexist with `pc_task`. Each launch requires spoken approval. Stop releases observation and action waits and drops late model decisions.

## Files

| File | Responsibility |
|---|---|
| `runner.ts` | `AutomationRunner`: one in-flight task (lives on `Session.activeAutomation`). Loop of up to `MAX_STEPS = 15` within `TASK_TIMEOUT_MS` (3 min); waits for the client's screenshot (`OBSERVATION_TIMEOUT_MS` 45 s) and action result (`ACTION_RESULT_TIMEOUT_MS` 30 s); returns `done` or `needs_confirmation`; `abort("disconnected" or "unresponsive")`; writes one `AutomationStep` row per executed step |
| `vision.ts` | `decideNextAction()`: sends goal, history and screenshot to the vision model (`qwen/qwen3.8-27b`, same as `../vision.ts`), tolerant JSON parsing (code fences, stray text), no retry loop |

## How it fits

- Started and resumed only from `ws/session.ts` (`startAutomation`, `resumeAutomation`, `driveAutomation`), which also owns the spoken confirmations. The tool is defined in `../tools/toolDefinitions.ts` (`kind: "automation"`, `riskLevel: "high"`, so its start is itself confirmation-gated).
- WS messages: `automation_start`, `automation_action`, `automation_stop` (server to client) and `automation_observation`, `automation_action_result`, `automation_cancel` (client to server); types in `../protocol.ts`, validation in `../ws/clientMessage.ts`.
- Client side: `agent/src/main/automation/`.
- Flow docs: [computer-use-automation](../../../docs/flows/computer-use-automation.md), [tool-execution-and-confirmation](../../../docs/flows/tool-execution-and-confirmation.md).

## Invariants & gotchas

- **No unbounded waits.** The wall-clock cap is only checked between steps, so per-wait timeouts exist; without them a crashed device left `runTurn()` awaiting forever and held the per-user turn lock until restart. A step whose result never arrived is not recorded.
- **High-risk steps (`risk: "high"`) are never sent to the client until the user confirms by voice.** A proposed-but-unconfirmed step is not written to `automation_steps`; only executed steps are.
- **Each mid-task confirmation mints a fresh, self-contained tool_calls/tool history pair** (in `session.ts`), not an open call kept across turns; reusing the old call id produced an invalid message sequence (the same lesson as the single-shot confirmations).
- **Screenshots are never persisted** (not in `AutomationStep`, not in `ToolInvocation`). Keep it that way.
- Free vision models are weaker at precise click coordinates than purpose-built computer-use models; this is an accepted, disclosed trade-off that the risk gate compensates for.
- A user stop reports "Stopped by the user."; disconnect or unresponsive devices produce different summaries.

## When you change X, also change Y

| Change | Also change |
|---|---|
| `AutomationAction` shape or message types | `../protocol.ts` and `agent/src/shared/protocol.ts`, `../ws/clientMessage.ts`, client `agent/src/main/automation/` |
| Vision model constant | `../vision.ts` (kept on the same model by comment convention only) |
| Timeouts | client-side timeouts in `agent/src/main/automation/` (the two sides must agree) |
| Confirmation wording | `../tools/toolDefinitions.ts` prompt and `../i18n/confirmationPrompts.ts` / `messages.ts` in all 8 languages |

## Tests

`runner.test.ts`: `abort()` releases a run waiting for the first screenshot, timeouts when the device never answers, an unreported action is not recorded, and a user stop reports "Stopped by the user." (mocks `db`). Session-level gates are covered in `../ws/session.test.ts` ("state machine 2/3"). Run `npx vitest run src/automation` from `server/`.
