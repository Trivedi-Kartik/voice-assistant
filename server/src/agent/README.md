# server/src/agent

Each new PC runner starts without screenshot consent. Screen access off blocks capture. When enabled, the first screen action asks for approval for this task only.

**Purpose:** The server half of the Karvix 2 PC agent (`pc_task`): a planner/runner loop that decides one action per step, gates risky ones deterministically, and drives the user's desktop through a narrow device interface. Design: `../../../docs/PC_CONTROL_PLAN.md`.

PC file writes require a successful request-scoped result with `data.writeVerified === true`. Missing receipts, unreadable replies, contradictory confirmations and failed extra checks terminate with `unverified_write`. Only an explicit overwrite challenge can pause a write, plus (V4b) a create/append challenge with a preview when the client announced `write_preview` (`AgentRunnerOptions.writePreview`, set by `session.ts` from `client_hello`). The runner then marks every `file_write` request with `writePreview: true` (the handshake the desktop honours; an older server never sends it) and pauses for a spoken yes; kind and mode must agree, a second challenge after the confirmed call is `unverified_write`. Without the feature a create/append challenge stays `unverified_write`. Verified writes pass a fixed message to the planner and discard device metadata.

A failed `web_*` result with `data.code: browser_closed` ends the task. Initial calls in `toolLoop.ts` and resumed approvals in `ws/session.ts` speak the localized interruption message and end the turn. The user can check the prior action before asking again.

`desktopAppend.ts` recognizes standalone English desktop `.txt` append requests from the current transcript. With preview support, the runner permits append writes and file inspection for those requests. An incompatible action goes back to the planner for correction. A second incompatible action stops the turn. A recognized destination-only correction to the first pending append preserves the original bytes and opens a fresh task via `scriptedAppend` in `scriptedPlanner.ts`. Losing PC or preview capability prevents the corrected dispatch.

## Files

| File | Responsibility |
|---|---|
| `types.ts` | Shared kernel types: `Observation`, `ActionResult` (incl. `needsConfirmation`), `Expectation`, `AgentAction`, `AgentDevice` (observe/act/verify), `AgentOutcome` (done/failed/ask/confirm/cancelled), `AgentStatus` |
| `actions.ts` | Compact planner-facing schemas (`AGENT_ACTION_SCHEMAS`: file, open_app, clipboard, system, web, UI click/set_text, hotkey/type_text, screen look, ask_user/done/fail) and `toInternalAction()` mapping to internal names like `file_delete`. `VISION_CLICK_ENABLED` (env `VISION_CLICK_ENABLED=1`) is off by default |
| `planner.ts` | `Planner` interface and `GroqPlanner` (one function call per step via `runLlmStep`, default model). Recovers `tool_use_failed`/`output_parse_failed` text as a final answer or plain text |
| `providers.ts` | Optional personal planner model with fixed hosts (openai, anthropic, google, openrouter, together, mistral, deepseek, groq), redirects disabled, OpenAI-compatible and Anthropic adapters, user-safe errors and a 60 s timeout |
| `plannerSelection.ts` | `selectPlanner(userId)`: the user's own provider/model/key if all three are set, else Groq (their BYOK key or the shared one). Returns `usesOwnKey` for cap exemption |
| `runner.ts` | `AgentRunner`: the loop. `AGENT_LIMITS` (40 steps, 10 min, 4 consecutive failures, keep last 14 steps, observation 6000 chars). Pauses for ask/confirm across voice turns, resumes with the answer, supports cancel. Per-task screen consent; outbound web actions need a yes once private data was read |
| `safety.ts` | `classifyAction()` returns allow / confirm(prompt) / block. Never trusts model-reported risk. `isRiskyShortcut()` |
| `confirmPrompts.ts` | Deterministic spoken confirmation text per kind and language |
| `currency.ts` | `keepCurrency(reply, sources, userWords)`: when an answer repeats a number from its source with another currency, the source's currency is put back, only when source and answer each use one currency and every mention of the number is a price. Used for the task's result (`runner.ts`), never for questions, and the final reply (`toolLoop.ts`) |
| `writePreviewPrompts.ts` | V4b: spoken create/append approval in all 8 languages (target, size, capped excerpt). `safeExcerpt()` flattens to one line, strips control/bidi characters and quote marks, caps at 160 characters; an excerpt matching `SECRET_HINT` is withheld. The excerpt is untrusted text: never executed, not kept in runner state, not sent to the planner |
| `wsDevice.ts` | `WsAgentDevice`: `AgentDevice` over the session WebSocket (`agent_request` / `agent_response`), zod-validates responses, timeouts observe 15 s / act 90 s / verify 15 s, `abort()` on disconnect or cancel |

