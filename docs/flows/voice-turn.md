# Flow: one voice turn (mic -> WS -> STT -> memory -> tool loop -> reply -> TTS)

Verified against code on 2026-12-12. Paths are relative to the repo root. Line numbers drift; grep the symbol if one is off.

## Purpose
Turn a spoken utterance into a spoken reply, optionally executing tools on the user's PC. This is the spine of the product; every other flow hangs off it.

## Actors / files
| Side | File | Role |
|---|---|---|
| Renderer | `agent/src/renderer/App.tsx` | session state machine (`toggleMic`, `startListening`, `endSession`) |
| Renderer | `agent/src/renderer/audio/micCapture.ts`, `silenceDetector.ts` | record 250 ms webm/opus chunks; auto-stop on silence |
| Preload / IPC | `agent/src/preload/index.ts`, `agent/src/main/ipc/ipcHandlers.ts` | `audio:chunk`, `audio:end`, `conversation:cancelTask` |
| Main | `agent/src/main/ws/connection.ts`, `agent/src/main/index.ts` | WS client, routes `ServerMessage`s to the renderer |
| Server | `server/src/ws/server.ts`, `ws/session.ts` (`Session.runTurn`) | per-connection session, orchestration |
| Server | `server/src/stt.ts`, `memory/memoryStore.ts`, `llm.ts`, `toolLoop.ts`, `rateLimit.ts`, `groqKey.ts` | STT, RAG, LLM step, loop, cap, key choice |

## Sequence

**Direct commands (2026-12-19).** After transcription and pending responses, the tool loop checks the final user message. English requests like “Open Calculator”, “Volume down” and “Remind me in 20 minutes to call Sam” can bypass chat completions. The device must advertise the tool and the server must classify it as a low-risk client tool without a confirmation prompt. The normal dispatch path sends one call. Stop suppresses late speech. The reply uses the request type and success flag, and device failures end the task without model retries. Other requests retain normal routing.

This still requires the server, transcription, and daily quota. Neither the app launch nor the media key response verifies visible focus or the resulting volume. Reminder storage is device-local.
1. Hotkey `CommandOrControl+Shift+Space` (`agent/src/main/hotkey/hotkeyTriggerSource.ts:4,7`) or the mic button calls `toggleMic` (`App.tsx:155`). From `idle` it sets `sessionActive`, bumps `sessionGeneration`, calls `startListening` (`App.tsx:168-172`). Any press in a non-idle state calls `endSession` (`App.tsx:177`).
2. `startListening` (`App.tsx:95`) -> `MicCapture.start` (`micCapture.ts:40`): `getUserMedia`, MIME `audio/webm;codecs=opus` first (`micCapture.ts:38`, order is load-bearing), `recorder.start(250)` (`:96`). Each chunk is base64-encoded through a `sendChain` so order is preserved (`:89-94`) and sent via `window.jarvis.audio.sendChunk`.
3. `SilenceDetector.start(stream, onSilence)` (`App.tsx:116`) taps the same stream. Constants: RMS 0.02, armed after 400 ms of speech, stops after 1500 ms silence (`silenceDetector.ts:16,20,24`). On silence it calls `micCapture.stop()` -> `onstop` waits for `sendChain`, then `audio.sendEnd()` (`micCapture.ts:105-116`). A 30 s inactivity timer ends the whole session (`App.tsx:28,86-89`).
4. IPC `audio:chunk` / `audio:end` -> `connection.send({type:"audio_chunk"|"audio_end"})` (`ipcHandlers.ts:64-70`).
5. Server `ws/server.ts:94-98`: `parseClientMessage` (zod, `ws/clientMessage.ts:48`) drops invalid frames, then `Session.handleMessage`. `audio_chunk` is buffered, capped at 10 MB (`session.ts:90,194-205`). `audio_end` -> `runTurn` (`:206-215`).
6. `runTurn` (`session.ts:318`): empty buffer returns silently; `trimHistory` keeps last 20 user turns (`ws/historyTrim.ts:8-17`); takes the per-user lock or sends `turnInProgress` (`:345-352`).
7. `resolveGroqKey` (BYOK or shared) then `checkAndConsumeTurn` (`:355-365`). Cap hit -> `error{rate_limited}`. Note the counter is consumed before STT, so a silent/failed recording still costs a turn. **Intentional (decided 2026-12-12):** STT is a paid Groq call, so a silent recording costs real money. Refunding empty transcripts would let silence be spammed for free, and a pre-STT size guard needs a measured threshold that does not exist yet. See `docs/plans/2026-12-12-security-and-doc-fixes.md`.
8. `transcribeAudio` (`stt.ts:17`): Groq `whisper-large-v3`, language forced from the user's stored language (`stt.ts:27-32`). Failure -> `error{stt_failed}` (`session.ts:395-400`). Empty or trivial (<2 letters/digits, `stt.ts:59-64`) -> `sttEmptyError` (`:409-412`).
9. `transcript` message sent, user message pushed to history and appended durably (`:414-418`); a `Task` row is created (`:423`).
10. Pre-loop pauses resolved first, in this order: PC agent waiting (`:449`), generic `pendingConfirmation` (`:475`), automation step confirmation (`:512`). See `tool-execution-and-confirmation.md`.
11. `findRelevantMemories` (pgvector, top 5, distance < 0.8) feeds `buildSystemPrompt` (`:539-543`, `:63-74`). See `memory.md`.
12. `runToolLoop` (`toolLoop.ts:99`): up to 6 steps (`:51`). Each step `runLlmStep` (Groq `openai/gpt-oss-120b`, `llm.ts:35`, up to 6 retries for rate-limit/tool_use_failed). Tools offered = device capabilities + server tools + (`pc_task` if `pc_agent` else `computer_use_task`) (`toolLoop.ts:101-106`).
13. No tool calls -> `sanitizeAssistantText` strips leaked call syntax (`:57-69`), sends `assistant_text` via `Session.speak` (`session.ts:303-312`), appends to DB. Tool calls -> see tool flow, loop continues with results.
14. `finishTurnEarly` persists history to Redis (1 h TTL) and marks the turn complete. The outer turn wrapper reports [observed usage](rate-limits-and-byok.md) even on early returns and releases the lock in `finally`.
15. Main forwards replies to the renderer. The current renderer displays text and uses local Kokoro exclusively for active sessions. See [reply playback](tts.md).
16. Continuous mode: when playback resolves and the session is still active and the generation matches, `startListening()` runs again (`App.tsx:243-255`). There is no single-shot mode.

