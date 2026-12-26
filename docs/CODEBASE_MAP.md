# Codebase map

One-page index for a new developer or AI assistant. Verified against code on 2026-12-12. Folder READMEs are written alongside this file; if a link is dead the README has not been created yet.

Karvix is a multi-tenant voice assistant: an Electron desktop client (`agent/`) streams microphone audio to a hosted Node backend (`server/`), which transcribes, runs a tool-calling LLM loop, and sends tool calls back to the desktop to execute on the real OS. Treat it as production. The two packages are independent npm projects (no root `package.json`); run commands inside each.

## Repo tree

```
ai-bot/
  AGENTS.md                 guide for AI assistants (read first); CLAUDE.md is a symlink to it
  render.yaml               Render blueprint for the server (Docker)
  .agent/skills/            project skills (tool-neutral; .claude/skills symlinks here)
  .claude/                  read-only reviewer agents, shared settings
  .github/workflows/        desktop installers + Windows UIA smoke test
  docs/                     architecture, plans, changelog, this map; flows/ = end-to-end traces
  server/                   Express + ws backend, Prisma/Postgres(pgvector), Redis     -> server/README.md
    prisma/                 schema + migrations (production does not auto-migrate)
    src/
      index.ts env.ts db.ts redis.ts  boot, config, clients
      llm.ts stt.ts vision.ts groqErrors.ts groqKey.ts  Groq calls, error classes, key choice (BYOK)
      toolLoop.ts           bounded tool-calling loop, independent of WS
      rateLimit.ts crypto.ts privacyPolicy.ts protocol.ts asyncHandler.ts
      ws/                   WebSocket server, Session (the turn orchestrator), user lock     -> server/src/ws/README.md
      auth/                 signup/login, JWT, refresh rotation, WS tickets, auth limiter   -> server/src/auth/README.md
      tools/                canonical tool definitions + schemas derived from them          -> server/src/tools/README.md
      agent/                Karvix 2 PC agent: planner, runner, safety gate, providers      -> server/src/agent/README.md
      automation/           legacy screenshot-click sub-loop (computer_use_task)            -> server/src/automation/README.md
      memory/               pgvector facts, embeddings, conversation store                  -> server/src/memory/README.md
      tasks/                Task/TaskStep recording                                         -> server/src/tasks/README.md
      i18n/                 languages, messages, confirmation prompts, yes/no words         -> server/src/i18n/README.md
      tts/                  server-side neural speech (Google Chirp 3 HD)                   -> server/src/tts/README.md
      vision/               /vision/describe and /vision/locate HTTP routes                 -> server/src/vision/README.md
  agent/                    Electron desktop client (Windows, Linux)                         -> agent/README.md
    eval/ test/ scripts/    PC-agent eval harness, node:test suites, asset copy
    src/
      main/                 Node side: boot, WS client, tools, PC agent, OS access
        agent/              device half of pc_task (skills, UI, browser, a11y helpers)       -> agent/src/main/agent/README.md
        auth/               token manager, token store, device id                            -> agent/src/main/auth/README.md
        automation/         legacy automation client                                         -> agent/src/main/automation/README.md
        tools/              one file per client tool + computerUse/                          -> agent/src/main/tools/README.md
        ws/ ipc/ voice/ updater/ tray/ hotkey/ wakeword/ reminders/ customApps/         -> agent/src/main/<name>/README.md
      preload/              the only bridge (window.jarvis)                                  -> agent/src/preload/README.md
      renderer/             React UI: audio, components, i18n, state                         -> agent/src/renderer/README.md
      shared/               hand-mirrored contracts (protocol, tool names, speech chunker)   -> agent/src/shared/README.md
```

## Diagrams (`docs/diagrams/`)

Visual versions of the system design, the data model (ER), the main flows, the development workflow and the module graph. Start at `docs/diagrams/README.md`.

## Flow docs (`docs/flows/`)
| Doc | Question it answers |
|---|---|
| [voice-turn](flows/voice-turn.md) | Mic to spoken reply; continuous mode; cancel |
| [tool-execution-and-confirmation](flows/tool-execution-and-confirmation.md) | Tool kinds, capabilities, spoken yes/no gate |
| [auth-and-sessions](flows/auth-and-sessions.md) | Login, refresh rotation, WS ticket, session binding |
| [pc-task-agent](flows/pc-task-agent.md) | `pc_task` planner/safety/device loop |
| [computer-use-automation](flows/computer-use-automation.md) | Legacy `computer_use_task` |
| [memory](flows/memory.md) | Facts, embeddings, history, transcript storage |
| [tts](flows/tts.md) | Reply playback with the downloaded voice only |
| [rate-limits-and-byok](flows/rate-limits-and-byok.md) | Caps, encrypted user keys, Groq quotas |
| [desktop-startup-and-ipc](flows/desktop-startup-and-ipc.md) | Boot order, CSP, preload/IPC, packaging |
| [i18n](flows/i18n.md) | 8 languages, what each layer needs |
| [adding-things-checklist](flows/adding-things-checklist.md) | "I want to add X" file lists |

