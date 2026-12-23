# Plan: say so when a corrected append leaves the reminder unset

Tier 3 (WS turn flow and a user-facing message in 8 languages). Found by the tool-safety review of 2026-12-23.

## Problem

"Add … to notes.txt on my desktop and remind me in 21 minutes …" is planned in two halves: the note through `pc_task`, the reminder by the main model after the note. If the user corrects the destination ("Yes, but use revised.txt instead"), `session.ts` cancels the first task and starts a scripted corrected-append runner. That path ends the turn with the write result and never sets the reminder. The user is not told, so they find out when it never fires.

## Options

1. Speak one fixed sentence after the corrected append saying the reminder was not set. Small, no new action, no change to tool ordering.
2. Hold `set_reminder` until the write succeeds. Changes the tool loop and changes meaning: the reminder does not depend on the note.
3. Leave it.

Chosen by the owner (23 December): option 1. The reverse order (the model sets the reminder before the write is declined) is left alone.

## Design

- `startAgent` records `withReminder` on the runner when the request is the combined form (`isDesktopAppendWithReminder`) and no verified reminder was already set this turn. `session.ts` tracks that from `recordTaskStep("tool_call", "set_reminder", …)` using `verifiedReminder`, reset at the start of each turn. This keeps the sentence true when the model emitted `set_reminder` first.
- The corrected-append runner inherits `withReminder` from the runner it replaces.
- When a corrected-append runner finishes after an approved write, the spoken result gets `messages.appendReminderNotSet` appended. A decline speaks only the decline message.
- New key `appendReminderNotSet` in all 8 languages. Seven are machine translated and need native review.

## Cases and tests

1. Combined request, destination correction, yes: spoken result carries the verified write and the reminder-not-set sentence.
2. Combined request where `set_reminder` ran and was verified before `pc_task`, then a correction: no reminder-not-set sentence.
3. Standalone append with a correction (no reminder in the request): no reminder sentence (existing test keeps its exact assertions).
4. Every language has the new key (type check plus the i18n coverage test).

Mutation checks: drop the `withReminder` condition, drop the verified-reminder exception.
Reviews before finishing: `tool-safety-reviewer`.

## Not covered

Hosted run with a real model. Native review of the seven translations.
