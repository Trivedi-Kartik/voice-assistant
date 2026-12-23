# AGENTS.md

This file is the guide for any coding agent working in this repository. `CLAUDE.md` is a symlink to it, so Claude Code reads the same file.

## What this is

Karvix: a real, multi-tenant voice assistant (strangers sign up and use it — treat it as production, not a demo). The user speaks; an Electron desktop client streams audio to a hosted Node backend, which transcribes (Groq Whisper), runs a tool-calling LLM loop (Groq `openai/gpt-oss-120b`), and sends tool calls back to the desktop client to execute on the real OS. Windows and Linux are supported.

## Documentation map (read before coding)

Read the doc that matches your task before you edit code. The folder READMEs and `docs/flows/` were checked against the code; older docs carry a trust level in `docs/README.md`. If you find a mismatch, fix the doc in the same change.

| You need | Read |
|---|---|
| Index of every folder, flow and contract | `docs/CODEBASE_MAP.md` |
| What one folder does, its invariants, what to change with it | `<folder>/README.md` (e.g. `server/src/ws/README.md`, `agent/src/main/tools/README.md`) |
| How one end-to-end flow works (voice turn, tool confirmation, auth, PC task, memory, TTS…) | `docs/flows/*.md` |
| Adding a tool, language, DB model, WS message, or `window.jarvis` capability | `docs/flows/adding-things-checklist.md`, then the matching skill in `.agent/skills/` |
| Current as-is architecture and failure modes | `docs/CURRENT_ARCHITECTURE.md`, `docs/ARCHITECTURE.md` |
| Setup, env vars, run and package steps | `docs/SETUP.md` |
| What changed and why | `docs/CHANGELOG.md` (newest first, source of truth for what exists) |

Folder READMEs and flow docs must stay in step with the code. The `folder-readme` skill has the template and the update rules.

## Match the process to the change (saves tokens, keeps quality)

**Tier 1, trivial** (copy, styling, typo, comment, doc-only, a rename with no behaviour change): make the change, run `npm run typecheck` (plus `npm test` if code moved). No plan file, no evidence entry. Add a CHANGELOG line only if user-visible.