## Hand-duplicated contracts (no shared module, by design)
Server ships as a Docker image without `agent/` source, so these are mirrored by hand. Change both sides together.

| Contract | Agent side | Server side | Drift guard |
|---|---|---|---|
| Client tool names | `agent/src/shared/toolContract.ts` | `server/src/tools/toolNames.ts` | boot throws: `schemas.ts:77-88`, `tools/index.ts:29-36` (client tools only) |
| WS protocol types | `agent/src/shared/protocol.ts` | `server/src/protocol.ts` (+ runtime zod `ws/clientMessage.ts`) | none at runtime for server->client; `contract-sync-checker` agent |
| Supported languages | `agent/src/renderer/i18n/languages.ts` (+ dictionaries) | `server/src/i18n/languages.ts` (+ messages, prompts, words) | compiler only within each package |
| Tool risk levels | `agent/src/main/tools/types.ts` `RiskLevel` | `server/src/tools/toolDefinitions.ts` `RiskLevel` | none (agent value is inert) |
| Device capabilities vs tool ids | `agent/src/main/deviceCapabilities.ts` | `tools/schemas.ts` `toolSchemasForCapabilities` | none; a typo silently hides a tool |
| Client feature flags | `main/index.ts:37` `client_hello` | `ws/session.ts:92` `KNOWN_CLIENT_FEATURES` | none |
| Tool timeouts | `main/tools/index.ts:40-46` (10 s, 90 s override) | `ws/session.ts:93-100` (12 s, 90 s override) | none; server must be >= agent |
| Speech chunker | `shared/speechChunks.ts` | `tts/sentences.ts` | `tts.test.ts` covers server only |
| Risky shortcut list | `main/agent/guards.ts` `isRiskyShortcut` | `agent/safety.ts` `isRiskyShortcut` | `agent/test/guards.test.js`, `agent.test.ts` |
| PC-agent result/expectation/confirm kinds | `main/agent/skills.ts` `AgentActionResult`, `shared/protocol.ts` | `agent/types.ts`, zod in `agent/wsDevice.ts` | server validates agent responses |
| Platform enum | `authManager.ts:21` `currentPlatform` | `auth/routes.ts:27` | zod rejects unknown |
| TTS locale tables | `ttsPlayback.ts` `BCP47_LOCALE`, `neuralVoice.ts` `VOICES` | `tts/googleTts.ts` `TTS_LOCALES` | none |

## Start here (reading order)
1. `CLAUDE.md` (rules, commands, safety invariants).
2. This file, then `docs/flows/voice-turn.md` (the spine) and `tool-execution-and-confirmation.md`.
3. Code in order: `server/src/ws/session.ts` (`runTurn`), `server/src/toolLoop.ts`, `server/src/tools/toolDefinitions.ts`, `agent/src/main/index.ts`, `agent/src/renderer/App.tsx`.
4. `auth-and-sessions.md` before touching identity, tokens or WS setup.
5. `pc-task-agent.md` plus `docs/PC_CONTROL_PLAN.md` before touching anything under `server/src/agent/` or `agent/src/main/agent/`; re-read the safety invariants first.
6. `docs/CHANGELOG.md` (newest first) for why things are the way they are; "Real bug, caught by..." comments in source explain load-bearing oddities.
7. `adding-things-checklist.md` when you are about to add something; run the matching skill.

## Doc trust levels
Trust order: the code, `docs/CHANGELOG.md`, `docs/flows/*`, then `CURRENT_ARCHITECTURE.md` and `ARCHITECTURE.md` (partly stale: they say there are no tests, no CI, no auth rate limiting, 9 tools only, browser/`spd-say` as the only TTS, and a ~610-line `session.ts`, which is now ~760). `KARVIX_2_MASTER_BUILD_DOCUMENTATION.md` and `TARGET_ARCHITECTURE.md` describe intent, not the current state.

## Safety reminders for assistants
Never read `.env` files or print secrets. `server/.env` points at real Neon/Upstash instances: no `prisma migrate dev/reset` or `db push` against it. Never run screen-capturing tests with secrets visible (screenshots go to a third-party model). The PC-agent eval spends the shared Groq daily quota.
