# Plan: restore the working computer-control path; Karvix 2 PC agent becomes an opt-in beta  (2026-12-12)

## Goal
Yesterday's build ran screen tasks through `computer_use_task`, and the user relied on it. Since commit dc36105 every
client that announces `pc_agent` loses `computer_use_task` and gets `pc_task` instead. The new engine is not
verified end to end, so tasks like the calculator broke. Restore the old path as the default for every user, and
offer `pc_task` only to users who switch on "Karvix 2 PC agent (beta)" in Settings.

## Facts checked
- `server/src/toolLoop.ts:101-106`: `pcAgent ? AGENT_TOOL_SCHEMAS : AUTOMATION_TOOL_SCHEMAS`. Confirmed: a `pc_agent`
  client never gets `computer_use_task`. (read in this session)
- `server/src/toolLoop.ts:152-156`: `pc_task` is refused when `!pcAgent`. Keep.
- `agent/src/main/index.ts:36-37`: `client_hello` always sends `["assistant_audio", "pc_agent"]`. Confirmed.
- `server/src/ws/session.ts` `client_hello` handler: `clientFeatures` is replaced on every hello, so a client can
  re-send hello after the user toggles the setting without reconnecting. Confirmed (read in this session).
- `agent/src/main/consent.ts:7`, `reminderStore.ts:15`: the desktop persists small settings with `electron-store`.
- `agent/src/renderer/components/SettingsPanel.tsx:139-171`: the planner settings card is the pattern for the toggle.
- `agent/src/renderer/i18n/types.ts` + 8 dictionaries: every key must be present in all 8 (TypeScript enforces it).
- Measured: `computer_use_task` schema ~229 tokens, `pc_task` ~162 tokens per request.
- Not checked yet: whether the old `computer_use_task` path itself still works on the current build (this is what the
  e2e run must show).

## Cases
- Old client (no `pc_agent`): unchanged; gets `computer_use_task` only.
- New client, beta off: announces no `pc_agent`; gets `computer_use_task` only. This is the default.
- New client, beta on: `pc_agent` announced; gets both `computer_use_task` and `pc_task`.
- User toggles while connected: send a fresh `client_hello` at once; the server replaces `clientFeatures`.
- Toggle off while a `pc_task` is running: the existing `cancelAgent` path must still run on the next turn; the
  server's `pc_task` is refused on the next turn (no `pc_agent`).
- Malformed or missing setting value in the store: treated as off.
- `assistant_audio` must always be re-sent with every hello (it sets `supportsServerAudio`).
- Other tenants: no per-user server state changes; the flag only lives on the device.
- Failure of `electron-store` read: default to off.

## Options
1. **Desktop-side flag, server offers both tools when `pc_agent` is announced (chosen).** Costs: one store key, one
   IPC pair, a Settings toggle with 3 strings in 8 languages, a server change to keep `computer_use_task` when
   `pc_agent` is present. Breaks: nothing for old clients. Leaves undone: the `pc_task` engine itself is still
   unverified; it is only offered to beta users.
2. **Server-wide environment flag (`PC_AGENT_ENABLED`).** Costs: a Render env change, no UI. Breaks: it is a global
   switch, not a user choice, so every user gets the same behaviour; it can't be turned on for one tester.
3. **Keep the swap, fix the new engine first.** Costs: a lot of work before anyone gets the working path back; the
   user has already said the current build is not acceptable. Not chosen.

## Decision
Option 1. It matches "opt-in beta in Settings", is per user, and the server change is one line. Option 2 is a
fallback if the Settings toggle proves too costly. Option 3 keeps the user without working screen control while the
new engine is still unverified.

## Changes
- `server/src/toolLoop.ts`: when `pcAgent`, offer `AUTOMATION_TOOL_SCHEMAS` **and** `AGENT_TOOL_SCHEMAS` (not instead).
- `agent/src/main/agent/pcAgentSetting.ts` (new): `isPcAgentBetaOn()`, `setPcAgentBeta(on)`, and
  `clientFeatures()` returning `["assistant_audio"]` plus `"pc_agent"` only when on.
- `agent/src/main/index.ts`: `client_hello` uses `clientFeatures()`.
- `agent/src/main/ipc/ipcHandlers.ts`: `pcAgent:get` / `pcAgent:set` (set re-sends hello when connected).
- `agent/src/preload/index.ts`, `agent/src/renderer/jarvis.d.ts`: expose `pcAgent.get/set`.
- `agent/src/renderer/components/SettingsPanel.tsx`: a toggle card.
- `agent/src/renderer/i18n/types.ts` + 8 dictionaries: `pcAgentTitle`, `pcAgentHint`, `pcAgentOn` (3 keys).
  The non-English strings are machine-written and need a native-speaker review.
- Docs: `docs/CHANGELOG.md`, `docs/testing/EVIDENCE.md`, `docs/PC_CONTROL_PLAN.md` (status), folder READMEs for the
  changed folders.

## Verification
- Failing test first, server: `server/src/toolLoop.test.ts` — with capabilities without `pc_agent`, tools contain
  `computer_use_task` and not `pc_task`; with `pc_agent`, both. Fails before the change (`computer_use_task` missing).
- Failing test first, agent: `agent/test/pcAgentSetting.test.js` — `clientFeatures()` contains `assistant_audio` always,
  `pc_agent` only when on, and a malformed store value means off.
- Commands: `npm run verify` in `server/` and `agent/`.
- Mutation check: revert the server change to the swap; `toolLoop` test must fail. Restore with `git diff` clean.
- Contract check: `contract-sync-checker` agent (features are a protocol contract).
- E2E against the running server (see evidence log): a real WebSocket session on localhost with a test account,
  for each of: old-style client (no `pc_agent`), beta-off client, beta-on client. Live Groq calls are needed; they
  spend the free quota and are recorded as manual.

## Risks and open questions
- Open question for the user: should beta users see `pc_task` alongside `computer_use_task` (chosen), or should
  beta replace it as today? Chosen: alongside, so the working path is never lost.
- The 3 new non-English strings need review.
- The `pc_task` engine is still unverified; the e2e runs must say which PC tasks passed and which failed.
