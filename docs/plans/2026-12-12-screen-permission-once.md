# Plan: remove the per-task screen-permission loop  (2026-12-12)

## Goal
Every new task that needs the screen asks "may I look at your screen?" again, and the old path asks "Go ahead?" on every
screen use. Users get stuck in that loop. Make screen permission a single device-level setting, granted by default and
revocable in Settings. Delete and other risky-step confirmations stay exactly as they are.

## Facts checked
- `server/src/agent/runner.ts:96` `screenConsent` is per task (never persisted). `:251` asks for consent on the first
  `screen_*` action of every task. Read this session.
- `server/src/toolLoop.ts` / `ws/session.ts`: `CONFIRMATION_PROMPTS["computer_use_task"]` makes every old-path screen use
  pause for a spoken yes (`i18n/confirmationPrompts.ts:18`). Read this session.
- `agent/src/main/agent/screen.ts:23,39`: the device refuses screen actions without `consented` (defence in depth). Keep.
- `agent/src/main/agent/pcAgentBetaStore.ts`: the device stores its switches with electron-store; `clientFeatures()` in
  `agent/src/main/agent/pcAgentBeta.ts` builds the hello features. Read this session.
- The 2026-11 privacy incident (screen with credentials sent to a vision model) is the reason screenshots are a
  consent matter at all. The disclosure stays in the Settings text.

## Cases
- Default user, first screen task: no prompt. Screen actions allowed.
- User turns the setting off: the screen-permission prompt comes back for each task (old behaviour), and the device
  still refuses screen actions without consent.
- Setting read fails: treated as granted only if the stored value is explicitly true; corrupt/missing → default (granted).
  Decision: default is granted (user's request), a stored `false` is respected.
- Old client (no `screen_ok` feature): unchanged (still asks).
- Delete / overwrite / outbound steps: still need a spoken yes (not part of this change).
- Client claims `screen_ok` on a machine where the user never saw the setting: out of scope (the device is the user's
  own machine; the server already trusts the client's features for the beta switch).

## Options
1. **Device setting "screen permission", default on, sent in client_hello as `screen_ok` (chosen).** Costs: one store key,
   one Settings toggle (3 strings x 8 languages), server reads a feature. No DB migration. Reversible by the user.
2. **Full server-side memory of consent (DB column).** Costs: a migration needing approval; still asks once per user.
   Rejected for now: the user asked to remove the barrier, and this keeps one prompt.
3. **Silent everything (no setting at all).** Costs: no way for a user to turn screen use off; privacy trade-off on a
   multi-tenant product. Not chosen; the Settings switch is the minimum honest version.

## Decision
Option 1. Open question for the user: should the default be on for all users, or should first use show a one-time
disclosure? The current plan is default on with the disclosure text in Settings.

## Changes
- agent/src/main/agent/pcAgentBeta.ts: `screenPermissionOn(value)`: default true; only explicit false turns it off.
  `clientFeatures(beta, screenOk)` adds `screen_ok` when on.
- agent/src/main/agent/screenPermissionStore.ts (new): electron-store, get/set.
- agent/src/main/index.ts, ipc/ipcHandlers.ts, preload, jarvis.d.ts, SettingsPanel.tsx, i18n (3 keys x 8).
- server/src/ws/session.ts: KNOWN_CLIENT_FEATURES gets `screen_ok`; passes `screenAllowed` into AgentRunner; skips the
  `computer_use_task` confirmation when `screen_ok` is present.
- server/src/agent/runner.ts: `screenConsent` initialised from `opts.screenAllowed`.

## Verification
- Failing tests first:
  - server `agent.test.ts`: runner with `screenAllowed: true` performs a `screen_*` action without a confirm pause (fails now).
  - server `toolLoop.test.ts`: with `screen_ok`, a `computer_use_task` call is not paused for confirmation (fails now).
  - agent `pcAgentBeta.test.js`: default screen permission is on; `false` turns it off; `screen_ok` in hello only when on.
- Mutation: remove `screenAllowed` from the runner init → the runner test must fail again.
- Keep the delete-confirmation tests green (they must still pause).
- Live: matrix P4 (yes → delete) and the screen case re-run; UI check of the toggle (separate step).

## Risks and open questions
- Default-on screen use sends screenshots to a third-party vision model without a per-task question. Decide: keep
  default on, or add a one-time disclosure. Not decided here.
