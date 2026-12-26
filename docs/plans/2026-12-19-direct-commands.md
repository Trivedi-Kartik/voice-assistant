# Plan: Direct voice commands (2026-12-19)

## Goal
Skip reasoning calls for exact English app, volume and reminder requests while retaining speech transcription and device validation.

## Facts checked
- `sed -n '106,230p' server/src/toolLoop.ts` lines 118–149 check cancellation and browser scripts before calling the model. Lines 212–224 dispatch client tools and record results.
- `sed -n '593,634p' server/src/ws/session.ts` lines 608–626 supply capabilities and authenticated call dispatch after handling pending responses. Use only a final user message.
- `rg -n 'set_reminder|control_media|open_app' server/src/tools/toolDefinitions.ts -A6` lines 38,101,119 define low-risk client tools. `cat agent/src/main/tools/setReminder.ts` lines 6–22 validate 1 through 10080 minutes and return a device reply.
- `sed -n '118,133p' agent/eval/ui-local-fixture.sh` currently scripts a reminder tool call.

## Cases
English whole command, punctuation, unsupported device or language, old clients, user cancellation, ambiguous compounds, missing tool, malformed durations, denied confirmations, tool failure and stale history. Do not repeat an uncertain action. Keep existing account and device gates. Preserve the negative workflow test by using an equivalent non-shortcut phrase in that scenario.

## Options (at least 2, usually 3)
1. Desktop offline speech recognition. Hundreds of lines plus model downloads and new consent handling. No cloud calls but needs hardware testing.
2. Deterministic routing after transcription. About 70 lines plus tests, no schema or protocol changes, zero LLM calls on matches. Requires connectivity.

## Decision
Choose 2 for this increment. No arbitrary app names, absolute times, commands from tool results, or shortcuts requiring approval. Existing planner handles other requests.

## Changes
- [x] Review finding: derive spoken replies from the command and success flag only. Never promote arbitrary device text to assistant history. Keep raw diagnostics in the tool audit.
- [x] Server parser and tool loop, status, docs. Roll back by removing the branch.
- [x] Test no-model dispatch over WS and via local Electron and real reminder store.

## Verification
- [x] Red first on old loop. Unit, WS and both verify scripts. Compare local provider requests and database totals. Mutate capability check in a scratch copy. Independent safety and contract review.

## Risks and open questions
Live STT and Windows volume keys unverified. No offline execution or cost claims.
