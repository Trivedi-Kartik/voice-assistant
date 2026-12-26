# Plan: Activity says "Answered" for a plain answer (2026-12-26)

## Goal
"What is twelve times twelve?" was answered correctly and Activity listed it as "Outcome unknown". A request that only needed words must say so, without calling anything done that was not.

## Facts checked
- `server/src/tasks/activity.ts` `outcomeFor`: a completed turn with no recorded action falls through to `unknown`.
- `agent/src/shared/activity.ts`: the installed app parses `outcome` with a fixed list. One new value makes the whole Activity screen fail there. Extra fields are dropped.
- `server/src/toolLoop.ts`: paused, cancelled, failed and unanswered turns are never `completed`; `session.ts` turns a lost step row into `failed`. **Wrong for approved notes, found in review:** that ending skipped the check, and a tool call written as text on every try also ended `completed`. Both fixed (`closeTask`, `leaked`).
- `toolLoop.ts` browser scripts ("scroll down") end as `completed` with no action recorded, also when the key press failed.

## Cases
Plain answer; failed, running, paused, stopped turn without actions (unchanged); only failures (unchanged); browser script that worked or failed; tool refused on this device (nothing ran, words only); old app with new server; new app with old server; the "check what changed" hint; eight languages; other accounts (query unchanged).

## Options
1. Send `completed` for these. No app change, but a false "I set it" without any action would read as "Completed".
2. New outcome `answered`. Breaks Activity in every installed app until it is updated.
3. Extra optional field `answered`, outcome stays `unknown`. Old apps keep today's text, new apps show "Answered".
4. Hide these turns. Loses the record that something was asked.

## Decision
3. Browser scripts are recorded as a `pc_task` action, so they are never "Answered". Rows of scripts saved before this change have no action and will read "Answered" until 20 newer ones push them out; not repaired.

## Changes
Server: `activity.ts`, `toolLoop.ts`. Agent: `shared/activity.ts`, `ActivityPanel.tsx`, `i18n/activityCopy.ts` (eight languages). No migration.

## Verification
Tests first: `activity.test.ts`, `routes.test.ts`, `toolLoop.test.ts`, `agent/test/activityPanel.test.js`. Then `npm run verify` in both packages, `npm run activity:real-db`, mutations of the rule, the old app's parser against the new answer, and the real app with real Groq.

## Risks and open questions
The label needs both the server deploy and a new app.
