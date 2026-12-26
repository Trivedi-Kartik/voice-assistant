# Plan: V5 — save and reuse a routine  (2026-12-23)

Tier 3 (data, new WS/IPC surface, a new way to start tool actions). **Owner decisions recorded below (23 December). Implementation has not started.** V5 is being planned while V4 acceptance is still open (Windows, physical microphones, pilot). The owner chose this on 23 December; V5 code must not be deployed before the V4 pilot passes, and pilot findings come first.

## Goal

A user can ask Karvix to remember a request they repeat ("save that as my morning notes routine") and run it later by name ("run my morning notes routine"). Saving happens only on request. The user can see what a routine does and which permissions it uses, disable it, and delete it. A run never reuses an earlier approval: every write, delete, click and reminder asks again, exactly as if the user had said the request fresh. Calendar integration is deferred until the local workflow passes.

## Facts checked

| Fact | Where | How checked |
|---|---|---|
| Approvals are per turn: a pending preview or confirmation is resolved only by the next voice turn, and a new `Task` row is created per turn. | `server/src/ws/session.ts` (`pendingConfirmation`, `activeAgent.waiting`, `createTask` at turn start); `server/src/tasks/README.md` "A paused turn … the resolving turn is a new Task" | read |
| Durable per-user data lives in Postgres with `onDelete: Cascade` from `User`; the closest precedent is `MemoryFact`. | `server/prisma/schema.prisma:221` (`MemoryFact`), `:172` (`Task`), `:192` (`TaskStep`) | `grep -n '^model '` |
| List and delete for per-user items are scoped in the query, deletes use one scoped `deleteMany` so foreign ids look like 404. | `server/src/auth/routes.ts:219` (`GET /me/memories`, cursor paged), `:246` (`DELETE /me/memories/:id`) | read |
| The renderer reads memories through a narrow bridge (`window.jarvis.getMemories`), the pattern for a Routines panel. | `agent/src/renderer/jarvis.d.ts:36`; `agent/src/shared/memories.ts` | grep |
| Reminders are client-local (electron-store), not server data. | `agent/src/main/reminders/reminderStore.ts:12-16` | read |
| Activity lists only allowlisted action names per task, so a permission summary can reuse it. | `server/src/tasks/activity.ts` | `server/src/tasks/README.md` (**unverified** in code for this plan: read `activity.ts` before building) |
| Tool schemas must stay small because the shared Groq key is capped, so a new model-visible tool has a cost. | `CLAUDE.md` "Keep action schemas small" | doc, not measured. **Unverified** how many tokens a `save_routine` tool would add |
| Plain-English phrases can be matched before the model (`directCommand`, `isStandaloneDesktopAppend`), English only. | `server/src/directCommand.ts`, `server/src/agent/desktopAppend.ts` | read |
| Hand-duplicated contracts (tool names, WS protocol, languages) must change on both sides together. | `CLAUDE.md` | doc |

## Cases

1. Save on request: "save that as my morning notes routine" after a successful request. Asks for a name if none was given; confirms the name and what will be saved before saving.
2. Save with nothing to save (no prior request in this session, or the last turn failed): say so, save nothing.
3. Save a request that was itself only a question or a refusal: refuse to save it.
4. Duplicate name: ask to replace or rename. Never overwrite silently.
5. Run by exact name, by near name, by a misheard name (e.g. "Morning notes" vs "morning note's"), and with two routines that sound alike: ask which, never guess.
6. Run a disabled or deleted routine: say it is off or does not exist; run nothing.
7. Run a routine whose first step needs a write: a normal preview and a fresh spoken yes. A yes from the earlier turn that saved it, or a previous run, approves nothing.
8. Run while another task is pending approval: refuse or cancel the old one, same as a new request today.
9. Stop, interrupt or decline mid-run: later steps do not run; the routine stays saved and unchanged.
10. A step in the run fails or is unverified: report only what is verified; offer to retry only the missing part (existing ledger behaviour).
11. The saved text drifts out of date (file renamed, app missing): the normal gates apply; the routine never "repairs" itself.
12. Prompt injection: the saved text is only the user's own transcript. It is never built from page, screen or file text. A routine created from a request that quoted untrusted text still stores only the user's words.
13. Another user: cannot list, run, edit or delete someone else's routine; foreign ids look like 404. Tenant isolation test.
14. Account deletion removes routines (cascade). A user with many routines: a cap per user (open question) and a clear message at the cap.
15. Old desktop clients (no routines feature): save and run are not offered; no crash. A device without `write_preview` cannot run a routine that needs it (existing refusal).
16. Non-English users: save, run and the new spoken strings in all 8 languages; trigger phrases for non-English are an open question.
17. Hosted dependency: Redis or Postgres down while saving or running: say it failed, change nothing.
18. Rate limits: a run counts as an ordinary turn against `DAILY_TURN_CAP` and the PC-task cap. Running a routine must not be a way around them.
19. No unattended runs: a routine never starts by itself (no schedule, no wake word trigger in V5), because an unattended run would have no one to give the spoken yes.

