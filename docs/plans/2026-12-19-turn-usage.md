# Plan: Groq usage per voice turn (2026-12-19)

## Goal
Record observed Groq usage for pilot sizing without new requests, billing changes or schema changes.

## Facts checked
- `rg -n 'recordUsage|finishTurnEarly' server/src/ws/session.ts` lines 525–658 record an empty delta after history persistence. Lines 344–369 already wrap each accepted turn.
- `sed -n '62,95p' server/src/rateLimit.ts` lines 64–88 increment turn count unconditionally. `sed -n '90,106p' server/prisma/schema.prisma` shows integer counters per user and UTC day.
- `rg -n 'completion.choices' server/src/{llm,vision,automation/vision}.ts` lines 107, 40/99 and 94 consume provider results. Whisper uses verbose JSON (stt.ts lines 39–55). Actual live account metadata unverified.

## Cases
Separate overlapping users and sequential turns. Aggregate nested planner calls and successes following retries. Ignore absent, negative, malformed or out-of-range values. Round positive duration up per response to integer seconds. Keep silence, errors and cancellation from increasing completed turn count but record returned usage. No DB write on rejected empty turns. Do not block speech on DB outage. Count Groq BYOK but exclude unrelated providers. Group by UTC flush day. Late responses after settlement and independent HTTP vision requests remain out of scope.

## Options (at least 2, usually 3)
1. Pass callbacks through every tool, planner and agent. Several hundred lines with paused-task lifecycle risk. No migration or API cost.
2. Node AsyncLocalStorage per accepted turn. Around 100 lines plus tests, no migration or extra API calls. One best-effort daily upsert per turn with usage or completion. Requires awaited work to stay in the async context.

## Decision
Choose 2. Collect numbers only. Retain Redis enforcement separately. No invoice claims because keys, models and prices are mixed.

## Changes
- [x] Instrument server Groq adapters, session wrapper and daily upsert. Roll back together without deleting data.
- [x] Add independent unit tests and compare actual Postgres totals with fixture responses.

## Verification
- [x] Red before changes, both package verify scripts, isolated Electron and real stores, scratch isolation mutation and independent review.

## Risks and open questions
Provider billing minima differ from rounded duration. Future spend estimation needs per-model and payer separation. Never report unobserved usage as a measured zero cost.
