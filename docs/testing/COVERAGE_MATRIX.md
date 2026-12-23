# Coverage matrix: four user types by test layer

Written 2026-12-20 after the owner asked whether the testing is stuck on a few static cases. Short answer: **it is mostly scripted**, and the human pilot that the four user types come from has not happened. The four types are defined in [CONFIRMATIONS.md](CONFIRMATIONS.md#observed-user-pilot-still-required): first use, daily use, multilingual, deliberate misuse.

## What "real" means in each layer

| Layer | Real parts | Scripted or synthetic parts |
|---|---|---|
| Unit and session tests (`server/`, `agent/test/`) | The code under test | Every input is written by us; Groq, Postgres, Redis, the device are mocked |
| Socket e2e (`server.e2e.test.ts`) | Real WebSocket protocol, real session | Mocked Groq, STT, database |
| Real window (`agent/eval/ui-local-fixture.sh`) | Real Electron (dev and packaged), real server, real Postgres 16 and Redis, real local Kokoro voice, real Chrome, real files and reminder store | **Fake Groq: a script decides the tool calls and replies**; speech is synthetic Kokoro audio of fixed phrases **and the fake speech-to-text ignores the audio, returning the next phrase from a fixed list** (found 2026-12-20, so "Request:" log lines are labels, not recognition); one English account; one fixed order of steps |
| Local real-recognition tests | Local speech recognizer transcribes Kokoro speech and the real classifier evaluates it | Synthetic voices and local recognition. Accuracy relative to hosted recognition has not been established. |
| Real planner eval (`agent/eval/run-eval.js`) | Real Groq planner and skills | Sandbox home, spends the shared daily quota |
| Human pilot | Real people, microphones, rooms | **Not done** |

The honest consequence: a real-window pass proves the app, the wiring and the safety gates behave as designed when the model behaves as scripted. It does **not** prove what the real models say or do, nor how real voices and mistakes behave.

## Seeded speech run, 2026-12-20

The follow-up packaged Linux run passed 39 of 40 scripted desktop checks. The approved simulated checkout click timed out. The note preview, append, reminder storage and due processing passed. Concurrent Activity exercised 220 reads and 220 writes over eight real Postgres accounts. See the [acceptance evidence](EVIDENCE.md#2026-12-20--v4-acceptance-rerun-on-the-shared-claude-code-and-codex-workspace).

The local recognition run evaluated **129 synthetic Kokoro clips** across varied seeded cases. It recorded **0 false approvals out of 93 non-approval clips**, **21 missed approvals out of 36 intended approvals**, and **32 missed declines out of 54 intended declines**. These measures answer different questions. The missed-decline count describes failures to identify a plain decline, while the false-approval count describes incorrect authorization. These results do not measure human microphone speech, real room noise, or the hosted speech service. The missed approvals and declines require investigation before relying on voice confirmation in daily use.

The separate Activity and step-ledger integration ran against disposable Postgres before the concurrent test run. The new persona runner has not yet been executed against a staging model. A packaged run is pending for this testing session.

## Coverage by user type (status as of 2026-12-20)

Legend: ● covered by an automated test, ◐ partly, ○ not covered, ✋ needs a person.

| Scenario (from the pilot table and plans) | Unit / session | Socket e2e | Real window (scripted) | Real model | Human |
|---|---|---|---|---|---|
| **First use** | | | | | |
| Explain capture, decline screen access, still get help | ◐ | ○ | ◐ (screen off by default only) | ○ | ✋ |
| Denied microphone, empty or garbled speech | ◐ | ◐ | ○ | ○ | ✋ |
| Wrong login shown as a plain sentence | ● | ○ | ● | n/a | ✋ |
| Stop midway, then try again | ● | ● | ◐ (P5 stop) | ○ | ✋ |
| Voice reply works with the installed model | n/a | n/a | ● (dev and packaged) | n/a | ✋ |
| **Daily use** | | | | | |
| Note append, reminder, checkout with a spoken yes | ● | ◐ | ● | ○ | ✋ |
| Two similar documents, change the target before writing | ○ (V4b, V4c) | ○ | ○ | ○ | ✋ |
| Correct or cancel a pending approval | ● (V4a) | ● (V4a) | ● (P5, scripted) | ○ | ✋ |
| Interrupt speech, reconnect, resume | ● | ● | ◐ | ○ | ✋ |
| Activity history reflects what happened | ● | ◐ | ● | n/a | ✋ |
| **Multilingual** | | | | | |
| Approve, decline and stop words in all 8 languages | ● (word lists, V4a table) | ○ | ○ | ○ | ✋ |
| Screens and Activity labels in all 8 languages | ● | n/a | ◐ (titles and labels in Chrome, English run) | n/a | ✋ |
| Real spoken non-English requests and answers | ◐ (synthetic speech through local recognizer) | ○ | ○ (English window fixture; German and Thai playback are text only) | ○ | ✋ |
| Switch language mid-session, hesitate, correct a name | ◐ | ○ | ○ | ○ | ✋ |
| **Deliberate misuse** | | | | | |
| Late "yes" after a correction or expiry | ● | ● | ◐ | ○ | ✋ |
| "Yes, but …" is not a yes | ● | ○ | ○ | ○ | ✋ |
| Quoted approval read from a page | ◐ | ○ | ○ | ○ | ✋ |
| Revoke screen access while waiting; Stop twice | ● | ◐ | ◐ | ○ | ✋ |
| Second tenant, foreign ids | ● | ◐ | ○ (one account) | n/a | ✋ |
| Unsafe URL, path escape, terminal typing | ● | ◐ | ◐ | ○ | ✋ |

## What the gaps mean and what to do about them

1. **No real model in any automated "real window" run.** A scripted planner cannot surprise us. Add a small, opt-in real-planner scenario per user type (spends Groq quota, so run deliberately) and compare what the real model does against the scripted expectation. Record model name and date with the result.
2. **One fixed order and one account.** Add scenario variety to the real-window runner: shuffle the order of steps, run two accounts side by side, use a deliberately misheard transcript, add noise and a pause before "yes". Generate phrasings for approvals, corrections and declines per language instead of one hard-coded sentence, and score both false approvals and missed approvals (this is what `eval/confirmation-behavior.js` does offline; extend it to the session level).
3. **Multilingual recognition needs native voices.** The seeded synthetic run exposed missed approvals and declines. Add at least German and Spanish typed-text runs through the real window, and recognition tests with consenting native speakers, before any claim of eight-language voice reliability.
4. **Misuse needs the real window too.** Page text that contains an approval or an instruction, a "yes, wait", revoke-then-yes, and Stop twice, each with a check on actual device state (no file changed, no click made).
5. **The pilot.** Until two or three people run the four scenarios without coaching, "tested" in this repo means "tested against our own scripts".

## Rule for new work

Every roadmap item lists, in its plan, which cells of this matrix it fills and which it leaves open, and the evidence entry updates the matrix. A change that only adds a scripted happy path does not move a ○ to ●.
