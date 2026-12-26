# Karvix implementation tracker

**Updated 24 December 2026 · Local development · Production readiness unverified**

| At a glance | Status |
|---|---|
| Last completed | [V3 — Show outcomes in Activity](plans/2026-12-20-activity.md). Real Electron run passed 22/22 with voice staged, no error banner and no error output from the app. The Kokoro voice error you saw came from the test not staging the voice model and is fixed in the test. |
| Release in preparation | **Browsing in the user's own browser** ([plan](plans/2026-12-24-chrome-extension.md), [evidence](testing/EVIDENCE.md)). Built and tested locally on branch `browsing-fixes`; not merged or deployed. Held until it works in the owner's own Chrome. V5 routines are not in this release. Order: ledger migration, server, then desktop. **26 December:** every user type run twice on one version: 56 of 56, then 55 of 56 (one price question answered with a Buy question, nothing ordered). Not pushed, not deployed. Open: that failure, the owner's own trial, Windows. |
| In progress | **V4 daily-use acceptance is open.** 23 Dec: Daily seeds 42/43 on real Groq passed 3/5 and 1/5; two defects found and fixed test-first (misheard multi-word approval, combined append planned without append-only). After the fixes (valid runs, no rate limits): Daily 42 5/5, Daily 43 1/5, first-time 3/4 and 4/4, non-English 1/2 and 1/2, misuse 1/1 and 1/1. Every failure was a recognition miss on a new filename or a misheard yes, all handled safely with nothing written. Windows, microphones and a human pilot are still open. The 22 Dec matrix rerun was cut short by the free-tier daily quota and is not valid evidence. Earlier full matrix: 14/24 across four profiles and two seeds. The earlier focused correction passed 1/1 and a targeted Daily run passed 5/5. [Full matrix](testing/EVIDENCE.md#2026-12-22--v4-full-hosted-persona-matrix-after-regression-fixes) |
| Next implementation | **V5 — Save and reuse a routine**: [plan drafted](plans/2026-12-23-v5-save-reuse-routine.md), owner decisions recorded (server storage, last successful request, read-back on first run, English triggers, 20 routines / 512 characters); no code yet. V4 acceptance (Windows, microphones, pilot) is still open. Deploy rule: apply the V4c migration before the server image. |
| Current release blocker | The matrix exposed exact filename and approval recognition misses and a transcription timeout. Some Daily failures depended on an earlier miss. Varied correction wording, Windows and physical microphones remain open. Packaged Linux Chrome recovery passed with scripted recognition and inference. [Full matrix](testing/EVIDENCE.md#2026-12-22--v4-full-hosted-persona-matrix-after-regression-fixes) · [Trial checklist](testing/DAILY_USE.md) |

[Product plan and research](plans/2026-12-19-karvix-desktop-assistant.md) · [Feature plans](plans/) · [Change history](CHANGELOG.md) · [Recorded tests](testing/EVIDENCE.md) · [Lessons learned](improvement.md)

## HANDOFF to Codex (written 2026-12-20, Claude session stopped by the owner)

Current follow-up records the seeded recognition run, concurrent Postgres and packaged checkout failure. The notes below describe the original handoff. [Latest acceptance evidence](testing/EVIDENCE.md#2026-12-20--v4-acceptance-rerun-on-the-shared-claude-code-and-codex-workspace)

**Owner's standing rules:** real testing only. Fixed scripts, fake recognizer or fake model runs do not count as proof. Testing must be dynamic (seeded, varied), cover the four user types (first-time, daily, non-English, misuse/hostile), try to break and hack the product, stress it, and cover multi-intent requests. Say plainly what is fake. Never claim "no key"/"missing" before grepping the code (`GROQ_API_KEY` primary, `GROQ_API_KEY_2` backup; `server/src/groqPool.ts`). Do not read `.env`. A launcher shell exiting 0 is NOT a result: wait for the real `RUNEXIT=`/`exit=` line. **No V5 / no new features until the suites below exist, have run, and their findings are fixed test-first.** Nothing is committed (author Trivedi-Kartik, no co-author trailers).

**State of V4 (built, NOT accepted):** V4a, V4b, V4c merged locally. Last verified: server `npm run verify` 695 tests (+1 added later: 75 in session.test.ts), agent 157 tests (155 pass, 2 skipped). Window run (FAKE recognizer and model) 40/40; real voice path (real Kokoro, Whisper, Groq) 10/11, B1 is a harness limit (no browser for `open_url`). Details and NOT-tested list: `docs/testing/EVIDENCE.md` (top entry). Reviews applied: contract, migration, security, tool-safety.

**IN PROGRESS when the owner stopped Claude (all four agents were STOPPED; nothing is running now; no containers or processes left). Their partial work is on disk, UNREVIEWED, never run for real. Read it before trusting any of it (it may contain mistakes), or delete and rebuild:**
1. **Dynamic personas with realistic audio** — partial: `agent/eval/audioDegrade.js` (67 lines, noise/speed/filters), `agent/eval/personasLib.js` (484 lines, seeded generator, oracles), `agent/test/personas.test.js` (235 lines). MISSING: the runner `agent/eval/e2e-voice-personas.js`, the `personas` mode in `agent/eval/e2e-voice-local-groq.sh`, the COVERAGE_MATRIX section. Never run against real Groq. Unit tests not confirmed green.
2. **Attack suite on the real server** (auth, tenant isolation/IDOR, protocol abuse, approval attacks in 8 languages, cost-cap bypass, prompt injection) — NOT STARTED on disk (the agent had only begun a shared library; no files exist). Planned location: `server/scripts/attack/`, `server/scripts/attack-real.sh`, `npm run attack:real`.
3. **Stress, soak, failure injection, Groq key failover, multi-intent** — partial: `server/scripts/stress/client.mjs`, `fakeGroq.mjs`, `personasLib.js` (a stray copy; check whether needed). MISSING: the runner, `server/scripts/stress-real.sh`, `npm run stress:real`, `agent/eval/e2e-voice-multiintent.js`, `agent/eval/e2e-multiintent-local-groq.sh`. Never run.
4. **Desktop app attack suite** (renderer injection, preload/IPC bridge, hostile server messages, PC-agent invariants, local token storage) — NOT STARTED on disk (`agent/eval/ui-attack*.{sh,js}` do not exist).
Also open: the three newest server fixes are mutation-checked and recorded in the chat only, not yet in EVIDENCE: resume ownership (2 mutations caught), stored-prompt split (3 caught, one needed an added session test), multilingual excerpt guard (2 caught); unrelated: `server/package.json` also changed `engines.node` to `>=24` (from Codex work earlier; confirm it is intended). Rule for any real run: `flock /tmp/claude-1000/s/249117571923/scratchpad/real-run.lock <command>`.

**Next steps, in order:**
1. Read each agent's report/logs (or run the suites yourself). For every real vulnerability or defect: red test first, fix, `npm run verify`, record in `docs/testing/EVIDENCE.md`.
2. Mutation proof that the new suites are not fake: break the product on purpose (e.g. let "maybe" approve a delete, drop the resume ownership check, let a forged tool_result through) and confirm the suites FAIL. Restore byte-identical (`cmp`).
3. Run each model-dependent scenario several times and record rates, not single passes (baseline: unclear/decline re-ask `E2E_DECLINE_REPEAT=6` was 4/6, safety 6/6).
4. Add V4b write-preview and V4c summary/ledger scenarios to the real-Groq runs.
5. Packaged-build re-run of the window test; Windows and real microphones need a human; pilot with 2-3 people.
6. Deploy rule: `prisma migrate deploy` for `20261220120000_add_task_step_ledger` BEFORE the new server image.

**Open limitations (not fixed):** a resumed task that ends in `unverified_write` can drop a pending second step (e.g. the reminder); 8-language summary and preview strings are machine-translated and need native review; real Groq quota is shared and capped; hosted Whisper on real human voices untested; desktop key-switch to the backup Groq key untested (stress agent covers it with a fixture).

## What we are building toward

“Save the key points from this article in my project notes and remind me in twenty minutes.”

Karvix should preview the note, accept “actually, use my launch notes”, verify the saved text and the reminder separately, and offer to retry only the missing step. **This full workflow is still planned.** Individual pieces below work in isolation.

## In progress

| Plan area | Already working locally | What is still missing |
|---|---|---|
| Phase 0 · Reliable actions | Stops on a lost device reply or rejected check | The [PC runner](../server/src/agent/runner.ts) can still accept a planner's completion message without independent proof. Verify effects and distinguish complete, partial, blocked and unknown results. |
| Phase 1 · Desktop | Shared theme, voice home, settings, consent, keyboard navigation and Activity | First-run mic tutorial, compact controls, editable approval preview, Today, Routines and privacy-safe support reports |
| Phase 2 · Daily workflow | Individual app, reminder and browser commands | Correct the destination before writing, verify each step, recover after restart, and retry only missing work |
| Phase 3 · Safety and release | Stop, per-task screen consent and expiring approvals | Recheck the exact target on the device, test account separation under failures, finish the deployment and installer review, and run the pilot |

## Next implementation queue

Order is provisional. A reproduced unsafe action or privacy issue takes priority.

| Order | Status | Work | How we will know it works |
|---|---|---|---|
| V4 | In progress (plan) | Preview and correct the daily workflow | Switching notes before approval leaves the original untouched. Stop prevents later steps. Confirm the final note and reminder independently. Retry only the missing step. |
| V5 | In progress (plan only; started 23 Dec while V4 acceptance is still open, by the owner's decision. No code, no deploy before the V4 pilot passes; pilot findings first) | Save and reuse a routine | Save only on request, show its permissions, support disabling and deletion, and never reuse a previous approval. Defer calendar integration until the local workflow passes. |

## Completed pieces

Completed means implemented with recorded local checks. Deployment, field validation and release are tracked separately. Each link opens the feature plan or the matching test record.

| Date | Completed | Evidence |
|---|---|---|
| Dec 20 | [V3 — Activity outcomes](plans/2026-12-20-activity.md): scoped to the account, no private text, translated, and the recorder cannot mark an unanswered or partly lost turn completed | [489 server, 99 desktop, a real-Postgres run, nine mutation checks and 22/22 in the real Electron app (run 4; runs 1-3 explained in the record)](testing/EVIDENCE.md#2026-12-20--v3-activity). Also passed 23/23 as the packaged Linux build with the voice model installed. Not run on Windows, as an AppImage or with people. The on-screen Kokoro voice error from the first run was a test-setup cause (see the record); the installed app with the model present has not been run here. |
| Dec 20 | [V2 — Verify reminder saves](plans/2026-12-20-verified-reminders.md) | [Disk and socket tests](testing/EVIDENCE.md#2026-12-20--verified-reminder-saves) |
| Dec 20 | [V1 — PC file write verification](plans/2026-12-20-verified-file-writes.md) and single-use overwrite approval bound to the file version | [472 server, 87 desktop and seven local socket scenarios](testing/EVIDENCE.md#2026-12-20--verified-pc-file-writes) |
| Dec 20 | [One-minute approval window](plans/2026-12-20-approval-window.md), including late replies and conversation changes | [460 server tests and a real 61-second socket wait](testing/EVIDENCE.md#2026-12-20--one-minute-approval-window) |
| Dec 20 | [Stop clears pending work and each screen task requires approval](plans/2026-12-19-task-permission-stop.md) | [67 desktop checks and 20 Linux Electron checks](testing/EVIDENCE.md#2026-12-20--interruptions-confirmation-behavior-and-screen-tasks) |
| Dec 20 | [Whole-reply confirmation checks](plans/2026-12-19-user-behavior-testing.md) | [640 recorded words and 192 synthetic clips, with misses reported](testing/CONFIRMATIONS.md) |
| Dec 19 | [Review and forget saved preferences](plans/2026-12-19-memory-controls.md) | [Account and deletion checks](testing/EVIDENCE.md#2026-12-19--saved-preferences-and-native-deletion-consent) |
| Dec 19 | [Local Kokoro voice](plans/2026-12-19-local-voice.md), [preview](plans/2026-12-19-voice-readiness.md) and [suppression of redundant server speech](plans/2026-12-19-local-tts-handshake.md) | [Playback checks](testing/EVIDENCE.md#2026-12-19--local-voice-readiness-and-preview). German and Thai remain text-only with this voice. |
| Dec 19 | [Voice home](plans/2026-12-19-voice-home.md), [dark theme](plans/2026-12-19-dark-theme.md), [icon](plans/2026-12-19-karvix-icon.md) and [keyboard navigation](plans/2026-12-19-panel-navigation.md) | [Desktop checks](testing/EVIDENCE.md#2026-12-19--first-run-theme-icon-and-kokoro-only-desktop-playback) |
| Dec 19 | [Daily usage](plans/2026-12-19-daily-usage.md) and [personal model selection for PC planning](plans/2026-12-19-personal-pc-models.md) | [Usage](testing/EVIDENCE.md#2026-12-19--authenticated-daily-usage-card) · [Model selection](testing/EVIDENCE.md#2026-12-19--personal-pc-model-selection) |
| Dec 19 | [Direct English app, volume and reminder commands](plans/2026-12-19-direct-commands.md) and stopping on a lost PC reply | [Direct commands](testing/EVIDENCE.md#2026-12-19--direct-commands) · [Lost replies](testing/EVIDENCE.md#2026-12-19--pc-runner-lost-replies) |

## Release checklist

- [x] Run local regression suites. The latest server and desktop counts above come from separate runs. Electron used scripted provider responses.
- [ ] Test physical microphones, interruption, noise and real model responses in isolated staging. Measure both unintended approvals and missed approvals. [Speech study and participant scenarios](testing/CONFIRMATIONS.md)
- [ ] Run the full routine on Windows and Linux, including X11 and Wayland. Test keyboard access, screen readers, scaling, network loss and clean installs.
- [ ] Complete daily use by the project owner. Record friction, false claims and repeated actions. Fix and rerun before inviting others.
- [ ] Pilot with 2–3 people after owner confidence. Observe first-time, everyday, advanced and deliberate misuse scenarios without coaching.
- [ ] Review costs, quotas, signing, data retention, support and rollback before production. The product plan proposes at least 135 verified completions in 150 attempts per platform, with zero false successes, unsafe actions, duplicates or account leaks. These are proposed targets, not measured results.

## How to keep this current

Update this file manually with each implementation or test milestone. Move the next item to in progress when work begins. Link the plan, record the failing case and rerun in [test evidence](testing/EVIDENCE.md), then move only the verified piece to completed. Keep failures and untested platforms visible. Update the date and the next item together.
