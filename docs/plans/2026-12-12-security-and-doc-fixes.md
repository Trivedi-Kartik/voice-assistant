# Plan: device ownership fix, language refresh, language coverage test, doc corrections  (2026-12-12)

## Goal
Close the cross-account device overwrite found in `/auth/login`, make a language change apply on the next turn instead of the next reconnect, stop the add-language process from missing touch points, and correct the stale statements in the docs and comments.

## Facts checked
- `server/src/auth/routes.ts:35-44` `upsertDevice` does `where: { id: deviceId }` and updates `deviceName/platform/capabilities` without checking `userId`. Called from `/signup` (`:76`) and `/login` (`:98`). `issueSessionTokens` then issues a refresh token with the caller's `userId` and the foreign `deviceId`.
- `server/src/ws/server.ts:83` checks only `device` exists and `revokedAt` is null. It does not compare `device.userId` with `identity.userId` from the ticket.
- `Device.revokedAt` is read at `ws/server.ts:83` and in no code path sets it (grep).
- `server/src/ws/session.ts:357` `checkAndConsumeTurn` runs before `transcribeAudio` at `:369`; silent recordings consume a turn and one STT call.
- `Session.language` is `private readonly` (`session.ts:164`), set once at connect; `/me/language` changes the user row only.
- Client never sends `resume`: `grep 'type: "resume"'` in `agent/src/main` finds nothing; the type exists only in `agent/src/shared/protocol.ts:10` and `server/src/protocol.ts:10`.
- Thai (`th`) touch points found by grep: server `i18n/{languages,messages,confirmation,confirmationPrompts}.ts`, `agent/confirmPrompts.ts`, `groqErrors.ts`, `tts/googleTts.ts`, `tts/sentences.ts`; agent `shared/speechChunks.ts`, `renderer/i18n/{languages,index}.ts`, `renderer/i18n/dictionaries/th.ts`, `renderer/audio/ttsPlayback.ts`. `add-language` skill lists about half of these.
- Baseline: `server` 153 tests pass after the new e2e file; `agent` 11 pass.
- **Unverified:** whether any production device row already has a refresh token whose `user_id` differs from `devices.user_id`. Read-only audit SQL is in "Risks".

## Cases (device ownership)
1. Login/signup with a `deviceId` owned by another user → must not change that row, must not issue tokens.
2. Same user re-logs in on the same device → works and refreshes the device row (current behaviour, keep).
3. New device id → creates row (keep).
4. Signup for a new email with an existing foreign device id → rejected.
5. WS ticket whose `userId` does not own `deviceId` (e.g. a forged/old ticket) → closed `4401`.
6. Revoked device → still closed (keep).
7. Refresh flow: unchanged (it already keys on the stored `userId`+`deviceId`).

## Options — device ownership
- **A. Reject a foreign `deviceId` at upsert (409) and add an ownership check at WS connect.** Small, no migration, no client change. Leaves the global-unique `id` (two accounts can never share a device id), which is the intended model because a device UUID is generated per install.
- **B. Server-issued device id on each login**, client maps its install to a server row. Removes the trust in client UUIDs entirely. Needs a migration, a client change and a new login protocol. Too large for this fix.
- **C. Composite primary key `(userId, deviceId)`** on `devices` and foreign keys from `refresh_tokens`, `tool_invocations`, `tasks`. Correct by construction, but a production schema migration touching three tables and needing `migration-reviewer`. Deferred; recorded as tech debt.
**Decision: A now, C as a documented follow-up.** A closes both the write path and the WS path; B and C are recorded as the options for a later migration.

## Options — language change applies late
- **A. Re-read `user.language` at the start of each turn** (one indexed primary-key lookup per turn). Always consistent, no protocol change, cost is negligible next to an LLM call.
- **B. Server pushes a `settings_changed` message** from `/me/language` to every open session of that user. Needs a user→sessions registry, which does not exist and would break if the server runs more than one instance (already a known limit of `userLock`).
- **C. Client reconnects after a language change.** Works, but drops in-flight state and is a UX regression.
**Decision: A.** It is the simplest correct option and uses the existing per-turn database access.

## Options — daily cap spent on silent recordings
- **A. Refund the turn when the transcript is empty.** Rejected: the Whisper call has already been paid for, so a refund lets silent recordings run up cost for free.
- **B. Move the cap check after STT.** Rejected: STT is the expensive call the cap exists to limit.
- **C. Keep the current order and document it as intentional.** The cap counts paid calls, and a silent recording is a paid STT call. A size-based pre-check would need a measured threshold; none exists, so guessing one could block real short utterances.
**Decision: C.** Documented; a measured pre-STT size guard is noted as future work.

