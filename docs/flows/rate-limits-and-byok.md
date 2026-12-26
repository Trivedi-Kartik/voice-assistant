# Flow: rate limits, caps, BYOK and Groq quotas

Verified against code on 2026-12-12.

## Purpose
All cost and abuse controls in one place: the per-user daily voice-turn cap, the PC-task cap, the unauthenticated auth limiter, the monthly TTS budget, encrypted user-supplied keys (BYOK) that lift the caps, and how the shared Groq key's own limits surface to users.

## Actors / files
`server/src/rateLimit.ts`, `auth/authRateLimit.ts`, `groqKey.ts`, `crypto.ts`, `env.ts`, `redis.ts`, `ws/session.ts`, `vision/routes.ts`, `agent/plannerSelection.ts`, `agent/providers.ts`, `groqErrors.ts`, `llm.ts`, `stt.ts`, `tts/index.ts`; agent `authManager.setGroqKey|setPlannerModel`, `SettingsPanel.tsx`.

## Viewing recorded usage

Open Settings → Daily usage → View usage to read the signed-in account’s recorded voice turns, audio seconds and Groq input and output tokens. Refresh requests a new snapshot. The timestamp is a UTC day, and a missing daily row displays zeros. A failed request shows an error and clears the previous values.

The renderer calls `auth:getUsage` through preload. Main sends a bearer-authenticated `GET /auth/me/usage`, validates the four counters and date, and rejects responses after a session change. The API uses the existing Postgres user/day index. Writes are asynchronous and can fail independently of the voice turn. These totals cannot establish remaining Redis quota, provider charges or usage outside the tracked Karvix calls.

## Limits at a glance
| Control | Default | Key / env | Scope | BYOK exempt | Code |
|---|---|---|---|---|---|
| Voice turns per day | 25 | `DAILY_TURN_CAP`, Redis `usage:turns:{user}:{UTC day}` | per user, shared Groq key | yes (own Groq key) | `rateLimit.ts:25-38` |
| PC tasks per day | 5 | `PC_TASK_DAILY_CAP`, `usage:pctasks:...` | per user | yes (own Groq key or own planner provider) | `rateLimit.ts:42-49`, `session.ts:657-659` |
| `/auth/signup` | 10 / hour | Redis `rl:signup:ip:*` | per IP | n/a | `authRateLimit.ts:59-64` |
| `/auth/login` | 20 / 10 min | `rl:login:ip:*` and `rl:login:acct:*` | per IP and per email | n/a | `:49-57` |
| `/auth/refresh` | 120 / 10 min | `rl:refresh:ip:*` | per IP | n/a | `:66-71` |
| TTS characters | 900,000 / month | `TTS_MONTHLY_CHAR_CAP`, `tts:chars:YYYY-MM` | global | n/a | `tts/index.ts:5-18` |
| Utterance size | 10 MB | constant | per turn | no | `session.ts:90` |
| WS frame | ~16 MB + 64 KB | constant | per frame | no | `ws/server.ts:15` |
| Screenshot upload | 25 MB body | express | `/vision` | no | `index.ts:70` |

## Sequence: a voice turn against the cap
1. `runTurn` calls `resolveGroqKey` (`groqKey.ts:12-18`): decrypts `User.groqApiKeyEnc` if present (`isByok:true`) else uses `GROQ_API_KEY`.
2. `checkAndConsumeTurn(userId, isByok)` (`rateLimit.ts:25`): BYOK returns allowed immediately; otherwise `SET key 0 EX 93600 NX` then `INCR` (create-with-TTL first so a crash can never leave a counter without expiry), allowed while count <= cap (`:31-37`).
3. Denied -> `error{rate_limited}` with localized `dailyLimitReached` (`session.ts:357-365`). The counter is consumed before transcription, so silent or failed audio still counts. Day boundary is UTC (`rateLimit.ts:10-12`). **Intentional (decided 2026-12-12):** STT is a paid Groq call, so a silent recording costs real money. Refunding empty transcripts would let silence be spammed for free, and a pre-STT size guard needs a measured threshold that does not exist yet. See `docs/plans/2026-12-12-security-and-doc-fixes.md`.
4. `/vision/describe` and `/vision/locate` reuse the same turn counter (`vision/routes.ts:32-40,51-70`), so a screenshot tool call costs one turn in addition to the voice turn.
5. When the voice turn settles, `recordUsage` asynchronously upserts one row per user and UTC day of reporting. It sums observed Groq prompt and completion tokens and rounds each reported Whisper duration up to whole seconds. A persisted turn increments turn_count once. Silence and interrupted turns can incur usage without that increment. Missing metadata contributes nothing. Empty unmarked turns skip the write. Redis enforcement is independent.

