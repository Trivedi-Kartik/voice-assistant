# server/src

**Purpose:** Entry point and shared plumbing for the backend: HTTP/WS bootstrap, env, Groq clients (LLM, STT, vision), the bounded tool-calling loop, rate limits, encryption and the wire protocol. Feature areas live in subfolders (each has its own README).

On an unverified PC write, toolLoop answers every remaining call ID with a cancellation result, skips dispatch and ends the turn without another model step.

## Files (top level)

`toolLoop.ts` passes pending tool details to Session with the deterministic prompt so the approval window starts before asynchronous message storage. The returned loop outcome must never reinstall a prompt that has expired or been cancelled.

`directCommand.ts` recognizes a limited set of English app, volume and relative reminder commands. `toolLoop.ts` checks device capabilities, low risk and absence of a confirmation prompt before dispatch. Keep `directCommand.test.ts`, `toolLoop.test.ts` and the WS reminder round trip in sync. A device message must never become the assistant's reply on this path.

`turnUsage.ts` scopes numeric Groq response counters to an asynchronous voice turn. `turnUsage.test.ts` covers isolation, invalid metadata and partial turns.

| File | Responsibility |
|---|---|
| `index.ts` | Express app: `/health` (static), `/ready` (pings Postgres + Redis), `/privacy`, mounts `/auth` and `/vision`, error middleware, attaches the WS server, SIGTERM/SIGINT graceful shutdown, Sentry init, process-level `unhandledRejection`/`uncaughtException` guards that log and keep running |
| `env.ts` | Loads `dotenv`, `required()` for 5 secrets, `numberEnv()` rejects non-positive/NaN numbers. Full list in [../README.md](../README.md) |
| `llm.ts` | `runLlmStep()`: one Groq chat completion with tool schemas. Default model `openai/gpt-oss-120b` (`DEFAULT_CHAT_MODEL`). Up to 6 attempts; retries short rate limits and `tool_use_failed` (the PC planner turns the latter off) |
| `toolLoop.ts` | `runToolLoop()`: bounded (6 steps) tool-calling loop, independent of Session/WS (all side effects go through `deps`). Handles confirmation pauses, server tools, capability checks, leaked-tool-call text detection and sanitizing |
| `stt.ts` | `transcribeAudio()`: Groq `whisper-large-v3` with the language forced from the user's setting; `isTrivialTranscript()` (fewer than 2 letters/digits) |
| `groqErrors.ts` | Error classification shared by LLM/STT/vision (rate limit, `retry-after`, `tool_use_failed`, `output_parse_failed`), localized wait phrasing (`formatWaitTime`), `sleep` |
| `groqKey.ts` | `resolveGroqKey(userId)`: the user's decrypted BYOK key (`isByok: true`) or the shared `GROQ_API_KEY` |
| `vision.ts` | `describeImage()` (spoken screenshot description) and `locateOnScreen()` (normalized 0..1 target center, strict parse, `null` when unsure). Model `qwen/qwen3.8-27b` |
| `rateLimit.ts` | `checkAndConsumeTurn()` / `checkAndConsumePcTask()` (Redis daily counters, BYOK exempt) and `recordUsage()` (Postgres `usage_events` upsert) |
| `redis.ts` | Shared ioredis client with throttled error logging; `conversationKey()` and 1h `CONVERSATION_TTL_SECONDS` |
| `db.ts` | Single shared `PrismaClient` |
| `crypto.ts` | AES-256-GCM `encryptApiKey`/`decryptApiKey` (iv 12 B, tag 16 B, ciphertext), `sha256Hex`, `randomToken` |
| `protocol.ts` | Server copy of the client/server WS message types (`ClientMessage`, `ServerMessage`, `ToolResult`, `AutomationAction`, agent wire shapes) |
| `asyncHandler.ts` | Wraps async Express handlers so a rejection becomes a 500 instead of crashing the process |
| `privacyPolicy.ts` | Static HTML served at `GET /privacy`. `CONTACT_EMAIL` is still the placeholder `SET-YOUR-CONTACT-EMAIL@example.com` |