## Options — `resume` never sent
- **A. Client stores the last `conversationId` and sends `resume` on reconnect.** Needs the server to return the id and a client change.
- **B. Remove the `resume` message from both protocol files.** Makes the protocol honest, loses a server capability.
- **C. Keep history server-side per device in Redis without `resume`.** Changes memory semantics.
**Decision: not implemented here.** This is a product decision (should a reconnect continue the conversation?). It is recorded as an open question for you.

## Options — language coverage
- **A. Patch the `add-language` skill text only.** Relies on people reading it; it already drifted once.
- **B. A server unit test that fails when any supported language is missing from the server touch points** (messages, confirmation words, confirmation prompts, `groqErrors` duration words, TTS locales, speech chunk sentences), plus the agent's TypeScript `Dictionary` type (already enforced by `typecheck`). The skill then points at the test.
- **C. A generated table from a script.** More moving parts than B for the same guarantee.
**Decision: B + rewritten skill.**

## Changes
1. `server/src/auth/routes.ts`: `upsertDevice` returns a result; if the row exists under another `userId`, respond `409 device_belongs_to_another_account` before any token issue. Export the decision function so it can be tested without a server.
2. `server/src/ws/server.ts`: after loading the device, if `device.userId !== identity.userId` close `4401 device_owner_mismatch`.
3. `server/src/ws/session.ts`: at the start of `runTurn`, re-read `user.language` and use it for that turn (replace the fixed field with a per-turn value). Keep the constructor argument as the initial value.
4. `server/src/i18n/languages.coverage.test.ts` (new): for every `SUPPORTED_LANGUAGES` code, check each server touch point has an entry.
5. `.agent/skills/add-language/SKILL.md`: rewrite with the full touch list and the test as the verifier.
6. `docs/CURRENT_ARCHITECTURE.md`: correct tests, CI, tool count, `/auth` rate limits, TTS tiers, `session.ts` size, `DAILY_TURN_CAP` default. Each fact re-checked by grep before editing.
7. Stale comments (checked one by one before editing): `i18n/languages.ts`, `schema.prisma` (Llama 3.3 lines and the "indexed like any other" line), `llm.ts:32`, `groqErrors.ts:44`, `memory/embeddings.ts` (`env.cacheDir`), `tools/schemas.ts:71` (gating rule), `agent/.../reminderStore.ts:12`, `ttsPlayback.ts:2` and `naturalVoice.ts` (English-only), `wakeWordTriggerSource.ts:3`, `schema.prisma:1` and `:161` (`ROADMAP.md`).
8. `docs/flows/rate-limits-and-byok.md`, `voice-turn.md`, `auth-and-sessions.md`: state the intentional cap order and the language-per-turn behaviour; mark `resume` as not sent by the client.
9. `docs/testing/EVIDENCE.md`: append entries for each verification run.
10. `docs/improvement.md` (new): log the process mistakes made so far.
11. `AGENTS.md` and `.agent/skills/`: add `plan-first` and `self-improvement` skills and link them.

## Verification
- **Device ownership, tests first:** (a) an HTTP test of `/auth/login` with a mocked db: a foreign device id returns 409 and the row is unchanged; a same-owner login returns 200. Before the fix the foreign case returns 200 and the row's capabilities change, so the test must fail first. (b) A WS e2e scenario in `server.e2e.test.ts`: a valid ticket for user B with device owned by A closes `4401`. (c) Mutation check: remove the `userId` comparison, confirm (a)/(b) fail, restore byte-identical.
- **Language refresh:** session test where the mocked user's language changes between two turns; the second turn's STT and prompt use the new language. Fails before the change.
- **Coverage test:** a deliberately removed entry in a scratch copy must make it fail (mutation check).
- **Docs:** each corrected fact has its grep command recorded in the evidence entry.
- **Commands:** `npm run verify` in `server/` and `agent/`; evidence appended to `docs/testing/EVIDENCE.md`.

## Risks and open questions
- **Open decision for you:** `resume` (client should send it, or should the protocol message be removed?). Not changed here.
- **Cross-account exposure, audit (read-only, production):** run this against the production database to see whether the flaw was already used. I have not run it; it touches production and needs your go-ahead.
  ```sql
  SELECT rt.device_id, rt.user_id AS token_user, d.user_id AS device_owner, COUNT(*)
  FROM refresh_tokens rt JOIN devices d ON d.id = rt.device_id
  WHERE rt.user_id <> d.user_id
  GROUP BY rt.device_id, rt.user_id, d.user_id;
  ```
  Zero rows means no foreign device has ever been bound to another user's refresh token. Rows mean the path was used; those users' devices and sessions need review.
- **Existing foreign capabilities:** a device row whose capabilities were overwritten by another account stays overwritten until the owner logs in again. The fix does not repair it.
- **Future work:** option C (composite key) and a measured pre-STT size guard.
