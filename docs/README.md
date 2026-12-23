# Karvix docs — index

**[Implementation tracker](IMPLEMENTATION_TRACKER.md)** covers current progress, next work, evidence and release checks.

Karvix is a real multi-tenant voice assistant: you speak, a hosted backend transcribes and runs a tool-calling LLM, and an Electron desktop client executes the tools on your machine. Strangers sign up and use it, so treat changes as production changes.

Start with **[CODEBASE_MAP.md](CODEBASE_MAP.md)** if you are new to the repo or an AI agent starting a task. Then read the doc that matches your work.

## Which doc to read

| Doc | What it is for | Trust level |
|---|---|---|
| [`CODEBASE_MAP.md`](CODEBASE_MAP.md) | One-page index: repo tree, folder purposes, flows, hand-duplicated contracts, reading order | Navigation |
| [`flows/`](flows/) | One end-to-end flow each: voice turn, tool execution and confirmation, auth and sessions, PC task agent, computer use, memory, TTS, rate limits and BYOK, desktop startup and IPC, i18n, adding things checklist | Verified against code |
| `server/**/README.md`, `agent/**/README.md` | What each source folder does, its invariants, and what to change with it | Verified against code |
| [`CURRENT_ARCHITECTURE.md`](CURRENT_ARCHITECTURE.md) | As-is architecture with file references | Partly stale: says no tests/CI and 9 tools (wrong); use `flows/` for current state |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | Design, security model and failure modes | Partly stale; check against code |
| [`TARGET_ARCHITECTURE.md`](TARGET_ARCHITECTURE.md), [`IMPLEMENTATION_ROADMAP.md`](IMPLEMENTATION_ROADMAP.md) | Planned refactor and its phases | Aspirational |
| [`PC_CONTROL_PLAN.md`](PC_CONTROL_PLAN.md) | Plan and status of the `pc_task` desktop agent | Mixed; check status lines |
| [`CAPABILITIES.md`](CAPABILITIES.md), [`CAPABILITY_MATRIX.md`](CAPABILITY_MATRIX.md) | What the assistant can do today | Plain-language status |
| [`SETUP.md`](SETUP.md) | Prerequisites, env var names, run, package, troubleshooting | Operational |
| [`CHANGELOG.md`](CHANGELOG.md) | Dated history of what was built and why (newest first) | Source of truth for what exists |
| [`TECH_DEBT.md`](TECH_DEBT.md), [`RISK_REGISTER.md`](RISK_REGISTER.md), [`SYSTEM_AUDIT.md`](SYSTEM_AUDIT.md) | Known problems and risks | Working records; some entries stale |
| [`adr/`](adr/) | Architectural decisions that should not be re-litigated | Decisions |
| [`diagrams/`](diagrams/README.md) | Mermaid diagrams: system design, ER model, voice-turn, tool confirmation, auth, PC task, dev workflow, module graph | Derived from code; update with the code |
| [`testing/`](testing/README.md) | Test layers, definition of done, and the evidence log (`EVIDENCE.md`) | Standard and record |
| [`plans/`](plans/README.md) | One plan per implementation, written before the code: facts, cases, options, decision | Working records |
| [`improvement.md`](improvement.md) | Log of our own mistakes and the rule each one produced | Read before a task |
| [`dependency-registry.md`](dependency-registry.md) | Every npm dependency, why it is there, its licence | Record |

Some older documents predate the vitest suite in `server/` and still say no tests exist. Where a document and the code disagree, the code wins; fix the document in the same change.

## Keeping docs current

- Plan before implementing (`docs/plans/`), test first, and record the evidence (`docs/testing/EVIDENCE.md`).
- Update docs in the same change as the code. The `log-change` skill lists what to touch (`.agent/skills/log-change/SKILL.md`).
- A folder's `README.md` follows the `folder-readme` skill's template.
- Never record secrets, connection strings or keys in docs.

## How it works (one paragraph)

You press a hotkey or click the mic and speak. The Electron client streams audio over a per-user WebSocket to the backend. The backend transcribes it (Groq Whisper), recalls relevant memories, and runs an LLM tool loop (Groq `openai/gpt-oss-120b`). Tool calls that need the OS go back to the desktop client, which executes them. Risky tools pause for a spoken yes or no. The final reply is spoken back. The full version is in [`flows/voice-turn.md`](flows/voice-turn.md).

## Quick start (local dev)

**Prerequisites:** Node.js 20+, a free [Groq API key](https://console.groq.com), a [Neon](https://neon.tech) Postgres database with pgvector, and an [Upstash](https://upstash.com) Redis database. Full steps are in [`SETUP.md`](SETUP.md).

```bash
# backend
cd server && npm install && cp .env.example .env
# fill in the required env vars listed in SETUP.md (never commit .env)
npx prisma migrate dev     # local/throwaway database only; see the db-migration skill
npm run dev

# desktop client, second terminal
cd agent && npm install && cp .env.example .env
npm run dev
```

Sign up with an email and password, accept the consent screen, then press **Ctrl+Shift+Space** or click the mic and try: *"Open Chrome and search best pizza in Ahmedabad."*

## Downloads

Installers are built by GitHub Actions (`.github/workflows/desktop.yml`):

- **Latest build of `main`** — the rolling `nightly` pre-release, refreshed on pushes that touch `agent/`.
- **Stable releases** — pushing a tag such as `v0.2.0` publishes a release that installed apps auto-update from.

Windows: `Karvix-Setup-<version>.exe` is unsigned, so SmartScreen shows a warning (*More info → Run anyway*). Linux: `chmod +x Karvix-<version>.AppImage`; if it will not start, run it from a terminal with `--no-sandbox` (see [`SETUP.md`](SETUP.md)). There is no Android or iOS app, because the tools (apps, screenshots, clipboard, computer control) only exist on a desktop.
