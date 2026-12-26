# Plan for V4 daily-use acceptance

## Full-matrix filename mismatch and hosted speech timeout

The clean Daily seed-42 trace heard `Notes.txt` after creating `notes.txt`. The mixed-case request was safely refused, leaving its repeat with no prior append. A separate request failed after the existing SDK transcription timeout. `sed -n '1,250p' agent/src/main/agent/fileWrite.ts` shows that the device already scans the parent directory for a case-only sibling and refuses creation. `cat server/src/stt.ts` shows Whisper Large v3 with a 15-second SDK limit and one retry. The first-time, non-English and approval traces also show ambiguous speech where the intended text cannot safely be inferred.

For filename recovery, keep the current explicit refusal or recover the sole regular same-name `.txt` sibling for an unconfirmed, preview-capable standalone desktop append. Choose a read-only targeted `file_list` lookup for a mixed-case planner path before the first write request. Resolving at read time also lets the existing exact-path ledger skip a duplicate without dispatching a write to the misspelled path. The device reports only the exact basename, the server checks that it differs solely by case and keeps the original directory, and the write requires the existing file. The approved request uses that exact destination and snapshot. Leave ambiguous matches, create, overwrite, legacy clients and explicitly spoken destination corrections on their existing paths. Before implementation test the real directory, unique and ambiguous siblings, disappearance and the WebSocket preview. Mutation-check the match and existing-target constraints.

For the hosted timeout, either extend the time limit on every call or allow a single short extra recovery once the SDK times out on ordinary speech. Choose a fresh six-second, no-retry Whisper Turbo request, on the same credential and with the same source language and silence checks. It adds time only after an ordinary timeout. Pending approvals use the original recognizer and strict classifier. Authentication, malformed audio, quota, other failures and a failed recovery keep the usual error. Verify the chosen retry behavior with mocked provider calls and confirm actual approvals still follow the original path. Record provider testing separately from the successful local fixture.

Seed 43's `Yaso` must never count as yes. Matching likely misspellings or holding the old preview open would weaken the approval boundary. For an unrecognized single-word reply to a file preview, cancel it and tell the user to repeat the original file request. The live preview must not be replaced with implied approval prose from the model. A later yes alone must send nothing. Cover both transitions over the WebSocket. Recognition misses for new filenames still require user clarification because no existing file can establish the intended spelling.

## Hosted destination correction and append mode

Seed 42 produced an overwrite prompt for a clear append. On the separate correction run the old task ended, then the main model spoke an approval with no pending action. The traces are in the hosted follow-up in `docs/testing/EVIDENCE.md`. `sed -n '548,611p' server/src/ws/session.ts` shows the previous write is cancelled before the correction falls through to the model. `sed -n '247,297p' server/src/agent/runner.ts` shows overwrite can ask for approval based solely on the planner's proposed mode.

One option is to strengthen both prompts and retry the model when it emits approval prose. This leaves preview and write mode dependent on model behavior. Choose server enforcement for recognized standalone English desktop `.txt` appends. The current transcript sets append-only mode and the existing planner can resolve the filename's exact case. A narrowly matched destination-only correction after a validated append preview cancels the old task and opens a fresh preview with the original bytes and the new basename. Use the existing runner, ledger and device snapshot guard. Scope execution to the one corrected write and avoid charging the PC planning quota again. Combined requests, ambiguous wording and clients without write preview continue through the existing path.

Before code changes, reproduce the hosted cases through the WebSocket fixture. Assert that an overwrite proposal receives planner feedback before any approval, and that a corrected destination gets an unconfirmed preview on a new task ID and an exact-byte write only after a later yes. Verify decline, interruption, case checks and legacy behavior through their existing coverage, and mutate the new mode and correction guards in a scratch copy. The server changes require no migration or desktop contract change. Hosted reruns and broader natural-language correction still require separate evidence.

The post-fix hosted run passed correction and standalone append. The repeat and combined requests both returned “say yes to confirm” without tools. For an explicit English desktop note append, including the note-and-reminder form, withhold approval prose from the first main-model response when it provided no tool calls. Retry once with only `pc_task` offered and a server instruction to plan the note portion. Accept exactly one PC task from that retry. If the retry fails to return an action, report that a preview could not be prepared. The regular runner still owns permissions, preview and execution. A standalone verified duplicate receipt gets a fixed reply. The alternate approach of a general prompt change would leave both false approval and duplicate reporting dependent on the model. Tests must show the second call cannot dispatch a different tool, the unsent prose cannot leak into history, and the first verified duplicate cannot cause another action or preview. Keep the reminder on the ordinary follow-up path after note approval.

## December 21 combined workflow investigation

The first live Daily run found neither expected side effect for the combined request. The session reset removed the temporary artifacts. An independent review found that the runner stopped observing at the first reply and that different outcomes could produce the recorded failure. The root cause remains open.

