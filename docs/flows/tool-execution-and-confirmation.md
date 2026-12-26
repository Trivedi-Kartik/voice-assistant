# Flow: tool execution and spoken confirmation

Verified against code on 2026-12-12.

## Purpose
How the LLM's tool calls become real actions on the user's PC, which tools exist, how risky ones pause for a spoken yes, and how a device ends up being offered only the tools it can run.

## Tool kinds (single list: `server/src/tools/toolDefinitions.ts`)
`ToolKind = client | server | automation | agent` (`toolDefinitions.ts:14`). 12 definitions:

| id | kind | riskLevel | confirmation prompt | executes |
|---|---|---|---|---|
| `open_app` | client | low | no | agent `tools/openApp.ts` |
| `close_app` | client | medium | yes (`:63`) | `closeApp.ts` |
| `web_search`, `open_url` | client | low | no | open a browser tab only |
| `control_media` | client | low | no | Windows-only |
| `set_reminder` | client | low | no | `setReminder.ts` + `reminders/` |
| `read_clipboard` | client | medium | yes (`:146`) | `readClipboard.ts` |
| `take_screenshot_and_describe` | client | medium | yes (`:161`) | screenshot -> `POST /vision/describe` |
| `add_custom_app` | client | medium | yes (`:177`) | native picker, 90 s timeout |
| `remember_preference` | server | low | no | in-process (`session.ts:695`) |
| `computer_use_task` | automation | high | yes (`:222`) | legacy sub-loop (`computer-use-automation.md`) |
| `pc_task` | agent | low (per-step gates instead) | no | `AgentRunner` (`pc-task-agent.md`) |

A tool is confirmation-gated iff it has a `confirmationPrompt` (`schemas.ts:73-75`); `riskLevel` itself is metadata. The agent-side `riskLevel` in `agent/src/main/tools/types.ts:11` is inert (not read by `dispatchToolCall`).

## Actors / files
`server/src/tools/{toolNames,toolDefinitions,schemas}.ts`, `server/src/toolLoop.ts`, `server/src/ws/session.ts`, `server/src/i18n/{confirmation,confirmationPrompts,messages}.ts`; agent `src/main/tools/index.ts` (+ one file per tool), `src/main/deviceCapabilities.ts`, `src/main/index.ts`, `src/shared/toolContract.ts`.

## Sequence A: a plain client tool (e.g. "open Chrome")
1. `runToolLoop` builds `tools` from `toolSchemasForCapabilities(capabilities)` + server tools + agent/automation tool (`toolLoop.ts:101-106`; filter `schemas.ts:93-95`).
2. Model returns a tool call; `CONFIRMATION_PROMPTS[name]` absent -> not gated. `AGENT_TOOL_NAMES` without `pc_agent` feature -> refused (`toolLoop.ts:153-156`).
3. `deps.dispatchToolCall` -> `Session.dispatchToolCall` (`session.ts:709`): creates a `ToolInvocation` row (pending), arms a 12 s timer (90 s for `add_custom_app`, `:93-100`), stores `pendingCalls[callId]`, sends `tool_call{callId,name,args}` (`:742`).
4. Main `handleServerMessage` case `tool_call` (`agent/src/main/index.ts:56-64`) -> `dispatchToolCall` (`tools/index.ts:51`): registry lookup, zod `parseArgs`, `execute`, racing a 10 s timeout (90 s for `add_custom_app`, `:44-46`). Always resolves to a `ToolResult`.
5. `tool_result{callId,result}` returns; `resolveToolCall` clears the timer, resolves the promise, updates the `ToolInvocation` row (`session.ts:293-299,727-740`). Main also emits `conversation:toolActivity` for the orb caption.
6. Result is pushed into history as a `tool` message and the loop continues so the model can narrate (`toolLoop.ts:161`).

## Sequence B: confirmation-gated tool (e.g. "close Chrome")
The server starts a 60-second window when it issues an approval prompt. It rechecks age and language after recognizing and saving the reply. Silence cannot extend the window. Changing conversations invalidates pending work. Late affirmative answers receive a localized explanation without a model call. A fresh request may proceed. The deadline does not revoke an action already accepted.

