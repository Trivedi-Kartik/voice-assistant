# Code architecture: folder-level dependencies

These diagrams show which folders import which, derived from the relative `import ... from "./..."` statements in non-test `.ts` files under `server/src` and `agent/src/main`. An arrow `A --> B` means a file in A imports a file in B. The number on an arrow is the count of import statements, not files, so it measures coupling rather than line count. Self-imports inside one folder are omitted. Folders with no outgoing arrows are leaves. Re-run the grep in the source-of-truth section after moving files; the counts will drift.

## Server (`server/src`)

```mermaid
flowchart LR
  ROOT["server/src root files (index, toolLoop, llm, stt, rateLimit, protocol, db, redis, crypto)"]
  WS["ws/ (Session, WS server, userLock)"]
  AUTH["auth/ (routes, JWT, refresh, tickets)"]
  AGT["agent/ (Karvix 2 PC agent runner, planner, safety)"]
  TOOLS["tools/ (toolDefinitions, toolNames, schemas)"]
  I18N["i18n/ (languages, messages, confirmation)"]
  MEM["memory/ (pgvector facts, embeddings)"]
  TTS["tts/ (Google neural voice)"]
  AUTO["automation/ (legacy computer_use_task)"]
  TASKS["tasks/ (Task and TaskStep recording)"]
  VIS["vision/ (/vision routes)"]

  ROOT -- "1 import" --> WS
  ROOT -- "3 imports" --> TOOLS
  ROOT -- "3 imports" --> I18N
  ROOT -- "2 imports" --> AUTH
  ROOT -- "1 import" --> VIS
  ROOT -- "1 import" --> MEM
  ROOT -- "1 import" --> TASKS

  WS -- "13 imports" --> ROOT
  WS -- "4 imports" --> AGT
  WS -- "3 imports" --> I18N
  WS -- "2 imports" --> MEM
  WS -- "1 import" --> AUTH
  WS -- "1 import" --> TOOLS
  WS -- "1 import" --> TTS
  WS -- "1 import" --> AUTO
  WS -- "1 import" --> TASKS

  AUTH -- "11 imports" --> ROOT
  AUTH -- "1 import" --> I18N
  AUTH -- "1 import" --> AGT

  AGT -- "8 imports" --> ROOT
  AGT -- "2 imports" --> TOOLS
  AGT -- "1 import" --> I18N

  VIS -- "4 imports" --> ROOT
  VIS -- "1 import" --> AUTH

  TTS -- "3 imports" --> ROOT
  TOOLS -- "1 import" --> ROOT
  I18N -- "1 import" --> TOOLS
  AUTO -- "3 imports" --> ROOT
  MEM -- "2 imports" --> ROOT
  TASKS -- "1 import" --> ROOT
```

Reading the server graph:

- `ws/` is the orchestrator: it reaches into almost every feature folder. `Session` is the hub.
- `agent/` and `auth/` import root plumbing (`llm.ts`, `db.ts`, `crypto.ts`, `rateLimit.ts`). `auth/` also imports `agent/` once (unverified purpose, a single import; check before relying on it).
- `tools/` and `i18n/` hold the contract-bearing definitions (tool names, schemas, languages and prompts). `i18n/` imports `tools/`; `tools/` imports only root files.
- Most feature folders (`tts/`, `memory/`, `automation/`, `tasks/`, `tools/`) import root files and their own internals only. The cross-feature imports are: `agent/` to `tools/` (2), `agent/` to `i18n/` (1), `auth/` to `i18n/` (1), `auth/` to `agent/` (1), `i18n/` to `tools/` (1), and `vision/` to `auth/` (1, the middleware).
- Cycle to note: `ws/` and the server root files import each other (`ws/` to root 13, root to `ws/` 1). Checked by grep only; it does not show whether it causes an import-time problem.

## Desktop main process (`agent/src/main`)