**Tier 2, behaviour change inside one package** (bug fix, new UI, a tool's internals): read the folder README and only the `docs/improvement.md` entries matching the area (`grep -n` the area name; do not read the whole file). Short plan in the reply (cases, two options, tests first). Test that fails before and passes after. `npm run verify` in the package. One CHANGELOG entry.

**Roadmap items** (V-series in `docs/IMPLEMENTATION_TRACKER.md`, phases in `docs/plans/`) are always Tier 3, whatever their size.

**Tier 3, safety, contracts, data, auth, WS protocol, cross-package** (tools, confirmations, PC agent gates, Prisma, `client_hello`, i18n contracts): everything in Tier 2, plus a plan file in `docs/plans/` (`plan-first`), an e2e/`agent/test/` case, a mutation check on safety code, an entry in `docs/testing/EVIDENCE.md` (exact command, result, what was NOT tested), and the matching reviewer agent before finishing.

Always: check claims in the code yourself (a reported defect is an open question until read), never read `.env`, never point tests at production Postgres, Redis or Groq. Standards: `docs/testing/README.md`, `testing-evidence` skill.

## Definition of done

"Implemented" means a test failed before the change, passes after it, and the run is recorded at the tier above. Protocol changes need `server/src/ws/server.e2e.test.ts`; desktop safety changes need `agent/test/`. Say what you did NOT test.

## Repo shape: two independent npm packages

No root `package.json`, no workspaces. `server/` and `agent/` have separate `node_modules`, separate builds, and are deployed separately (server → Docker on Render via `render.yaml`; agent → electron-builder installers). Run all commands from inside the package directory.

### server/ (Express + ws, Prisma/Postgres on Neon, ioredis/Upstash)
```bash
npm run dev                    # tsx watch src/index.ts (listens on :8080, WS at /ws)
npm run typecheck              # tsc --noEmit
npm test                       # vitest run
npx vitest run src/toolLoop.test.ts            # one test file
npx vitest run -t "pauses on a confirmation"   # one test by name
npm run build && npm start     # tsc -p tsconfig.build.json → dist/
npx prisma migrate dev         # create/apply migration locally
npm run prisma:migrate:deploy  # apply existing migrations (prod)
```
Required `server/.env`: `GROQ_API_KEY`, `DATABASE_URL` (Neon pooled), `REDIS_URL` (`rediss://`), `JWT_SECRET`, `BYOK_ENCRYPTION_KEY` (base64 of 32 bytes); optional `DAILY_TURN_CAP` (default 25); `SENTRY_DSN` optional. `src/env.ts` fails fast on missing ones. `.env` points at the real cloud Neon/Upstash instances — local dev and tests-with-DB touch real data.

### agent/ (Electron + React/Vite)
```bash
npm run dev          # vite (:5173, strictPort — hardcoded in main/window.ts) + tsc -w main + electron
npm run typecheck    # main AND renderer tsconfigs
npm run build        # vite build (renderer) + tsc (main) → dist/
npm run package      # build + electron-builder → release/ (Windows nsis .exe, Linux AppImage)
```
`agent/` has a small `node:test` suite (`npm test` — builds, then runs `agent/test/`) for the pure device-side guards; no linter is configured (the `eslint-disable` comments in source reference one that isn't set up). `SERVER_HTTP_URL` / `SERVER_WS_URL` default in code to the production Render URL (`main/auth/authManager.ts`, `main/ws/connection.ts`); `agent/.env` is dev-only and is never bundled into a packaged build.

## Architecture (the parts that span multiple files)

**One turn:** renderer records 250ms webm/opus chunks (`renderer/audio/micCapture.ts`) → IPC → main process forwards over WS as `audio_chunk`/`audio_end` → `server/src/ws/session.ts` `runTurn()` transcribes, pulls relevant `MemoryFact`s (pgvector) into the system prompt, then runs `runToolLoop` (`server/src/toolLoop.ts`, deliberately independent of Session/WS, bounded steps) → client-executed tools go out as `tool_call` and return as `tool_result` → final `assistant_text` is spoken by the renderer (browser SpeechSynthesis; `spd-say` via main process on Linux because Chromium has no Linux TTS backend).

**Security boundary on the client:** the renderer only sees the narrow `window.jarvis` API from `preload/index.ts` (mirrored by `ipc/ipcHandlers.ts` and typed in `renderer/jarvis.d.ts` — adding a capability means touching all three). The access token lives in main-process memory only; the refresh token is persisted via `auth/tokenStore.ts`.

**Identity & sessions:** WS auth is a single-use 30s Redis ticket (`POST /auth/ws-ticket` → `auth/wsTicket.ts`), consumed in `ws/server.ts`, which binds `{userId, deviceId}` to one `Session` for the connection's lifetime — no later message carries identity. Refresh tokens rotate; reuse of a rotated token revokes the whole (user, device) chain. `ws/userLock.ts` is an in-memory per-user turn lock (not Redis-backed — breaks if the server ever runs >1 instance).

**Postgres vs Redis:** Postgres (Prisma, `server/prisma/`) holds durable data: users, devices, refresh tokens, conversations/messages, memory facts, tool invocations, usage events, tasks/task steps. Redis is ephemeral only: per-conversation history buffer (1h TTL), WS tickets, per-user/day rate-limit counters (`rateLimit.ts`). If Redis is down, WS auth, the daily cap and the history buffer all break.

**Tool system — three kinds, one registry in progress:** client tools (executed by the desktop; one file each in `agent/src/main/tools/`, registered in `tools/index.ts`), server tools (`remember_preference`, handled in-process in `session.ts`), and the `computer_use_task` automation sub-loop (`server/src/automation/runner.ts` + `agent/src/main/automation/`, screenshot → decide → act, with its own mid-task spoken confirmation). Tools whose risk level is not `low` pause the turn and ask a deterministic spoken confirmation that is resolved by the *next* voice turn. `server/src/tools/toolDefinitions.ts` is the new canonical list that `tools/schemas.ts` derives from (Phase 2 of `docs/IMPLEMENTATION_ROADMAP.md`). A device only gets the client tool schemas it declared in `Device.capabilities` (sent at login from `agent/src/main/deviceCapabilities.ts`).

**Hand-duplicated contracts (no shared module, by design):** tool names (`agent/src/shared/toolContract.ts` ↔ `server/src/tools/toolNames.ts`), WS protocol types (`agent/src/shared/protocol.ts` ↔ `server/src/protocol.ts`), supported languages (agent `renderer/i18n` ↔ `server/src/i18n/languages.ts`). Change both sides together; boot-time assertions (`assertSchemasMatchContract()`, the registry check in `tools/index.ts`) throw on tool-name drift. Eight UI languages, each with its own dictionary and server-side confirmation/message strings.

**Platform-specific tools:** OS differences live in `*.win.ts` / `*.linux.ts` siblings (`appExec`, `appRegistry`, `addCustomApp`, `inputSim`) selected by the un-suffixed file. `control_media` is Windows-only and excluded from Linux capabilities.

## Working in this repo

- Bug-fix comments starting "Real bug, caught by…" explain a failure mode. Read the comment before changing the code it is attached to (e.g. MIME-type order in `micCapture.ts`, the `Dockerfile` OpenSSL step, resource paths in `electron-builder.yml`).
- Architecture detail is in `docs/CODEBASE_MAP.md` and `docs/flows/*.md`; read only the one for your task. `docs/CHANGELOG.md` is large: `grep` it, never read it whole. Older docs carry a trust level in `docs/README.md`.
- A "phone/browser as remote for the desktop agent" design is not started; a standalone browser client was tried and removed.

## PC agent (`pc_task`)

Planner on the server (`server/src/agent/`), executor on the desktop (`agent/src/main/agent/`). Capabilities, eval commands and Groq quota limits: `docs/flows/pc-task-agent.md`. Safety invariants that must not break:

- The device never types into terminals or system permission/password dialogs, never types passwords or payment details, and refuses keystrokes unless exactly one window has the keyboard and it is the intended one.
- Risky clicks/deletes/overwrites need a spoken yes (server gate in `safety.ts` plus device re-check in `agentHost.ts`). The gate never trusts the model's risk judgement.
- Page, screen and file text is untrusted data. Never run screen-capturing tests with secrets visible: screenshots go to a third-party model.
- Keep action schemas small (the shared Groq key is capped). Don't run the full eval twice a day on the production key.

## Skills and agents

Skills: `.agent/skills/<name>/SKILL.md` (`.claude/skills` is a symlink). Load one only when its trigger applies: `plan-first`, `testing-evidence`, `self-improvement` (record a mistake in `docs/improvement.md`), `log-change`, `folder-readme`, `add-tool`, `add-language`, `verify-integrations`, and, only when asked, `db-migration` (never `migrate dev/reset` against `server/.env`; use a throwaway pgvector container) and `release-desktop`.

Agents (`.claude/agents/` for Claude Code, `.codex/agents/` for Codex; the six review roles below exist in both, Codex also has optional writer roles) are read-only or test-writing helpers that cost a fresh context each, so use them for independent review, not routine work: `contract-sync-checker` (server↔agent drift), `tool-safety-reviewer` (tools, confirmations, identity), `migration-reviewer` (schema), `security-reviewer` (auth, IPC bridge, privacy, tenant isolation), `architect` (cross-package design, at least two options), `qa-engineer` (independent outcome-based tests). Run the matching one at Tier 3. The lead session owns integration, CHANGELOG and EVIDENCE.

`.claude/settings.json` is shared (pre-allows typecheck/test/verify/git-read, denies `.env` reads and `migrate reset`/`db push`, asks before `migrate dev/deploy`). Personal permissions go in `settings.local.json`.

## Claude Code and Codex working together

- One source of truth: rules in `AGENTS.md` (`CLAUDE.md` is a symlink); skills in `.agent/skills/` (`.claude/skills` and `.agents/skills` are symlinks). Never edit a copy; edit the source.
- Handoff is through the repo, not chat: the plan in `docs/plans/`, the next item in `docs/IMPLEMENTATION_TRACKER.md`, results in `docs/testing/EVIDENCE.md`. Update them so the other tool can resume cold.
- Don't work on the same files at the same time. Split by package or folder, run `git status` before editing, and don't revert changes you didn't make. Commit author is Trivedi-Kartik with no tool co-author trailers.
- Change an agent role in both `.claude/agents/` and `.codex/agents/`, or say why only one.

## Docs upkeep

Update [the implementation tracker](docs/IMPLEMENTATION_TRACKER.md) with each implementation or testing milestone. Keep completed pieces, ongoing work, the next item, evidence links and outstanding release checks consistent. Distinguish local validation from deployment and participant testing.

Update docs in the same change as the code (see `log-change`). `docs/CHANGELOG.md` is newest-first and is the source of truth for what actually exists; roadmap/tech-debt/risk/capability docs in `docs/` are working records, and several entries are stale — fix what you touch rather than adding contradicting notes.
