# Plan: V4 — preview and correct the daily workflow (2026-12-20, revised after independent review)

Roadmap item V4 in `docs/IMPLEMENTATION_TRACKER.md`. Product source: the example in `2026-12-19-karvix-desktop-assistant.md` ("Save the key points from this article in my project notes and remind me in twenty minutes… Actually use my launch notes").

The first draft of this plan was reviewed by the `architect` agent (static, no tests run). It found a wrong fact, a double-write risk and a missing desktop change; each is fixed below and marked *(review)*.

## Goal

A person can (1) see exactly what will be written and where before it is written, (2) change their mind by speaking and have the correction acted on once, with the original target untouched, (3) stop and have no later step run, (4) get the note and the reminder confirmed independently, and (5) retry only the step that is missing, without repeating the one that worked.

## Facts checked in the code (2026-12-20; reviewer and I both read these lines)

- A `file_write` in `create` or `append` mode is **ungated**: `server/src/agent/safety.ts:71-72` falls to `allow`, and the device (`agent/src/main/agent/fileWrite.ts`) only asks for overwrite of an existing file.
- The device **refuses a confirmed create or append**: `fileWrite.ts:61-64` returns `uncertain()` for `confirmed === true` unless the mode is overwrite with a matching approval snapshot, and `server/src/agent/runner.ts:307-311` turns any `needsConfirmation` from a non-overwrite write into `unverified_write`. *(review)* So a server-only preview would make every note fail on an installed desktop. V4b needs a desktop change and a client feature flag.
- While the PC agent waits for approval, `session.ts:~544` calls `runner.resumeWithConfirmation(classifyConfirmation(...) === "yes")`, so `no` and `unclear` both become NO and the planner gets a fixed "The user said NO" (`runner.ts:151-153`). The **PC planner never sees the correction**. *(review, corrects my first draft)* But the transcript is already in the conversation history (`session.ts:477`), and when the runner ends the turn falls through to `runToolLoop` (`session.ts:~645`). So the **main model does see "actually use my launch notes"** and may start a new `pc_task`; nothing makes it do so reliably.
- Notes (`pc_task` file write, verified read-back, V1) and reminders (`set_reminder`, verified, V2) are separate paths with no shared record.
- Stop clears pending work and late replies (`cancelTurn`, `expireApproval`; existing session and e2e tests).
- Spoken approval is weak: 18 of 40 genuine approvals from unseen speakers were missed. The figure comes from an offline Moonshine recogniser on isolated words, not the production Groq Whisper pipeline (`docs/testing/CONFIRMATIONS.md`). *(review)*
- There is **no typed or button approval path** today; the "keyboard and mouse approval" in Settings is the OS input permission. *(review)*
- Every spoken prompt is written to Redis history and the Postgres Message table and may go to server-side TTS (`session.ts:~706`). A preview containing note text is therefore stored and sent. *(review)*

## Cases

Correction before approval (new destination, new wording, "no", "no, use X", "yes, but use X"), a pure "stop" or "cancel", silence or unrelated speech (never approval), very long text, text with secrets, destination missing or outside home, Stop at every point (before preview, while preview is pending, mid-write, between note and reminder), note ok + reminder fails, reminder ok + note fails, both unknown after a lost device reply, repeat of an identical request, retry after restart or reconnect, second tenant sending another tenant's conversation id, approval expiring or the language changing during a correction, new server with an old desktop and old server with a new desktop, page or file text that imitates a correction, stale file between preview and yes, corrections in all eight languages.

## Options

**A. Prompt-only.** Rejected: nothing enforces it.

**B. Deterministic gates, one owner per decision (chosen), three slices:**