## Options

**A. Saved request, replayed through the normal turn path (server stored).**
A `Routine` row holds the name, the user's own request text (capped), an `enabled` flag and a short permission summary captured from the source task's allowlisted steps. "Run X" loads the text and feeds it into the same turn pipeline as if spoken, creating a new `Task`. Every gate (preview, confirmation, PC-agent safety, caps) applies unchanged.
- Cost: one Prisma model and migration, 3 REST routes (list, patch enable, delete), a detection step for the save and run phrases, a small Routines panel, i18n strings. Roughly the size of V3 plus the memory card.
- Breaks: nothing existing; replays are only as smart as the original request (no parameters).
- Leaves undone: multi-step templates, parameters, schedules, calendar.

**B. Saved structured steps (tool calls with arguments), executed directly.**
Store the sequence of tool actions and replay them without the model.
- Cost: a step schema, per-step permission model, versioning for tool changes, a new executor next to `toolLoop`.
- Breaks/risks: replays stale arguments (a file path, a URL) with whatever authority the first run had; widens the attack surface (a stored action list is a persistent payload); duplicates the confirmation logic; contradicts "never reuse a previous approval" in spirit.
- Leaves undone: nothing A does not, but at much higher cost and risk.

**C. Device-local routines (electron-store, like reminders).**
Store routines on the desktop and have the client send the stored text when the user runs one.
- Cost: no server migration; needs a new client-to-server message ("run this text as routine X"), local list/delete UI, local permission capture.
- Breaks/risks: the server cannot match "run my morning routine" without the client sending the text; no recovery on a new device; harder to test tenant isolation (it is trivial locally, but the server still has to trust a client-supplied request); the voice loop is server-driven, so this adds a second path into it.
- Leaves undone: cross-device use, server-side audit.

## Decision

**Option A, server stored.** It is the cheapest option that keeps every existing safety gate on the run path, because a run is just a turn. B is rejected because replaying stored actions is exactly the approval reuse V5 forbids. C is rejected as the primary design because the voice path is server-driven and the server must see the saved text to run it, but device-local storage stays a fallback if the owner later decides routines must never leave the machine.

Deliberately not done in V5: schedules and wake-word triggers (no unattended runs, case 19), parameters and templates, calendar, sharing routines between users, editing a routine's text by voice (delete and save again).

## Changes (proposed)

Server:
- `server/prisma/schema.prisma` + new migration: `Routine { id, userId (cascade), name, requestText, enabled, permissions (string[]), createdAt, updatedAt }`, unique per user and normalised name, index on `userId`. Additive only; apply before the server image, per the existing deploy rule.
- `server/src/routines/` (new, with README): store functions (create, list, setEnabled, delete, findByName) always scoped by `userId`; name normalisation and near-match; permission summary from a source task's allowlisted steps.
- `server/src/auth/routes.ts`: `GET /me/routines`, `PATCH /me/routines/:id` (enable or disable), `DELETE /me/routines/:id`, same scoped-query pattern as memories.
- `server/src/ws/session.ts` and a small matcher module: the first run after saving reads back the saved request and asks for a spoken yes before the normal previews (decision 3); detect "save that as my <name> routine" and "run my <name> routine" before the model (English first), speak a fixed confirmation, and on run re-enter the turn with the stored text. Per decision 4, English phrases only in V5.
- `server/src/i18n/messages.ts` and the confirmation prompts: new strings in all 8 languages (machine translated, flagged for native review).
- `server/src/protocol.ts` and `agent/src/shared/protocol.ts`: only if a routine event is needed for the panel (prefer plain REST like memories, so probably none).