## Message / data shapes (names only)
`ClientMessage`: `audio_chunk`, `audio_end`, `task_cancel`, `client_hello`. `ServerMessage`: `transcript`, `assistant_text`(+`audioFollows`,`replyId`), `assistant_audio`, `error{code}`. Error codes: `auth_invalid auth_expired rate_limited stt_failed llm_failed internal`. Types in `server/src/protocol.ts` and `agent/src/shared/protocol.ts`. `ChatMessage` in `server/src/llm.ts`.

## Cancel / interrupt

The per-user turn lock is acquired before the session resets cancellation or starts per-turn timing. Cancelling a conversation prevents a late scripted browser reply, and cancelling a paused PC task discards its pending action.
- Hotkey/mic press in any state -> `endSession` (`App.tsx:135-149`): stops detector, recorder, local TTS and `SpeechQueue`, and calls `conversation.cancelTask()` -> IPC `conversation:cancelTask` -> `task_cancel` (`ipcHandlers.ts:91-93`).
- During eligible English playback, a local “Stop” match calls that same handler. Only the ordinary conversation recorder sends microphone audio over the WebSocket.
- Stop discards queued microphone data and any buffered server audio. Silence still flushes the last chunk before audio_end. The server drops pending approvals and late transcripts or model decisions and releases device waits. A remote inference request can still consume quota. Actions already dispatched may complete.
- A reply already in flight when the user stopped is shown but not spoken (`App.tsx:232-237`).
- With an active task panel the same control also cancels the local automation. A matching task-specific cancellation ends the outer turn too.
- Socket close: `handleDisconnect` cancels loop, aborts automation/agent, resolves pending tool calls, marks the Task failed (`session.ts:260-291`).

## Failure modes
| Failure | Result |
|---|---|
| WS reconnecting/error | renderer `endSession` (`App.tsx:204-208`); backoff 1,2,4..30 s, 5 tries then manual retry (`connection.ts:16-17,125-138`) |
| Second turn while one runs | `turnInProgress` error, no queueing (`session.ts:345`) |
| Groq long rate limit | `rateLimitMessage` with wait time (`session.ts:81-87`); `llm.ts:50` fails fast above 5 s retry-after |
| Model writes a tool call as prose | retried twice then `leakedCallFallback` (`toolLoop.ts:50,113-118`) |
| Loop exhausts 6 steps | returns `completed` with **no reply sent** (`toolLoop.ts:190-194`, known gap) |
| Memory lookup throws | swallowed, turn continues without memories (`session.ts:539-542`) |
| Any uncaught error | `error{llm_failed}` with a localized message; Task marked failed (`:571-584`) |

## Invariants not to break
- Identity comes only from the WS ticket at connect; no message carries a userId (`ws/server.ts:73-90`).
- audio_end must follow all chunks (`sendChain`); otherwise Whisper rejects the webm.
- Every `tool_calls` assistant message must be answered by a `tool` message in history (placeholders, minted pairs). Break this and Groq rejects the whole conversation.
- One turn per user at a time (`ws/userLock.ts`, in-memory, single-instance only).
- Whisper language is forced, never auto-detected.

## Where to change what
Silence thresholds: `silenceDetector.ts`. Max utterance: `session.ts:90`. System prompt: `session.ts:38-51`. Model: `llm.ts:35`. Loop bound: `toolLoop.ts:51`. History window: `historyTrim.ts:8`. New WS message: see `adding-things-checklist.md`.

## Tests
`server/src/ws/session.test.ts`, `toolLoop.test.ts`, `stt.test.ts`, `ws/historyTrim.test.ts`, `ws/clientMessage.test.ts`. The isolated desktop fixture drives renderer microphone capture and local spoken Stop with synthetic inputs. `agent/eval/e2e-voice.js` exercises the voice pipeline with the configured provider and needs a local server.