Subfolders: [agent/](agent/README.md), [auth/](auth/README.md), [automation/](automation/README.md), [i18n/](i18n/README.md), [memory/](memory/README.md), [tasks/](tasks/README.md), [tools/](tools/README.md), [tts/](tts/README.md), [vision/](vision/README.md), [ws/](ws/README.md).

## How it fits

`index.ts` boots HTTP routers and `ws/server.ts`; `ws/session.ts` owns a turn and calls `stt.ts`, `memory/`, `rateLimit.ts`, then `toolLoop.ts` which calls `llm.ts`. Flows: [voice-turn](../../docs/flows/voice-turn.md), [tool-execution-and-confirmation](../../docs/flows/tool-execution-and-confirmation.md), [rate-limits-and-byok](../../docs/flows/rate-limits-and-byok.md), [auth-and-sessions](../../docs/flows/auth-and-sessions.md).

## Invariants & gotchas

- **Never crash on a stray rejection.** Real bug, confirmed live: a Neon blip during `/auth/refresh` took down the whole server. Every async route uses `asyncHandler`; keep doing that for new routes.
- **Counter creation is `SET key 0 EX ... NX` then `INCR`**, not incr-then-expire (a crash between them left a counter with no TTL and capped a user forever). Same pattern in `auth/authRateLimit.ts` and `tts/index.ts`.
- **STT language is forced, never auto-detected** (Real bug: Whisper misdetected accented speech). It must be one of the 8 codes in `i18n/languages.ts`.
- **Long Groq rate limits fail fast.** If `retry-after` is over 5 s (`MAX_SHORT_RATE_LIMIT_WAIT_SECONDS`) llm/stt do not retry; the user gets an accurate wait time instead.
- **`tool_use_failed` retry** was tuned on Llama 3.3; its failure rate on gpt-oss-120b is marked unverified in the code comments.
- **Models drift from Groq's docs.** `vision.ts` records that docs listed `qwen3.6-27b` while the account only had `qwen3.8-27b`; verify against the live API. `automation/vision.ts` must be kept on the same model.
- **Leaked tool calls:** models sometimes write `tool_name(...)` or `<function ...>` as text; `toolLoop.ts` retries up to 2 times and `sanitizeAssistantText()` strips it before it is spoken. Tool names for the pattern come from `tools/toolNames.ts`.
- Voice usage is best-effort telemetry. Keep user identity on the authenticated session and never store prompts, audio or credentials in counters. See [usage semantics](../../docs/flows/rate-limits-and-byok.md).
- **Stale comments:** `i18n/languages.ts` and `prisma/schema.prisma` still justify the 8 languages by Llama 3.3 validation although the model is now gpt-oss-120b; `memory/embeddings.ts` mentions an `env.cacheDir` that `env.ts` does not define.

## When you change X, also change Y

| Change | Also change |
|---|---|
| `protocol.ts` | `../../agent/src/shared/protocol.ts` (hand-duplicated; keep identical in shape) and `ws/clientMessage.ts` (zod schema for incoming frames) |
| `tools/toolNames.ts` | `../../agent/src/shared/toolContract.ts`; boot assertions throw on drift (see [tools/README.md](tools/README.md)) |
| `i18n/languages.ts` | agent `renderer/i18n`, all i18n dictionaries (skill `add-language`) |
| `env.ts` | `../render.yaml`, `../../docs/SETUP.md` |
| Groq model constants (`llm.ts`, `vision.ts`, `automation/vision.ts`) | re-verify tool calling live; update `../../docs/CHANGELOG.md` |

## Tests

`toolLoop.test.ts` (loop pauses, cancellation, `pc_task` vs `computer_use_task` offering), `stt.test.ts`, `vision.test.ts` (`parseLocation`), `pcTaskCap.test.ts` (PC task cap, mocks Redis). Run `npm test` or `npx vitest run src/toolLoop.test.ts` from `server/`. No tests for `llm.ts`, `crypto.ts`, `rateLimit.ts` turn cap or `groqErrors.ts` directly.
