# Review and forget saved preferences

## Goal
Let people see and remove the individual preferences Karvix uses in future conversations. Keep private text hidden until requested.

## Facts checked
- `cat server/src/memory/memoryStore.ts` lines 17–24 assign UUIDs and store text and its embedding in one row. Lines 36–47 retrieve from user-scoped rows. `grep -A17 'model MemoryFact' server/prisma/schema.prisma` shows the user index and optional source message.
- `head -32 docs/flows/memory.md` separates saved facts, working history and transcripts. Deleting a fact will not erase those other records or recall an in-flight prompt.
- `sed -n '122,139p' agent/src/main/auth/authManager.ts` and `rg -n getUsage agent/src` show the authenticated read and narrow bridge. No tokens in the renderer.
- `sed -n '205,224p' agent/eval/ui-local-fixture.sh` uses disposable Postgres, Redis and a local server.

## Options
1. Add a voice command for deletion. More cross-package tooling and ambiguity about which record was selected. Not appropriate for private review.
2. On-demand Settings card with a bounded API, per-record confirmation and hide control. About 200 lines plus translations and tests. No new dependencies, migration, external service or model calls.

## Decision and cases
Choose 2. Use token identity exclusively. Page through 20 records with a UUID keyset. Select only IDs and plain text, never embeddings or source messages. Reject malformed IDs and cursors, and scope deletes by both owner and ID. Give the same result for a missing or foreign ID. Prevent stale responses after session change, prevent duplicate clicks, keep the chosen row visible for confirmation, support cancel and hide, and reload after failures. Empty, unavailable, old-server and long/untrusted text states, eight locales and both themes. Deletion is permanent. Rolling back the UI cannot restore deleted rows. No bulk deletion, passive listing or rewriting history.

## Safety review refinement
The first UI-only confirmation could be skipped by direct bridge invocation. Keep one confirmation, owned by main. Re-read the exact record from the authenticated endpoint with a validated id, display trusted localized dialog controls and plain record text, and recheck the session after approval. Cancel by default, reject concurrent requests. The alternative of retaining an additional renderer confirmation creates two prompts without strengthening the main gate. Fail direct IPC tests on cancellation and session changes before the fix. Stub only the native dialog response in the isolated Electron test.

## Verification
First reproduce missing API and Settings controls. Exercise authentication, account isolation, pagination, argument validation, failure handling, cancel and confirmation. Run both package verify scripts, build renderer, test a seeded fact end to end in the disposable Linux Electron fixture, mutation-check ownership in scratch, review and record limits.