- **V4a — Decline ends the task; the main model owns the correction.** On any reply that is not an exact yes while an approval is pending: cancel the runner deterministically (consume the approval, close the tool call with a fixed server-written "not approved, nothing was done"), do **not** re-enter the planner with the transcript, and let the turn fall through to the main model as an ordinary user turn with a fixed server hint that the previous step was not done. The main model then starts a fresh `pc_task` with the corrected goal. Reasons: one writer per correction (fixes the double-write risk), no new channel that mixes user words with tool data, old page context is discarded, and V4b gives the new task a fresh preview. A pure stop/cancel ends the turn with no re-plan. "Yes, but use X" is not a yes. Re-plans must not consume the `pc_task` daily cap twice.
- **V4b — Preview before writing, feature-gated.** New client feature `write_preview` (both sides). Only for clients that declare it: the **device** starts the preview (returns `needsConfirmation` of kind `create`/`append` with the destination, byte length and a state snapshot), the server asks one spoken question (template, path and length written by the server; only a redacted, length-capped excerpt of the text is spoken or stored; run the existing secret hint check on it), and on yes the device writes only if its snapshot still matches (target still absent for create via `O_EXCL`; same device/inode/size/ctime/mtime for append, as V1 does for overwrite). Old clients keep today's behaviour. Relax `runner.ts:308` for the new kinds, add the kinds to `confirmPrompts.ts` and the device type, and prompts in all eight languages. Contract and safety review required.
- **V4c — Summary and retry, two parts.**
  - **V4c-1:** the spoken result for a note-plus-reminder request is built deterministically from the verified outcomes of this turn ("Saved … The reminder did not save; say retry the reminder to try only that").
  - **V4c-2:** durable retry. Per `(userId, conversationId)` ledger of verified steps, keyed by workflow step (kind plus target), not by an argument hash (the planner rewrites text on every attempt); an identical step already verified is refused with "already done" unless the user explicitly asks for another copy; uncertain writes are never replayed. Prefer deriving it from existing Task and TaskStep rows plus a per-write verified event; only add a table (migration reviewed, applied before the code) if that cannot express it.

**C. Editable approval panel** and **D. a minimal approve/change button pair** are deferred; D is the cheapest offset to missed spoken approvals and should be considered right after V4b, as it needs a reviewed IPC capability (preload, `ipcHandlers.ts`, `jarvis.d.ts`, protocol, server).

## Decision and order

B. Order: **V4a, then V4b, then V4c-1, then V4c-2**; each only after its red tests, `verify`, a mutation check, the independent reviewer and a real-window run (dev and packaged). V4a first because it is server-only, fixes a defect that exists today, adds no new ungated path (the main model can already start a `pc_task` today), and a preview you cannot correct would be a trap. Rollback: V4a, server only; V4b, gated by the feature so old and new clients keep working with either side; V4c-2, add-only migration.

## Tests that come first

Tests that **already pass today** are regression tests and are labelled so in the evidence log: `no` and `unclear` never execute, an approval is single use, a late yes after a no does nothing. Tests that **must fail today**:

- V4a: after a non-yes reply the runner is cancelled and never re-enters the planner with the transcript; at most one write across both models for one correction; the main model receives the fixed "not done" hint; pure stop/cancel ends the task in all eight languages; "yes, but use X" does not approve; page or file text imitating a correction is never treated as the user's words; re-plan does not use the cap twice; ledger/approval isolation by user and conversation id.
- V4b: with `write_preview`, create/append asks first and writes exactly the previewed text only after yes, and refuses if the file changed; without the feature behaviour is unchanged (new server, old desktop; old server, new desktop); only a capped, redacted excerpt reaches Redis and Message rows and TTS; Stop at the prompt leaves no file; approval expiry and language change.
- V4c: summary for both-ok, note-only, reminder-only, both-unknown; retry runs only the missing step; duplicate of a verified step refused; tenant isolation.
- Real runs (dev and packaged): `agent/eval/ui-local-fixture.sh` workflow fixture with a real note file and reminder store: correct the destination before approval and compare the original file's bytes; Stop between steps; reminder failure then retry with the note unchanged.
- Mutation checks: remove the consume-on-decline, the cancel hand-off, the duplicate-step refusal, the snapshot recheck, each must fail a named test.

Reviewers: V4a `tool-safety-reviewer`; V4b `tool-safety-reviewer` and `contract-sync-checker`; V4c-2 `migration-reviewer` if a table is added, plus `tool-safety-reviewer`.

## Risks and open questions

- More approvals raise the cost of missed approvals; mitigation is one approval per write, short prompts and expiry, no stored blanket approval, and option D soon after.
- `classifyConfirmation` is strongest in English; the other seven languages rely on word lists, so every new rule needs per-language tests.
- Long or sensitive text must not be read aloud or stored in full (see V4b).
- Allowing correction after the text is written needs undo evidence; out of scope.

## Out of scope for V4

Saving the routine (V5), calendar, the editable approval panel, PC substep evidence in Activity.
