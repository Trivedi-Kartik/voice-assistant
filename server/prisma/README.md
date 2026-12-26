# server/prisma

**Purpose:** The Postgres schema (Neon, with the pgvector extension) and its migration history. Durable data only; ephemeral state (history buffer, tickets, counters) lives in Redis.

## Files

| Path | Responsibility |
|---|---|
| `schema.prisma` | 11 models, `postgresqlExtensions` preview feature, `extensions = [vector]`, `DATABASE_URL` from env |
| `migrations/migration_lock.toml` | Provider lock (`postgresql`); do not edit |
| `migrations/20260804094240_init` | `users`, `devices`, `refresh_tokens`, `usage_events`, `tool_invocations` |
| `migrations/20260804094320_phase2_memory` | `CREATE EXTENSION vector`, `conversations`, `messages`, `memory_facts` |
| `migrations/20260815124301_add_user_language` | `users.language` (default `en`) |
| `migrations/20260906081358_add_automation_step` | `automation_steps` |
| `migrations/20260919124046_add_task_and_task_step` | `tasks`, `task_steps` |
| `migrations/20261115120000_add_planner_model` | `users.planner_provider`, `planner_model`, `planner_api_key_enc` |

## Models

| Model (table) | What it is for | Main writers |
|---|---|---|
| `User` (`users`) | Account: email, bcrypt hash, `plan`, encrypted BYOK Groq key (`groqApiKeyEnc`), optional own PC-agent model (`plannerProvider`, `plannerModel`, `plannerApiKeyEnc`), `language` | `auth/routes.ts` |
| `Device` (`devices`) | One installed client: name, platform, `capabilities` (JSON list of tool names it implements), `lastSeenAt`, `revokedAt` | `auth/routes.ts` (upsert on login), `ws/server.ts` |
| `RefreshToken` (`refresh_tokens`) | Hashed rotating refresh tokens with `replacedById` chain, `revokedAt`, `expiresAt` | `auth/refreshTokens.ts` |
| `UsageEvent` (`usage_events`) | Per user per day counters (unique `userId, day`) for visibility; the live cap is in Redis | `rateLimit.ts` `recordUsage` |
| `ToolInvocation` (`tool_invocations`) | Audit of every client tool call: name, args, result, status (`pending`, `success`, `error`, `timeout`). No transcript text | `ws/session.ts` `dispatchToolCall` |
| `Conversation` (`conversations`) | Durable thread; Redis holds the working copy | `memory/conversationStore.ts` |
| `Message` (`messages`) | Turn messages (`system`, `user`, `assistant`, `tool`) | `memory/conversationStore.ts` |
| `MemoryFact` (`memory_facts`) | Remembered preferences with `embedding vector(384)`, linked to the source message (`SetNull`) | `memory/memoryStore.ts` (raw SQL) |
| `Task` / `TaskStep` (`tasks`, `task_steps`) | One row per voice turn and per loop step (audit of turn shape) | `tasks/taskStore.ts` |
| `AutomationStep` (`automation_steps`) | One row per executed `computer_use_task` step; never stores screenshots | `automation/runner.ts` |

All user-owned tables cascade on user delete. `AutomationStep.deviceId` and `taskId` are plain columns (no foreign key), unlike `Task`.

## How it fits

- Accessed only through the shared client in `../src/db.ts`, except `MemoryFact.embedding`, which Prisma exposes as `Unsupported("vector(384)")`, so `memory/memoryStore.ts` uses raw SQL.
- `npm run postinstall` runs `prisma generate`; the Dockerfile copies `prisma/` before `npm install` for that reason.
- Related flows: [auth-and-sessions](../../docs/flows/auth-and-sessions.md), [memory](../../docs/flows/memory.md), [rate-limits-and-byok](../../docs/flows/rate-limits-and-byok.md). Architecture: `../../docs/CURRENT_ARCHITECTURE.md`.

## Migration rules (from CLAUDE.md and skill `db-migration`)

1. **`server/.env`'s `DATABASE_URL` is the real Neon database.** Never run `prisma migrate dev`, `migrate reset` or `db push` against it (reset and push are denied in project settings; `migrate dev` and `migrate deploy` ask first). Do not read or print `.env`.
2. **Develop against a throwaway pgvector container** (for example `pgvector/pgvector:pg16`), with `DATABASE_URL` exported in that shell only. Replay history with `migrate deploy`, then `migrate dev --name <what_changed>`, then `npm run typecheck && npm test`.
3. **Read the generated `migration.sql`.** Dropped or renamed columns/tables, type changes, and new NOT NULL columns without defaults are destructive: stop and confirm. The `migration-reviewer` agent can do an independent pass.
4. **Production does not auto-migrate** (the image runs `node dist/index.js` only). Additive change: migrate first, then deploy code. Breaking change: expand, deploy, contract over separate releases. Apply with `npm run prisma:migrate:deploy` only on an explicit go-ahead; if it hangs on the Neon pooled URL (pgbouncer and Prisma's advisory lock), use Neon's non-pooled string for that one command, then `npx prisma migrate status`.
5. **Never edit or delete an applied migration.** Commit `schema.prisma` and the new `migrations/<timestamp>_*` folder together.

## Invariants & gotchas

- The `vector` extension must exist before `memory_facts`; it is created in `phase2_memory`. A fresh local database needs a pgvector-capable image or the migration fails.
- Embedding dimension 384 matches `Xenova/all-MiniLM-L6-v2`; changing the model means a migration and re-embedding.
- Comments on `User.language` and the language migration still cite Llama 3.3 validation (stale; the chat model is now `openai/gpt-oss-120b`).
- `MemoryFact.lastUsedAt` is defined but no code in `server/src` writes it (unverified elsewhere).

## When you change X, also change Y

- A model/column: the code that reads it, `../src/auth/routes.ts` zod schemas if user-facing, `../docs/CHANGELOG.md` (skill `log-change`), and `docs/flows/*` that describe it.
- Allowed value sets stored as plain strings (`Device.platform`, `ToolInvocation.status`, `Task.status`, `TaskStep.kind`, `plannerProvider`): the TS unions in `auth/routes.ts`, `tasks/taskStore.ts`, `agent/providers.ts`. They are not enforced by the database.

## Tests

No schema tests. Application tests mock `db`; run `npm test` from `server/`. For a migration, the check is replaying history on a throwaway database (above).