Use an opt-in trace on disposable, generated data. Compare the spoken intent with the recognized text, the reply and the events leading to it. Inspect the actual note and new pending reminders. The current protocol has no universal turn-complete event, so label any bounded observation window as such. An alternative is to mock the first reply for diagnosis. Choose the live trace because a mock would bypass recognition and the model path that is in question.

First repeat the failed seed with its original setup. Then vary the wording and timing. If the trace reproduces a product defect, add a focused check that fails on it, repair it, and repeat the seeded and varied live scenarios. Keep clarification, lost work and false completion separate in the results. Report the other persona and human trial gaps independently.

### Finding from the traced run

The combined request succeeded. A separate repeated append failed after recognition capitalized the first letter of the filename. The planner proposed creating a differently cased sibling, and the harness approved that preview. Linux allowed both names.

One option is to automatically use the case-insensitive match. It risks writing to a file other than the one specified. Choose to refuse a new file when an existing sibling differs only in case and ask the user to identify the intended file. Existing files still require an exact match. Reject inconsistent previews before approval in the generated voice trial. Reproduce using temporary files with distinct case, check that neither the original nor a new sibling changes, and rerun the live scenarios. Note the intentional behavior change for users who want two filenames that differ only in case.

The desktop flags a case conflict explicitly. The server ends the current action with a localized explanation and suppresses planner retries, including after a spoken approval. Reuse the existing optional result data channel and add a server regression before the change.

## Browser closure follow-up

The owner closed Chrome during the packaged run. Reproduce closure after a pending browser action and check recovery on a fresh request. A stale action can currently obtain a new blank page from `currentPage()`. Choose to stop on closure and explain uncertainty over reopening and replaying a possibly committed action. Keep consent, risk checks, and manual browser opening intact. Test the desktop result and the server's terminal turn handling. Record the fixture's failure and rerun outcome separately.

`rg -n 'webAction|taskId' agent/src/main/agent/agentHost.ts` confirms that the host already has a task ID at dispatch. `cat agent/src/main/agent/browser/browser.ts` confirms that each action selects a page independently, even after a confirmation pause. `sed -n '215,315p' server/src/toolLoop.ts` confirms that a generic action failure can fall through to the model again. Keep one page bound to the active task and let a new task use normal page selection. Follow a popup opened by the task and scope element snapshots to the selected page. Return a fixed interruption marker through existing result data and stop both planner loops. This also covers a tab closure with other tabs open. Keep ordinary timeouts and HTTP failures on the existing path. Older clients still send their existing generic failures. No database changes or rollout steps are needed for this regression.

Before editing production code, use real Chrome and a loopback practice page to close the selected tab during navigation and during an approval pause, count requests and check a fresh task can recover. Exercise the marker in the real WebSocket harness with a scripted provider. Verify that an interrupted turn ends without another model call, including when resuming approval. Mutate the closed-page or terminal guard in a scratch copy to confirm the new assertions detect the regression.

Safety review found an approval can arrive after a newer task has replaced the active page binding. Treat a confirmed click or key press without its original task binding as an unavailable tab. Reproduce by promising a click on a practice checkout, binding a new task to a second checkout tab, and sending the old approval. Neither tab should receive the click.

For the packaged Linux check, add an opt-in interruption to the existing practice checkout in `agent/eval/ui-e2e.js` and match its turns in `agent/eval/ui-local-fixture.sh`. The app must run from `app.asar`. Use the browser module's existing `pageForTests` hook through Electron's test harness to open a second practice tab and close the tab that owns the approval. Approving afterward must speak the interruption and leave the shop order count at zero. A fresh request must ask again and place one simulated order after approval. Reuse the fixture rather than adding a second launcher. The fixture scripts recognition and inference, so hosted recognition and human speech are separate acceptance cases.

Use the shared tracker as the handoff between Claude Code and Codex. Keep test claims tied to observed outcomes.

## Facts

The tracker records V4 as implemented with acceptance open. The real-window launcher uses scripted text and plans. The local recognition script uses installed Whisper and Kokoro. The old provider launcher loads the repository environment file, which is excluded by the current testing rules.

## Options and decision

A full staging run would measure real hosted recognition and planning but needs an independent staging credential. Run local Whisper, real Postgres and desktop action checks independently now, and prepare a fail-closed staging launcher in parallel. Keep each result and the overall acceptance decision separate.

## Cases and verification

Exercise seeded voice variation across the supported Kokoro languages, unexpected approvals and cancels, first-time and repeat requests, exact note changes, reminder scheduling, disabled actions, and account boundaries. Record failures and fix reproducible product defects before another pass. Desktop wiring, storage and speech results are separate checks. Live hosted service, a physical mic and the complete daily-use trial require their own evidence. No V5 until V4 acceptance.
