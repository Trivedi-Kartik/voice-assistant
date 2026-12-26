# Improvement log (self-review)

A running record of mistakes made while working on this repo, what caused them, and the rule or check each one produced. Read it before starting a task. Add an entry whenever you find you were wrong, when a check you trusted turned out to be broken, or when a review finds a defect your own work let through. Newest first.

Format:
```
## YYYY-MM-DD — <short title>
- What happened: <the wrong claim, action or omission, factually>
- Caught by: <how it was found: a test, a grep, a review agent, the user>
- Root cause: <why it happened>
- Rule or check added: <the concrete change that prevents a repeat, with the file where it lives>
```

---

## 2026-12-20 — Follow unexpected behavior during acceptance

- What happened. The packaged fixture continued to the next step after the owner closed Chrome and Karvix returned a generic timeout. I initially treated the timeout as an unexplained failed assertion and gave the scripted run too much weight.
- Root cause. The fixture executed a predetermined sequence. It did not inspect recovery or adapt to a real interruption, and I used it ahead of dynamic user testing.
- Rule added. During acceptance, stop on an unexpected outcome, preserve the evidence, check the actual state, and explore recovery before resuming. A script that controls recognition or planning cannot supply daily-use acceptance. Record each of the four user profiles separately and prioritize gaps without waiting for the owner to name every case. [Exploratory acceptance](testing/DAILY_USE.md#exploratory-acceptance)

## 2026-12-20 — Changed model wording on one sample, then measured it
- What happened: after one real-model failure (P4) I changed the text the model receives and re-ran 6 rounds; it scored worse (2/6 vs 4/6) and I reverted it.
- Rule/check: change one thing, measure it with the repeat test against a recorded baseline, and revert if it does not beat the baseline. Never keep a prompt change on the strength of its intent. Log each round's replies so a failure is explainable.

## 2026-12-20 — Said "no Groq key" and asked the owner instead of reading the code
- What happened: I checked only my own terminal for `GROQ_API_KEY`, told the owner "no key is available", and asked which key to use. The code already defines a primary `GROQ_API_KEY` and a backup `GROQ_API_KEY_2` (`server/src/env.ts`, `groqPool.ts`), and `agent/eval/run-eval.js` loads the server env file itself.
- Cause: I looked at the wrong place (my shell) and did not grep the code before claiming something was missing or asking.
- Rule/check: before saying a config, key, flag or file is missing, or before asking the owner how something is set up, grep the code for it first (`env.ts`, the script that needs it). Never read secret files; read the code that loads them.

## 2026-12-20 — Scripted tests passed while a real bug and a fake STT hid behind them
- What happened: runs "passed" while the fixture's speech-to-text ignored the audio (it returns the next phrase from a list) and while one-word answers often never ended a recording. The owner asked twice whether the testing was just static cases.
- Cause: every layer was scripted; nothing varied phrase, volume, timing or language.
- Rule/check: for any user-facing flow add one varied test (`agent/test/silenceDetector.test.js` style) and say in the evidence which parts are fake. See `docs/testing/COVERAGE_MATRIX.md`. A new step added to the real-window run must also be added to the fixture's transcript list.

## 2026-12-20 — A plan built on a half-read code path
- What happened: the first V4 plan said a spoken correction is "never given to the planner" and proposed handing it to the PC planner. The reviewer showed the transcript already reaches the main model and falls through after the runner ends, so the plan would have caused two writes. It also proposed a server-only preview that every installed desktop would refuse (`fileWrite.ts` rejects a confirmed create or append).
- Caught by: independent architect review of the plan before any code, then checked by me in the code.
- Root cause: reading one function (`resumeWithConfirmation`) and not following the turn to the end, and not reading the device side of a two-sided contract.
- Rule or check added: for any change to a pause or approval path, trace the whole turn to its end (what runs after the runner returns) and read both server and device code for the same message before writing the plan; run `architect` on Tier 3 plans before the first test.

## 2026-12-20 — Read the artifacts, not the summary, and confirm a run started
- What happened: a real-window run reported 17/17 while its own screenshot showed a voice error banner, and the app's stderr and console were never captured. A later edit had a syntax error and a rerun was launched without confirming `node --check` passed.
- Caught by: the user reviewing the screen; then the empty result of the next run.
- Root cause: reading only PASS/FAIL lines, and chaining `check && echo ok` without looking for the "ok".
- Rule or check added: after any e2e run read the screenshots and the captured app output; real-window tests fail on any visible `.error-banner` and on any error line from the app (`agent/eval/ui-e2e.js` U6b, ACT3, E1). Confirm the syntax check printed its success text before launching a long run, and check the first lines of the log.

## 2026-12-20 — Called a feature done without the real-window run
- What happened: V3 was marked completed after unit, real-database and mutation checks, with the real Electron run listed as "not tested". The repo's standard (and the owner's explicit instruction) is that a feature is not complete without real testing.
- Caught by: the user.
- Root cause: treating "recorded local checks" as the finish line and the real-window run as optional because I believed the model was missing (my search was too shallow; it was installed under `~/.config/karvix/voices`).
- Rule or check added: a user-visible feature stays "in progress" in the tracker until its real-app run (`agent/eval/ui-local-fixture.sh` with the feature's fixture flag) is recorded. If a prerequisite looks missing, search fully before listing the test as skipped, and update stale e2e hooks when labels change.

## 2026-12-20 — A history screen is only as honest as the recorder behind it
- What happened: the first Activity pass labelled turns "Completed" from stored rows. The recorder could store a completed status for a turn that ran out of steps with no reply, and could lose the row of a failed step.
- Caught by: independent safety review (static) after the mocked and real-database tests had passed.
- Root cause: tests checked the reader against fixtures and never asked what the writer could omit or mislabel.
- Rule or check added: when a screen reports outcomes, test the writer's worst cases too (exhausted budget, lost write) in `toolLoop.test.ts` and `ws/session.test.ts`, and make "completed" require proof, not absence of a recorded failure.

## 2026-12-20 — A red test that fails for the wrong reason
- What happened: a new Activity database-failure test failed, which looked like an information leak. The test app mounted only the router, so Express's default handler printed a stack trace. The real server's error middleware returns a generic error.
- Caught by: reading the failure output and `server/src/index.ts` before changing product code.
- Root cause: assuming any red test is a product defect, and testing a layer the harness does not include.
- Rule or check added: before fixing code to turn a test green, read why it failed and confirm the harness contains the real component. A false red is removed or moved to the layer that owns the behaviour, and the reason goes in the plan.

## 2026-12-20 — Recheck the document across approval
- What happened: A check immediately before writing missed replacement of a document while the approval prompt was open. A contradictory device reply could also turn an append into another confirmation.
- Caught by: Independent review and a real file replacement in the loopback evaluation.
- Root cause: Comparing only within one device invocation and treating every confirmation challenge as valid.
- Rule or check added: Replace the file between prompt and yes, verify the new editor's work is unchanged, and reject inappropriate confirmation types. Keep queued mock responses isolated after early exits.

## 2026-12-20 — Check approval boundaries before and after a prompt
- What happened: Expiring an existing prompt missed a conversation switch during inference. Clearing the old target also sent late targeted replies to the model.
- Caught by: Independent safety review and three failing session and socket cases.
- Root cause: Treating a pending prompt as the only state that can carry work into another conversation.
- Rule or check added: Switch conversation during inference and try a targeted late yes in server/src/ws/session.test.ts and server.e2e.test.ts.

## 2026-12-20 — Test interruptions and false approvals
- What happened: Happy-path tests passed while unrelated speech could approve actions and stopped work could continue.
- Caught by: User review, speech samples and independent cancellation review.
- Root cause: Treating a scripted transcript and a single cancellation point as proof of the whole flow.
- Rule or check added: Compare both types of errors on held-out speakers. Interrupt capture, transcription, model decisions, tool batches and pending approvals. Check the next turn for stale work. See docs/testing/CONFIRMATIONS.md.

## 2026-12-19 — Confirmation belongs on the privileged side of the desktop bridge
- What happened: the first memory card confirmed deletion in React, leaving a direct IPC call unguarded.
- Caught by: independent tool safety review after the initial Electron run.
- Root cause: the original test exercised the interface alone.
- Rule or check added: require main-process confirmation with the server's text and the same authenticated session. Test direct bridge calls, cancellation, concurrent requests, malformed IDs and session changes in `agent/test/memoryConsent.test.js`.

## 2026-12-14 — Voice timing fixture seeded Kokoro after startup
- What happened: the local playback assertion timed out even though the chat text and PC-task progress were shown.
- Caught by: the Phase 0 playback assertion in `agent/eval/ui-e2e.js`.
- Root cause: Electron asks the voice worker to start during app initialization. The fixture linked the existing model only after the window opened.
- Rule or check added: prepare the model in the temporary profile before launching Electron and verify Electron's `userData` matches that profile.

## 2026-12-14 — Browser checks accepted a reply as proof of action
- What happened: the frontend suite could count an open-site test from conversation text alone. It also tested for a Chrome restart after a URL-opening request, which does not exercise the restart flow.
- Caught by: reading `agent/eval/ui-e2e.js` against the Phase 1 acceptance criteria.
- Root cause: the assertion watched the app's reply and had no independent browser observation.
- Rule or check added: the test waits for a new assistant turn and an observable browser window. The local fixture has an explicit reply-without-action mode, which must fail A1.

## 2026-12-12 — Shipped a feature that replaced a working one, then reported the build as tested
- What happened: `pc_agent` (client_hello) makes `runToolLoop` offer `pc_task` INSTEAD of `computer_use_task` (`server/src/toolLoop.ts`, `AUTOMATION_TOOL_SCHEMAS` is dropped for those clients). Tasks that worked before (calculator, simple app actions) now go through the new engine. I reported the build as working on the strength of unit tests and my own harness runs, not the packaged app.
- Caught by: the user, installing the nightly build and running the existing flows.
- Root cause: no end-to-end check of the old flow after the swap; `agent.test.ts` only covers the new engine. The packaged build was never run by me.
- Rule or check added: a swap of an existing user-visible path needs a regression check of the old path before merge, and a claim of "works" names the build it was run on. Open: add a test that asserts `computer_use_task` is still offered for the default voice flow until the PC engine has a passing e2e run (`server/src/toolLoop.test.ts`).

## 2026-12-12 — Ran a screen-capture and keystroke path on the user's real desktop without isolating it
- What happened: a Chrome-control probe reached "Taking a look at your screen" (screenshots go to a third-party model) on a desktop showing the user's email; a later replay pressed a real key on the user's desktop.
- Caught by: watching the live screen text; the keyboard guard (Cursor `.env`) on the second key.
- Root cause: tests of control features ran against the real desktop by default, and the screen permission was left on.
- Rule or check added: the Chrome-control probes switch the screen permission off through the real Settings switch and verify it before sending anything (`agent/eval/ui-e2e.js`, UI_PROBE_SCREEN_OFF); the monitor kills the run on any screen-capture wording; with the screen off the server never offers or runs the screenshot route (`server/src/toolLoop.ts`, `server/src/agent/runner.ts`). Keystroke tests must run only while the intended window has focus.

## 2026-12-12 — Reported an unseen result as passed; tests read the screen too early
- What happened: the frontend test marked "file task answered" when only the user's own spoken words had appeared; the real reply and file came later. Several runs were wasted on harness bugs (one fake-microphone file for every turn, a file name that speech recognition turns into digits, a search pattern that missed "Kavix").
- Caught by: the user asking why the run was slow, and a file check that failed after an answer that was not really an answer.
- Root cause: checks ran as soon as text changed, and fixtures were not checked against what the app really heard.
- Rule or check added: `agent/eval/ui-e2e.js` waits until the screen has stopped changing for 10 seconds before any check, and checks only the text after the question. Any check that reads the screen must name the element it reads, not just any change.

## 2026-12-12 — Error messages and copy shipped without reading what a user would see
- What happened: sign-up failed with a raw Electron error, and the login screen showed "Something went wrong" for a rate limit. The bot also claimed it could send WhatsApp messages.
- Caught by: the user, and then the real frontend run.
- Root cause: error paths and bot replies were tested for logic, not for what the user reads.
- Rule or check added: `agent/eval/ui-e2e.js` U1b (wrong login shows a plain sentence); `server/src/ws/systemPrompt.test.ts` (what the bot must not claim); friendly-error mapping in `agent/src/renderer/components/LoginScreen.tsx`.

## 2026-12-12 — Fail-open daily cap on paid PC tasks
- What happened: `session.ts` wrapped the PC-task cap check in `.catch(() => allowed)`. The per-turn cap fails closed, so the two were inconsistent: a Redis outage let every user start paid PC tasks on the shared Groq key.
- Caught by: attacker-perspective review of the cap code (not by a test).
- Root cause: a "keep the app working" fallback was copied into a cost gate.
- Rule or check added: `pcTaskAllowanceOrRefuse` in `server/src/rateLimit.ts`, with the fail-closed test in `server/src/pcTaskCap.test.ts`. Cost gates refuse on error.

## 2026-12-12 — Blamed the voice for latency without measuring it
- What happened: I attributed the slow spoken replies to the local neural voice in my analysis. I did not time a turn on the user's machine.
- Caught by: the user's report; the voice files are unchanged since the working build (`git diff 5dc5943 HEAD -- agent/src/main/voice agent/src/renderer/audio` is empty), so that attribution was not supported by code.
- Root cause: I guessed from the symptom instead of measuring each stage (STT, LLM, TTS).
- Rule or check added: a latency claim needs per-stage timings from the same build. Open: add stage timing logs to `server/src/ws/session.ts` before attributing delay.

## 2026-12-12 — Mirrored dyrect layout before checking what the docs said
- What happened: the index and AGENTS.md said every doc was "verified against the code". `CURRENT_ARCHITECTURE.md` was not: it said there were no tests or CI, 9 tools (there are 12), and no rate limit on `/auth` (there is one).
- Caught by: the flow-docs agent's code comparison, then re-checked with `grep` and `wc` in this round.
- Root cause: I wrote a verification claim from a sub-agent's summary and did not record a check behind it.
- Rule or check added: docs state a trust level, and a claim of "verified" needs a recorded command (`docs/testing/EVIDENCE.md`). Stale docs are corrected with the grep that proves the new value.

## 2026-12-12 — The agent `npm test` script had never worked
- What happened: `node --test test/` fails on Node 24 (it treats the directory as a file). The docs listed the command as working.
- Caught by: running the script for the first time to build a baseline.
- Root cause: nobody had run the script since the test files moved; the docs were copied, not tested.
- Rule or check added: `npm run verify` in every package (`server/`, `agent/`); the script is run before any claim that tests pass.

## 2026-12-12 — Accepted "these uncommitted changes are not mine" without checking git
- What happened: a sub-agent reported that the deleted skill files and the `CLAUDE.md` type change belonged to another agent. They were my own restructure (moved skills and a symlink).
- Caught by: I ran `git status` myself and matched each change to my own move.
- Root cause: I trusted a report about the working tree instead of looking at it.
- Rule or check added: before attributing a change in the working tree to anyone, run `git status` and `git diff --stat`.

## 2026-12-12 — A device-ownership flaw was flagged earlier but not read in the code
- What happened: the flow-docs agent reported that `upsertDevice` keyed on `deviceId` alone. I passed it on as "check first" without reading the code. When I did read it, the WebSocket path had the same gap (no owner check).
- Caught by: reading `routes.ts` and `ws/server.ts` directly for the plan.
- Root cause: I treated a second-hand finding as a to-do instead of an open question.
- Rule or check added: a reported defect is checked in the code before it is planned, and the check is written into the plan's "Facts checked" section.

## 2026-12-12 — A new check broke an unrelated e2e test, found only by running the suite
- What happened: adding `device.userId !== identity.userId` made every e2e connection fail, because the test's database mock returned a device row with no `userId`.
- Caught by: running `npx vitest run` after the change.
- Root cause: I changed a contract (the device row now has an owner that must match) without searching for the mocks that return that model.
- Rule or check added: when a check reads a new field, grep every mock of that model (`grep -rn "device:" src --include=*.test.ts`) and update it in the same change.

## 2026-12-12 — A clever name-based mock hid a real case
- What happened: the e2e mock derived a device's owner from its id (`dev-<user>`). A test that used `dev-a` for `user-busy` then failed for a reason unrelated to the feature.
- Caught by: the failing test on the next run.
- Root cause: the fixture encoded a convention, not the data.
- Rule or check added: test fixtures record the owner explicitly (a registry set by the test), not through naming conventions.

## 2026-12-12 — Labelled a deliberate cost decision as a bug
- What happened: the flow docs called "a silent recording consumes a turn" a defect. Counting the paid STT call is intentional: refunding empty transcripts would let silence be spammed for free.
- Caught by: working through the options in the plan before implementing.
- Root cause: I described the behaviour without asking what it protects.
- Rule or check added: before writing a behaviour up as a bug, the plan's "Options" section must say what the current behaviour protects. Decisions are marked as decisions.

## 2026-12-12 — The add-language checklist was prose and had already drifted
- What happened: the skill listed about half of the touch points for a language. A Thai entry existed in at least 9 more places.
- Caught by: `grep` for the language code across both packages.
- Root cause: a checklist in prose is not executed by anything.
- Rule or check added: `server/src/i18n/languages.coverage.test.ts` fails when any server touch point is missing; the skill points at it. Prefer a test to a checklist.

## 2026-12-12 — Comments outlived a model change
- What happened: several comments still justified the language list by Llama 3.3, and the live model is `openai/gpt-oss-120b`. One comment named an env var that does not exist (`env.cacheDir`).
- Caught by: a grep for old names (`Llama`, `ROADMAP.md`, `cacheDir`).
- Root cause: nobody searched for the old model name when the model changed.
- Rule or check added: when a model, dependency or file is renamed, grep for the old name across `server/`, `agent/` and `docs/` in the same change.

## Open findings (not fixed; recorded for the next plan)
- `AutomationStep.taskId` and `AutomationStep.deviceId` are plain columns with no foreign key (the `Task` relation is the only one). Source: the diagram pass, `docs/diagrams/er-diagram.md`.
- `memory_facts.embedding` has no vector index, so similarity search scans per user. Source: grep of the migrations.
- `Device.revokedAt` is read at WS connect but nothing sets it, and refresh does not check it. Source: `docs/flows/auth-and-sessions.md`.
- The desktop client never sends `resume`, so the history buffer is not used across reconnects. This is an open product decision (see the plan).
