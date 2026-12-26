# server/

**Purpose:** The hosted Karvix backend (Express + `ws`, Prisma/Postgres on Neon, ioredis/Upstash). It authenticates devices, transcribes speech (Groq Whisper), runs the tool-calling LLM loop (Groq `openai/gpt-oss-120b`), and sends tool calls to the desktop agent over a WebSocket. It is an independent npm package: there is no root workspace, so run every command from inside `server/`.

## Files

| Path | Responsibility |
|---|---|
| `package.json` | Scripts and dependencies (ESM, Node >= 20; `postinstall` runs `prisma generate`) |
| `tsconfig.json` / `tsconfig.build.json` | Typecheck config / build config (build emits to `dist/`) |
| `vitest.config.ts` | Vitest, `node` environment, no globals |
| `Dockerfile` | Two-stage `node:24-alpine` build using `npm ci` with the committed lockfile. Installs `openssl` before Prisma in both stages. Runs `node dist/index.js`. |
| `src/` | All server code, see [src/README.md](src/README.md) |
| `prisma/` | Schema and migrations, see [prisma/README.md](prisma/README.md) |
| `dist/` | Build output (generated, not source) |

Deploy config lives outside this folder: `../render.yaml` (Render Blueprint, `rootDir: ./server`, health check `/health`).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | `tsx watch src/index.ts`, listens on `:8080` (`PORT` overrides), WS at `/ws` |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | `vitest run` (one file: `npx vitest run src/toolLoop.test.ts`; one test: `npx vitest run -t "<name>"`) |
| `npm run build` / `npm start` | `tsc -p tsconfig.build.json` then `node dist/index.js` |
| `npm run prisma:generate` | Regenerate the Prisma client |
| `npm run prisma:migrate` | `prisma migrate dev` (local throwaway DB only, see below) |
| `npm run prisma:migrate:deploy` | Apply existing migrations (production, only on explicit go-ahead) |

## Environment variables (names only)

Read in `src/env.ts` (fails fast on the required ones, loaded by `dotenv/config`):

| Variable | Required | Notes |
|---|---|---|
| `GROQ_API_KEY` | yes | Shared free-tier key used for users without BYOK |
| `DATABASE_URL` | yes | Neon pooled Postgres URL |
| `REDIS_URL` | yes | `rediss://` Upstash URL |
| `JWT_SECRET` | yes | Signs access tokens |
| `BYOK_ENCRYPTION_KEY` | yes | base64 of exactly 32 bytes (AES-256-GCM) |
| `PORT` | no | default 8080 |
| `BIND_HOST` | no | Optional HTTP and WebSocket bind address. The local frontend fixture uses `127.0.0.1`. |
| `JWT_ACCESS_TTL_SECONDS` | no | default 900 |
| `REFRESH_TOKEN_TTL_DAYS` | no | default 30 |
| `DAILY_TURN_CAP` | no (default 25) | Per-user/day voice-turn cap on the shared key. CLAUDE.md lists it as required, but `env.ts` gives it a default |
| `PC_TASK_DAILY_CAP` | no | default 5 |
| `SENTRY_DSN` | no | Enables Sentry when set |
| `GOOGLE_TTS_API_KEY` | no | Unset means clients use their local voice |
| `TTS_VOICE` | no | default `Aoede` |
| `TTS_MONTHLY_CHAR_CAP` | no | default 900000 |

Read directly with `process.env` elsewhere: `VISION_CLICK_ENABLED` (`src/agent/actions.ts`, `"1"` turns vision clicking on, off by default) and `DEBUG_DUMP_FAILED_AUDIO` (`src/ws/session.ts`, debug only).

## How it fits

- Called by the Electron client in `../agent/` over HTTP (`/auth/*`, `/vision/*`) and one WebSocket (`/ws`). The client's WS and tool contracts are hand-duplicated here, see [src/README.md](src/README.md).
- Flow docs: [voice-turn](../docs/flows/voice-turn.md), [auth-and-sessions](../docs/flows/auth-and-sessions.md), [rate-limits-and-byok](../docs/flows/rate-limits-and-byok.md). Overview: [CURRENT_ARCHITECTURE](../docs/CURRENT_ARCHITECTURE.md), [SETUP](../docs/SETUP.md).

## Invariants & gotchas

- **`.env` points at the real cloud Neon and Upstash instances.** Local dev and any test that touches the DB hits real data. Most tests mock `db`/`redis` (`vi.mock`), but verify before adding one that doesn't.
- **Never run `prisma migrate dev`, `migrate reset` or `db push` against `server/.env`.** Use a throwaway pgvector container; see [prisma/README.md](prisma/README.md).
- **Production does not auto-migrate.** The Docker image does not run migrations on start; apply them manually before deploying code that needs them.
- **Single instance only.** `src/ws/userLock.ts` is an in-memory per-user turn lock, not Redis-backed, so running more than one instance breaks turn serialization.
- **Redis down means WS auth, the daily cap and the history buffer all break** (auth rate limiting fails open, the others do not).
- **Dockerfile `openssl` step:** `node:20-alpine` ships libssl but no `openssl` CLI, so Prisma guessed the wrong engine (`libssl.so.1.1` load error). Also `prisma/` is copied before `npm install` because `postinstall` needs the schema. Both are documented "Real bug" comments in the Dockerfile.
- `src/memory/embeddings.ts` loads `@xenova/transformers` lazily so a failed native `onnxruntime-node` load cannot crash startup; see [src/memory/README.md](src/memory/README.md).

## When you change X, also change Y

- Tool names, WS protocol types, or supported languages: change `../agent/` too (details in [src/README.md](src/README.md)).
- New env var: add it to `src/env.ts`, `../render.yaml` if deployed, and `../docs/SETUP.md`.
- Schema change: new migration folder, regenerate client, update `../docs/CHANGELOG.md` (skill `db-migration`, then `log-change`).

## Tests

`npm test` runs every `src/**/*.test.ts` with Vitest (14 files: 4 at `src/` top level, plus `src/agent`, `src/auth`, `src/automation`, `src/tools`, `src/tts`, `src/ws`). Six of them use `vi.mock` for `db`/`redis` (pcTaskCap, toolLoop, plannerSelection, authRateLimit, automation runner, session); whether the rest touch real services is unverified.