## How it fits

- Called from `ws/session.ts` `startAgent()` (when the `pc_task` tool is called): picks a planner, checks `checkAndConsumePcTask()` (`../rateLimit.ts`), builds `WsAgentDevice` + `AgentRunner`, and maps the outcome to a tool result. `toolLoop.ts` only offers `pc_task` when the client's `client_hello` includes `pc_agent`; older clients get `computer_use_task` (see [../automation/README.md](../automation/README.md)).
- The device side is `../../../agent/src/main/agent/` (`agentHost.ts` answers `agent_request`). It re-checks everything risky locally.
- Flow docs: [pc-task-agent](../../../docs/flows/pc-task-agent.md), [tool-execution-and-confirmation](../../../docs/flows/tool-execution-and-confirmation.md), [rate-limits-and-byok](../../../docs/flows/rate-limits-and-byok.md).

## Invariants & gotchas

- Rejected act or verify requests end the task with an uncertain outcome expressed as a failure. Cancellation takes precedence. Never let the planner replay a potentially completed write after a missing reply. Keep the lost-reply cases in agent.test.ts when changing transport error handling.

- **Token budget:** every planner call re-sends the schemas, and the shared free Groq key is capped at about 8K tokens/min. The first verbose version cost about 3,560 tokens per call (about 30 s of rate-limit waiting per step). Keep `actions.ts` small; related ops are grouped (`file.op`, `clipboard.op`).
- **`safety.ts` is deterministic and English-keyword based.** Risky element names (buy, send, delete, submit...) are matched on English words; localized UI element names are a known gap noted in the code. Typing into fields that look like passwords/PINs/card numbers is blocked outright.
- **`classifyAction` allows when `action.confirmed` is set.** Only the runner may set that, after a spoken yes.
- **Exfiltration guard:** once clipboard/file contents were read into a task, outbound actions (`OUTBOUND_ACTIONS` in `runner.ts`) need a yes.
- **No silent model fallback.** A failing user-chosen provider is reported to the user, never retried on Groq. Provider hosts are a fixed allowlist, never a user URL (SSRF).
- **Vision clicking is off** (measured: 1 of 3 answers landed inside the button). Only `look` is offered unless the env flag is set.
- **gpt-oss often ends a task with prose or a made-up tool** (`answer`); the planner treats rejected generations that carry a summary as `done` (measured in the eval, planner.ts comments).
- **Every wait has a timeout** in `wsDevice.ts` so a dead device cannot hold the per-user turn lock.
- `safety.ts` `isRiskyShortcut` mirrors `../../../agent/src/main/agent/guards.ts` by hand.

## When you change X, also change Y

| Change | Also change |
|---|---|
| An action in `actions.ts` / `AGENT_ACTION_NAMES` | `agent/src/main/agent/` (skills, desktop, agentHost), `safety.ts` if risky, `docs/PC_CONTROL_PLAN.md` |
| Wire shapes (`AgentActionWire`, `agent_request`) | `../protocol.ts` and `agent/src/shared/protocol.ts`, `../ws/clientMessage.ts` |
| `isRiskyShortcut` | `agent/src/main/agent/guards.ts` |
| Confirmation kinds / `confirmPrompts.ts` | all 8 languages; `ActionResult.needsConfirmation.kind` union in `types.ts` and `wsDevice.ts` |
| `providers.ts` allowlist | Settings UI in the agent, `../auth/routes.ts` `/me/planner-model` validation |
| The `pc_task` tool definition | `../tools/toolDefinitions.ts`, skill `add-tool` |

## Tests

`agent.test.ts` (runner with a simulated device: progress, ask/resume, spoken yes before delete, decline, safety, step/time budgets, cancel, screen consent, exfiltration rule), `providers.test.ts` (allowlist, OpenAI-compatible and Anthropic adapters, plain error reporting), `plannerSelection.test.ts` (mocks `db`). Run `npx vitest run src/agent` from `server/`. The real-planner eval lives in `../../../agent/eval/` and spends Groq quota (see CLAUDE.md).