These totals include personal and shared Groq keys together. Other providers, separate HTTP vision calls, errors without usage metadata and responses after settlement are outside this meter. Database write failures emit a generic warning and do not break voice responses. Do not use these counters for invoices.

## Sequence: PC task cap
`startAgent` -> `selectPlanner` -> `checkAndConsumePcTask(userId, usesOwnKey)`; failure returns `ToolResult{ok:false, message: pcTaskLimitReached(cap)}` (`session.ts:657-659`). If Redis throws, the check fails open (`.catch(() => allowed)`). The cap is consumed even if the task is later cancelled.

## BYOK
1. Groq key: Settings -> `window.jarvis.auth.setGroqKey` -> IPC -> `PUT /auth/me/groq-key` (`authManager.ts:164-172`, `routes.ts:148-163`). Stored as `iv(12) || tag(16) || ciphertext` AES-256-GCM, key from `BYOK_ENCRYPTION_KEY` (base64 of 32 bytes, validated on use, `crypto.ts:6-31`). Removal: `DELETE /auth/me/groq-key`.
2. Planner model: `PUT /auth/me/planner-model` with provider (allowlist), model (regex `^[A-Za-z0-9._:/\-]{1,100}$`), key; stored encrypted in `plannerApiKeyEnc` (`routes.ts:189-206`). The key is never returned; `GET` returns only provider/model.
3. Effects: own Groq key lifts both caps and moves quota to the user's account; own provider planner lifts the PC cap only (voice turns still use Groq).
4. Rotating `BYOK_ENCRYPTION_KEY` makes every stored key undecryptable (GCM auth failure throws in `resolveGroqKey`, failing the user's turns). No re-encryption tooling exists (unverified).

## Groq quota behaviour (shared free key)
- LLM: up to 6 attempts for rate limit or `tool_use_failed`; if Groq's `retry-after` exceeds 5 s it fails fast (`llm.ts:42-50,84-90`). STT: 3 attempts, same 5 s rule (`stt.ts:4-8`).
- User sees `rateLimitedWithWait(<time>)` when `retry-after` is known, else `rateLimitedGeneric` (`session.ts:81-87`).
- PC planner runs with `retryToolUseFailures:false` and recovers rejected generations itself (`planner.ts:52`). Planner calls re-send the action schemas each step; the free key is roughly 8K tokens/min and ~200K/day across all users (see `server/src/agent/actions.ts` header), which is why schemas are compact and `PC_TASK_DAILY_CAP` is small.
- Eval runs spend this same quota (`CLAUDE.md`): avoid running the full eval twice a day on the production key.

## Failure modes
Redis down: turn cap check throws -> turn fails with the generic error (no fail-open on the voice cap); auth limiter and PC cap fail open. Missing/garbled numeric env fails boot (`env.ts:11-17`). Missing required env fails boot (`:3-7`).

## Invariants not to break
Counter created with TTL before increment; caps checked before any Groq call; BYOK keys encrypted at rest and never logged or returned; provider hosts come only from the allowlist; auth limiters sit before bcrypt.

## Where to change what
Caps: Render env vars (`render.yaml`) or `env.ts` defaults. Per-route limits: `authRateLimit.ts`. New limited endpoint: reuse `rateLimit({name,limit,windowSeconds,keys})`. New provider: `providers.ts` (`PROVIDERS`, tests).

## Observations
`CLAUDE.md` lists `DAILY_TURN_CAP` as a required env var; `env.ts:28` defaults it to 25 (only `GROQ_API_KEY`, `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `BYOK_ENCRYPTION_KEY` are required). `docs/CURRENT_ARCHITECTURE.md` still says there is no auth rate limiting.

## Tests
`server/src/pcTaskCap.test.ts`, `auth/authRateLimit.test.ts`, `agent/providers.test.ts`, `agent/plannerSelection.test.ts`, `stt.test.ts`, `tts/tts.test.ts`. No test for `checkAndConsumeTurn` itself (unverified).
