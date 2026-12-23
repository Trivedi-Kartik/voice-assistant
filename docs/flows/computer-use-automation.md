# Flow: legacy computer-use automation (`computer_use_task`)

Permission routing and device guards checked against code on 2026-12-19. Other details date to 2026-12-12.

## Purpose
This loop sends a screenshot to a vision model, executes one action and repeats. The model labels the risk of each action. The separate PC agent also has file, web, system and accessibility skills. See `pc-task-agent.md`.

## When it is used vs `pc_task`
`server/src/toolLoop.ts` checks two independent features. Current clients advertise `assistant_audio` and add `screen_ok` only with a device grant. Without the grant the server omits `computer_use_task` and rejects any attempt to invoke it. The separate `pc_agent` beta flag adds `pc_task`, so both tools can coexist. Older clients that send no features retain the original spoken launch gate.

## Actors / files
Server: `server/src/automation/runner.ts` (`AutomationRunner`), `automation/vision.ts` (`decideNextAction`, model `qwen/qwen3.8-27b`), `ws/session.ts` (`startAutomation`, `resumeAutomation`, `driveAutomation`, `:607-642`), `AutomationStep` Prisma model.
Agent: `agent/src/main/automation/automationRunner.ts`, `tools/computerUse/{screenshotStep,inputSim,inputSim.win,inputSim.linux}.ts`, renderer `AutomationPanel.tsx`.

Launch and risky-step approvals each get a fresh 60 seconds. Expiry at a risky step ends the panel and discards the held action.

## Sequence
1. The device setting enables screen tasks across accounts on that OS profile. Enabling it alone never approves an individual task. Current clients deny access by default.
2. Every launch requires spoken approval for this task before `startAutomation`. Approval covers repeated screenshots during that task. Risky steps still pause separately.
3. `run("start")` sends `automation_start{taskId,goal}` and waits. The desktop shows the panel and checks local screen permission before capture and again before releasing the image. It returns `automation_observation{taskId,stepIndex,screenshot}` with a JPEG up to 1280 pixels wide.
4. `loop` (`runner.ts:132`): up to 15 steps (`:6`), 3 min wall clock (`:7`). `decideNextAction` returns `{type,x,y,text,key,risk,reasoning}`.
5. `done`/`failed` -> `automation_stop`, outcome summary. `risk:"high"` -> store `pendingAction`, return `needs_confirmation` (`:150-153`). Otherwise `executeAndRecord`: send `automation_action`, wait for `automation_action_result` (30 s), persist an `AutomationStep` row (executed steps only, never screenshot bytes, `:164-196`), wait for the next observation (45 s).
6. The device ignores stale task IDs and rechecks screen permission before dispatching input. It scales coordinates, calls `performAction`, emits `conversation:automationStep` and sends the result and a fresh screenshot. A stopped task's late frame or capture error is discarded. Revocation cannot recall previously dispatched input or uploaded images.
7. `needs_confirmation`: `driveAutomation` sets `pendingAutomationConfirm` and the spoken text `automationConfirmAction(description)`; the turn ends (`session.ts:635-639`, `:497-503`).
8. Next turn: `classifyConfirmation` yes -> `run("resume-confirmed")` executes the held action and continues; anything else -> `resume-cancelled` ends the whole task (`session.ts:512-536`, `runner.ts:113-116`). Another risky step can re-pause.
9. Stop cancels the whole turn, clears pending approvals, releases device waits and discards late vision decisions. Task-specific cancellation must match the active ID. Actions already sent may still complete.
10. Disconnect: `handleDisconnect` aborts the runner, releasing waiters so `runTurn` can free the user lock (`session.ts:266`, `runner.ts:68-75`). Wait timeouts do the same with `abortReason "unresponsive"` (`:79,89`).

## Message / data shapes
`automation_start`, `automation_action{action: AutomationAction}`, `automation_stop` (server->client); `automation_observation`, `automation_action_result`, `automation_cancel` (client->server). `AutomationAction{type: click|type|key|scroll|done|failed, x?, y?, text?, key?, risk: low|high, reasoning}`. `AutomationOutcome{done|needs_confirmation}`. Frame limit for a screenshot: 16 MB base64 (`ws/clientMessage.ts:12`).

## Failure modes
| Failure | Result |
|---|---|
| Capture fails or access is revoked at a device check | The active task sends `automation_cancel` and closes its panel |
| Model returns unparseable JSON | treated as `failed` "Couldn't understand the model's response" (`automation/vision.ts:64`) |
| Misclick | no recovery beyond the model seeing the next screenshot; this is why high-risk steps are confirmed |
| Step/time budget hit | spoken "Stopped after reaching the step limit" / "taking too long" |
| Wayland | action returns not-supported; task fails step |

## Invariants not to break
Require a fresh spoken yes for every action marked high risk. Keep the local screen checks even when the server has already approved the task. Never reuse an open tool call across turns. Log only executed steps and keep screenshot bytes out of persisted steps.

## Where to change what
Prompt/model: `automation/vision.ts`. Budgets: `automation/runner.ts:6-11`. Input simulation per OS: `inputSim.*.ts`. Removing the legacy path entirely would touch `schemas.ts` (`AUTOMATION_TOOL_SCHEMAS`), `toolLoop.ts:105`, `session.ts` automation members, protocol `automation_*` messages in both packages, and `i18n` prompt entries.

## Tests
`server/src/automation/runner.test.ts` and `toolLoop.test.ts` cover server behavior. `agent/test/pcAgentBeta.test.js` and `agent/test/screenPrivacy.test.js` exercise client defaults, capture and action guards, and late frames using synthetic input and images. Real OS input remains unverified here.
