# server/src/ws

After an approved overwrite, an unverified write ends the turn with a localized failure response. Do not ask the model to infer success or retry. Initial PC calls use the same terminal code through toolLoop.

Each spoken approval has a 60-second timer. Session checks age again at acceptance after recognition and persistence. Expiry closes paused panels using existing end events. The old language and bounded close-app label are retained for the next usable reply only. A different conversation cancels outstanding work. Stop and disconnect clear timers.

Stop clears buffered audio and pending confirmations. A matching runner cancellation ends the whole turn. Device calls already sent have unknown outcomes if interrupted. Their late results are ignored. Removing screen permission also cancels pending screen automation and active PC tasks.

**Purpose:** The real-time layer. Authenticates a WebSocket with a single-use ticket, binds the connection to one `Session`, validates every incoming frame, and runs voice turns (audio, transcription, tool loop, spoken reply, confirmation and task state machines).

## Files

Each admitted voice turn gets a separate usage context. Only the authenticated session supplies the user ID to the daily upsert. Keep the concurrent attribution test in `session.test.ts` when changing turn ownership.

| File | Responsibility |
|---|---|
| `server.ts` | `attachWsServer()`: `/ws` upgrade handling, ticket consumption (`consumeWsTicket`), device lookup (revoked device closes with 4401), `Session.create()`, sends `auth_ok`, 30 s ping heartbeat that terminates dead sockets, payload cap (~16 MB), graceful close (code 1001) on shutdown |
| `session.ts` | `Session` (one per connection): audio buffering (10 MB cap), `runTurn()`, the three confirmation/pause state machines (generic tool confirmation, automation start/risk steps, PC agent ask/confirm), `dispatchToolCall()` (pending-call map, `tool_invocations` audit rows, 12 s timeout, 90 s for `add_custom_app`), `handleServerTool()` (`remember_preference`, `pc_task`), `speak()` (server audio vs text), Redis history `persist()`, `handleDisconnect()` cleanup |
| `clientMessage.ts` | `parseClientMessage()`: zod discriminated union of every `ClientMessage`; invalid frames return `null`. Exports `MAX_AUDIO_CHUNK_B64`, `MAX_SCREENSHOT_B64` |
| `historyTrim.ts` | `trimHistory()`: keep the system prompt plus the last 20 user turns, cutting only at a user message |
| `userLock.ts` | `tryAcquireUserLock` / `releaseUserLock`: in-memory set, one active turn per user across devices |

## How it fits

- Entry: `../index.ts` calls `attachWsServer(httpServer)`. Identity comes from `../auth/wsTicket.ts`; the client first calls `POST /auth/ws-ticket`.
- `Session.runTurn()` calls: `../rateLimit.ts` (daily turn cap), `../groqKey.ts`, `../stt.ts`, `../memory/*`, `../tasks/taskStore.ts`, `../toolLoop.ts` (which calls `../llm.ts`), `../agent/*`, `../automation/*`, `../tts/` (`speech`), `../i18n/*`. Persists history to Redis under `conv:<user>:<conversation>`.
- Client counterpart: `agent/src/main/ws/connection.ts`. Flow docs: [voice-turn](../../../docs/flows/voice-turn.md), [tool-execution-and-confirmation](../../../docs/flows/tool-execution-and-confirmation.md), [auth-and-sessions](../../../docs/flows/auth-and-sessions.md), [pc-task-agent](../../../docs/flows/pc-task-agent.md), [computer-use-automation](../../../docs/flows/computer-use-automation.md), [tts](../../../docs/flows/tts.md).

## Invariants & gotchas

- **No message carries identity.** `userId`/`deviceId` are fixed at handshake; `callId`s are scoped to one session's `pendingCalls`, so a `tool_result` cannot reach another user's session.
- **`userLock` is in-memory.** It breaks if the server ever runs more than one instance.
- **A turn must always release the lock** (`finally` in `runTurn`). Every wait on the device has a timeout (tool 12 s, observation 45 s, action 30 s, agent request 15/90/15 s) because an abandoned wait would hold the lock until restart. `handleDisconnect()` resolves pending calls and marks the in-flight task `failed`.
- **Frames are validated at the door.** Before `clientMessage.ts`, a malformed `tool_result` threw mid-turn after a pending call was removed and hung the lock. New `ClientMessage` variants must be added to the zod union or they are silently dropped.
- **Confirmations are resolved by the next voice turn, with a fresh self-contained tool_calls/tool pair.** Real bug (found live): re-answering the original, already-closed `tool_call_id` produced an invalid message sequence and the model kept re-issuing the call. See the long comment above the confirmation block in `session.ts`. `unclear` answers count as no.
- **Connection-setup errors are caught** (`handleConnection(...).catch`) because the EventEmitter callback is not awaited: an unhandled rejection used to crash the whole process.
- **Conversation resume is lightweight:** a `resume` message reloads history from Redis (1 h TTL); `Session.create(..., resumeConversationId)` exists but `server.ts` does not pass one (grep), so resume only happens through the message.
- `KNOWN_CLIENT_FEATURES` allows `pc_agent`, `assistant_audio`, `screen_ok` and `local_tts`. A local playback request suppresses server speech for that connection even when assistant_audio is present. Each hello replaces the previous list.
- `session.ts` is ~760 lines and carries most turn logic; read its comments before editing.

## When you change X, also change Y

| Change | Also change |
|---|---|
| A WS message type | `../protocol.ts`, `agent/src/shared/protocol.ts`, the zod union in `clientMessage.ts`, and client handlers in `agent/src/main/ws/` |
| New client feature flag | `KNOWN_CLIENT_FEATURES` here and `client_hello` in the agent (`write_preview`: passed to `AgentRunner` as `writePreview` in `startAgent`) |
| A new confirmation path | all three state machines' tests in `session.test.ts`, spoken strings in `../i18n/` for 8 languages |
| History size | `historyTrim.ts` `MAX_HISTORY_TURNS` and its test |
| Timeouts | the matching client-side ones (`agent/src/main/tools/index.ts`, `agent/src/main/agent/`) |

## Tests

`session.test.ts` (largest suite: generic confirmation gate, automation-start gate, automation-risk-step gate, cross-cutting turn guards, task recording, cancellation and disconnect cleanup; mocks DB/Redis/Groq), `clientMessage.test.ts`, `historyTrim.test.ts`. Run `npx vitest run src/ws` from `server/`. No test for `server.ts` or `userLock.ts`.
