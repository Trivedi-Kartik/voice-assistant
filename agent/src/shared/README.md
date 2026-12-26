# agent/src/shared

**Purpose.** Code compiled into both the main process and the renderer: the WS protocol types, the tool-name list, and the sentence splitter. These are hand-duplicated copies of server-side files; there is no shared module with `server/`.

## Files

`memories.ts` validates memory IDs and paginated results. `memoryLabels.ts` supplies the eight localized Settings and native confirmation labels.

`voiceStatus.ts` defines the four local Kokoro states for the desktop IPC bridge.

`activity.ts` is the strict zod schema for the Activity list (max 20 turns, max 12 actions, five outcomes, name pattern `[a-z_]{1,40}`). Main parses the server reply with it, so unknown fields are dropped and a malformed reply is rejected.

`dailyUsage.ts` defines the daily usage response and validates the date and four nonnegative integer counts in main.

`write_preview` (announced only with the PC agent beta) tells the server this build can preview a PC-task text create/append. The server then sets `AgentActionWire.writePreview` on `file_write` requests, which makes the device challenge first. An older server never sets it, so the device behaves as before.

The current desktop sends both `local_tts` and `assistant_audio` in client_hello. The former declines server synthesis. The latter retains compatibility with screen permission checks.

| File | Responsibility | Server counterpart |
|---|---|---|
| `protocol.ts` | `ClientMessage`, `ServerMessage`, `ErrorCode`, `ToolResult`, `AutomationAction`, `AgentActionWire`, `AgentExpectationWire`. | `server/src/protocol.ts` |
| `toolContract.ts` | `TOOL_NAMES` (9 names) and `ToolName`. | `server/src/tools/toolNames.ts` |
| `speechChunks.ts` | `splitIntoSpeechChunks(text, language)` for sentence-by-sentence TTS (Thai is not split on punctuation; max 300 chars, 120 for Thai). | `server/src/tts/sentences.ts` |

## How it fits

- `protocol.ts`: used by `../main/ws/connection.ts`, `../main/index.ts`, `../main/agent/*`, `../main/automation/*`. `toolContract.ts`: asserted against the registry in `../main/tools/index.ts` at module load. `speechChunks.ts`: used by `../renderer/audio/naturalVoice.ts`.
- Both tsconfigs include `src/shared` (main emits CommonJS to `dist/shared`; Vite bundles it for the renderer).
- Flow doc: [voice-turn](../../../docs/flows/voice-turn.md).

## Invariants & gotchas

- Change both sides together. Name drift in `TOOL_NAMES` throws at app boot (`tools/index.ts`) and server boot; protocol drift fails silently at runtime (unknown message types fall through the switch in `main/index.ts`).
- `speechChunks.ts` is not listed in the root `CLAUDE.md`'s "hand-duplicated contracts" but is one, and is not covered by the boot-time assertions; a mismatch only changes chunking.
- Keep it platform-agnostic (no Electron or DOM imports): it must compile under both tsconfigs.
- `ErrorCode` mirrors what the renderer shows; a new server code needs handling in `main/index.ts` and dictionaries if user-facing.
- `AgentExpectationWire.elementNamed` is in the type but the device `verify()` ignores it.

## When you change X, also change Y

- A new/changed message: `server/src/protocol.ts`, the handler in `../main/index.ts`, and the server producer/consumer (`server/src/ws/session.ts`, `server/src/agent/`, `server/src/automation/`).
- A new tool name: `server/src/tools/toolNames.ts`, `../main/tools/` registry, `../main/deviceCapabilities.ts`.
- Sentence splitting: `server/src/tts/sentences.ts`.
- Use the `contract-sync-checker` agent after edits.

## Tests

Server has tests for its side; on the agent only the boot-time registry check exercises `toolContract.ts`. No tests for `speechChunks.ts` (unverified; none found in `agent/test/`).