```mermaid
flowchart LR
  MAIN["main root (index.ts, boot, window, tray glue)"]
  IPC["ipc/ (ipcHandlers, IPC contract with renderer)"]
  WSC["ws/ (connection to server)"]
  AUTHC["auth/ (authManager, tokenStore, deviceId)"]
  TOOLC["tools/ (client tool registry and one file per tool)"]
  CUA["tools/computerUse/ (screenshot and act sub-loop)"]
  AUTOC["automation/ (legacy automation client)"]
  AGTC["agent/ (PC agent device half: agentHost, skills, desktop, ui)"]
  BROW["agent/browser/ (Playwright dedicated profile)"]
  A11Y["agent/a11y/ (AT-SPI, UIA helper, portal)"]
  VOICE["voice/ (neural voice worker, model)"]
  TTSC["tts/ (native system speech)"]
  CUST["customApps/ (custom app picker and registry)"]
  REM["reminders/"]
  HOT["hotkey/ and wakeword/"]
  TRAY["tray/ and updater/"]
  SHARED["shared/ (protocol, toolContract, speech chunker)"]

  MAIN -- "1 import" --> SHARED
  MAIN -- "1 import" --> IPC
  MAIN -- "1 import" --> WSC
  MAIN -- "1 import" --> AUTHC
  MAIN -- "1 import" --> TOOLC
  MAIN -- "1 import" --> AGTC
  MAIN -- "1 import" --> AUTOC
  MAIN -- "1 import" --> VOICE
  MAIN -- "1 import" --> HOT
  MAIN -- "1 import" --> TRAY
  MAIN -- "1 import" --> REM

  IPC -- "1 import" --> MAIN
  IPC -- "1 import" --> WSC
  IPC -- "1 import" --> AUTHC
  IPC -- "1 import" --> AGTC
  IPC -- "1 import" --> AUTOC
  IPC -- "1 import" --> VOICE
  IPC -- "1 import" --> TTSC

  WSC -- "1 import" --> SHARED
  WSC -- "1 import" --> AUTHC
  AUTHC -- "1 import" --> MAIN

  TOOLC -- "3 imports" --> CUST
  TOOLC -- "1 import" --> CUA
  TOOLC -- "1 import" --> SHARED
  TOOLC -- "1 import" --> AUTHC
  TOOLC -- "1 import" --> REM

  CUA -- "3 imports" --> SHARED
  CUA -- "1 import" --> A11Y
  AUTOC -- "1 import" --> SHARED
  AUTOC -- "2 imports" --> CUA

  AGTC -- "3 imports" --> SHARED
  AGTC -- "3 imports" --> A11Y
  AGTC -- "1 import" --> BROW
  AGTC -- "2 imports" --> CUA
  AGTC -- "1 import" --> AUTHC
  AGTC -- "1 import" --> TOOLC
  BROW -- "1 import" --> SHARED
  BROW -- "2 imports" --> AGTC

```

Reading the desktop graph:

- `shared/` is a leaf: it imports nothing and is the hand-mirrored contract side that `server/src/protocol.ts` and `server/src/tools/toolNames.ts` must match.
- `tools/` is the client tool registry. It imports `customApps/`, `computerUse/`, `reminders/`, `auth/` and `shared/`.
- `agent/` (device half of `pc_task`) is the largest consumer of OS helpers: `a11y/`, `browser/` and `computerUse/`.
- `ipc/` is the only module that touches most feature folders on the way to the renderer; the renderer itself is not in this graph (it imports via `preload/`).
- Two real cycles: `agent/` and `browser/` import each other, and `auth/` imports the main root while the main root imports `auth/`. They are real imports that couple the folders.
- `wakeword/` imports `hotkey/` once. Both folders sit in one node above, so that edge is not drawn.

## Source of truth

Derived by grep of relative imports in non-test `.ts` files, grouped by folder pair (counts are import statements):

- `server/src/**/*.ts` (excluding `*.test.ts`), e.g. `server/src/ws/session.ts`, `server/src/agent/runner.ts`, `server/src/auth/routes.ts`, `server/src/tools/schemas.ts`
- `agent/src/main/**/*.ts` (excluding `*.test.ts`), e.g. `agent/src/main/index.ts`, `agent/src/main/ipc/ipcHandlers.ts`, `agent/src/main/tools/index.ts`, `agent/src/main/agent/agentHost.ts`
- `agent/src/shared/` (leaf, checked for outgoing imports)

Validation: read-only (two `flowchart` blocks checked by reading: `flowchart` keyword, quoted labels, no HTML). Not parser-validated in this pass. Counts were produced by a shell grep and are approximate to the nearest import line; treat them as indicative.