Agent:
- `agent/src/main/ipc/ipcHandlers.ts`, `preload/index.ts`, `renderer/jarvis.d.ts`: `getRoutines`, `setRoutineEnabled`, `deleteRoutine` (three files, as the CLAUDE.md rule requires).
- `agent/src/renderer/components/RoutinesPanel.tsx` (new): name, the saved request, permissions, enable switch, delete with confirmation, empty state offering one example. Copy in all 8 languages.
- `agent/src/main/deviceCapabilities.ts`: a feature flag so old servers/clients simply do not offer routines.

Docs: folder READMEs, `docs/flows/routines.md`, CHANGELOG, tracker, EVIDENCE.

## Verification

Written before the code, each failing first:
- Server unit: name normalisation and near-match (two similar names return "ask which"); permission summary only contains allowlisted names; every store function is scoped by `userId`.
- Server integration (disposable Postgres, never production): user B cannot list, patch, run or delete user A's routine (404); deleting a user cascades; duplicate name handling; the cap.
- Server WS end to end (`server.e2e.test.ts`): save needs an explicit spoken yes; save with nothing to save; run of a routine whose request writes a file sends a preview and **no confirmed write without a new yes** (the headline safety test); a yes spoken before the run does not approve it; a disabled routine does not run; decline and stop mid-run run nothing more; a run consumes the daily turn cap.
- Agent: renderer panel tests (list, empty state, enable, delete confirmation, 8-language labels); IPC bridge test that the renderer only sees the three narrow calls.
- Contract check: `contract-sync-checker` after the change; i18n coverage test for the new keys.
- Mutation checks on safety code: make a run auto-approve its first preview; drop the `userId` scope from `findByName`; let a disabled routine run. Each must fail a test; restore with `cmp`.
- Hosted: Daily, first-time and non-English personas extended with "save routine" and "run routine" scenarios on real Groq (needs quota: key pool now has three keys). Record rates, not one pass. Windows, microphones and a pilot stay separate human steps.
- Commands: `npm run verify` in `server/` and in `agent/`; reviewers: `migration-reviewer`, `tool-safety-reviewer`, `security-reviewer`, `contract-sync-checker`.

## Decisions (owner, 23 December 2026)

Taken as recommended in the review of this plan.

1. **Storage:** server (Option A). Device-only storage stays the fallback if the owner later wants routines never to leave the machine.
2. **What is saved:** the user's last successful request, in their own words. Refuse to save a failed request or a plain question. A routine dictated from scratch is a later extension.
3. **First run:** the first run after saving reads back the saved request and asks for a spoken yes. Every later run goes straight to the normal previews. Every write, delete, click and reminder still gets its own fresh preview and yes on every run.
4. **Languages:** English voice triggers only in V5. Panel, spoken confirmations and errors in all 8 languages. Triggers for other languages follow after English has passed the hosted runs.
5. **Caps:** 20 routines per user and 512 characters per request, both easy to raise.
6. **Permissions shown:** derived from the source task's recorded steps and labelled "last time this used: …". It does not promise what the next run will do.

## Risks and open questions still open

1. **Product evidence.** The product plan says to test whether users repeat a routine across three days without prompting. V5 is built on that hypothesis until the pilot shows it. Build it, but do not release it widely before the pilot says so.
2. **V4 dependency.** The V4 pilot may change how previews and corrections work, and V5 runs go through them. Re-read this plan against the pilot findings before the first line of V5 code.
3. **Unverified facts above:** the allowlist in `server/src/tasks/activity.ts` as a source for permission summaries, and how many schema tokens a new model-visible tool would add (avoided by matching the phrases before the model).
4. **Translations** of the new strings are machine translated and need native review before real users.