1. Model calls `close_app`; `CONFIRMATION_PROMPTS` has it (`toolLoop.ts:133`). Nothing is dispatched. The call is answered with a placeholder `tool` message (`waitingForConfirmation`) so history stays valid, `pendingConfirmation ??= {name,args}` (only the first gated call in a batch is resumable; the rest never run) (`:142-150`).
2. After the batch, `getConfirmationPrompt(language, name)(args)` is spoken verbatim via `speakAndEndTurn` (no LLM call) and the loop returns `paused` (`:179-186`). `Session` stores `pendingConfirmation` (`session.ts:564`).
3. The next usable transcript consumes the pending request. Only a complete affirmative answer in the selected language approves it. English replies repeating a close command must name the pending app or refer to it as “it”. A decline or unclear answer drops that request and continues as a normal utterance. Stop clears the request immediately.
4. On yes a brand-new `assistant tool_calls` + `tool` pair with a fresh `uuid` is minted (`:479-491`) and the tool runs via the same dispatch (or `startAutomation` for `computer_use_task`, or `handleServerTool`). Reusing the original call id was a shipped bug (comment `session.ts:429-445`).
5. Then the turn continues into memory + `runToolLoop` so the model reports the outcome.
6. `pendingConfirmation` is in-memory: lost on disconnect (`session.ts:270`), so a stale "yes" after reconnect is just a new utterance.

## How a device gets schemas (capabilities)
- Agent: `DEVICE_CAPABILITIES` (`deviceCapabilities.ts:24`) = 8 cross-platform names; `control_media` added only on `win32`.
- Sent on every `POST /auth/signup|login` body (`authManager.ts:207-219`); server upserts `Device.capabilities` (`auth/routes.ts:35-47`, max 32 names x 64 chars, `:32`).
- At WS connect `ws/server.ts:89-90` reads `device.capabilities` into the `Session`. Offered tools = `GROQ_TOOL_SCHEMAS` filtered by that list. Capabilities change only on the next login, not on reconnect.
- Feature flags are separate: `client_hello{features}` after `auth_ok` (`agent/src/main/index.ts:34-38`); server keeps only `assistant_audio` and `pc_agent` (`session.ts:92,237-242`) and merges them into the capability list passed to the loop (`:553`). `pc_agent` swaps `computer_use_task` for `pc_task` (`toolLoop.ts:105`).

## Message / data shapes
`tool_call`, `tool_result`, `ToolResult{ok,message,data?}`, `ToolInvocation` (status pending/success/error/timeout), `ToolDefinition`, `ToolSchema`, `CONFIRMATION_PROMPTS`. A tool result's `data.speakAndPause` is a server-internal signal that ends the turn with a spoken question (`toolLoop.ts:165-170`).

## Failure modes
| Failure | Handling |
|---|---|
| Client never answers | server timer resolves `toolTimedOut`, row -> `timeout` (`session.ts:719-726`) |
| Socket closed with calls pending | all resolved `deviceDisconnected` (`:272-279`) |
| `ToolInvocation` insert fails | still answered with `turnFailedGeneric` so history stays valid (`:748-751`) |
| Unknown tool / bad args on device | `ToolResult{ok:false}` with friendly text, never a thrown ZodError (`tools/index.ts:69-82`) |
| Model emits `null` args | `safeParseArgs` coerces to `{}` (`llm.ts:130-141`) |
| Late/stale `tool_result` | ignored (`session.ts:295`) |

## Invariants not to break
- Tool names identical in `server/src/tools/toolNames.ts` and `agent/src/shared/toolContract.ts`; boot assertions throw on drift (`schemas.ts:77-88`, `tools/index.ts:29-36`). Note they cover only the 9 client tools.
- The LLM picks a tool and typed args only; never interpolate model strings into shell commands.
- Anything that reads private data, closes/deletes, or is irreversible needs a `confirmationPrompt` in all 8 languages.
- Never feed untrusted page/file text back into the main LLM context (`web_search`/`open_url` only open a tab).
- Confirmation is deterministic keyword matching, not an LLM; unclear = no.
- Gating is server-side; by the time a client tool's `execute` runs, consent happened.

## Where to change what
Use the `add-tool` skill. Timeouts: `session.ts:93-100` and `tools/index.ts:40-46` (server must be >= agent). Yes/no words: `i18n/confirmation.ts`. Prompt text: `toolDefinitions.ts` (English) + `i18n/confirmationPrompts.ts` (7 others).

## Tests
`server/src/toolLoop.test.ts`, `tools/toolDefinitions.test.ts` (hard-coded counts and gated set; update with every tool), `ws/session.test.ts`. Agent: no registry tests beyond boot assertion (unverified).
## Reminder verification

The desktop checks the new reminder ID, text and due time through the scheduler's disk-backed store and sends a boolean verification flag. Both the direct command and model tool paths require this flag and a successful result. An uncertain result stops remaining calls in that turn and speaks a localized explanation. The invocation audit uses the same rule. A saved reminder is eligible for scheduling. Actual notification delivery depends on the desktop environment.

