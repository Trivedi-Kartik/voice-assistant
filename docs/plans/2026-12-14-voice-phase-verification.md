# Plan for voice phase verification (2026-12-14)

## Goal

Verify the remaining voice control workflows against independent outcomes and close the gaps exposed by those checks.

## Facts checked

- `rg -n -C 5 'runScript|cancel' server/src/toolLoop.ts server/src/toolLoop.test.ts` shows that plain browser commands can dispatch before the loop's first cancellation check. Their success path can still speak after cancellation because the existing check is inside the confirmation branch.
- `rg -n -C 4 'agent_cancel|task_cancel' server/src/ws/session.ts` shows that the desktop's task-panel stop cancels the matching runner, while conversation stop also marks the turn cancelled.
- `cat agent/eval/ui-local-fixture.sh agent/eval/ui-e2e.js` shows that the local fixture currently recognizes two turns and independently checks Chrome's HTTP request and window title.
- `cat agent/test/browser.test.js agent/test/mockShop.js` shows that checkout is already exercised on a loopback shop at device level, with its page requests exposed for independent assertions.

## Cases

- A cancelled turn dispatches no new work. Cancellation during a browser script prevents its reply, history entry and confirmation prompt. An already submitted OS input may finish.
- Non-cancelled beta scripts keep their result and confirmation behavior. Older clients and unrecognized or empty utterances keep the existing model path.
- An `agent_cancel` for a different task must leave the active task alone. Existing clients depend on the panel Stop receiving a terminal reply. Conversation stop already resets the renderer and needs no reply. A paused task must discard its pending action when either stop arrives. Another voice turn and other sessions remain independent.
- Keep local tests isolated by user, profile and loopback service. Provider timeouts, missing local dependencies and failed assertions leave the relevant phase open.

## Options

- Extend the existing fixture and regression suites. This reuses the real UI and wire path and permits independent filesystem or browser checks. Each new fixture workflow still needs a corresponding live acceptance run.
- Drive the user's ordinary session directly. This exercises real speech and permissions but depends on the physical microphone, provider access and user interaction, and cannot safely be repeated as a regression suite.

## Decision

Use the existing isolated suites for the first pass. Treat live provider timing, real Wayland approval and user-observed keyboard effects as separate acceptance checks.

## Changes

- Align the scripted path in `server/src/toolLoop.ts` with the normal path's cancellation checks. Keep action names and message shapes.
- Test cancellation before offering a browser script and while its result is pending. Cover conversation stop and unrelated task IDs over the existing WebSocket test harness.
- Clear a paused runner's pending action on cancellation and detach that paused runner from its session. A runner test reproduces cancellation followed by a late spoken yes at the device boundary.
- Move turn ownership ahead of the cancellation reset and timing initialization. A WebSocket test holds a client-tool result during cancellation, submits a second turn on the same connection, and verifies the first turn stays cancelled.
- Add two workflows to the local UI fixture. For Phase 3, check the persisted reminder text and firing time in the isolated profile. For Phase 4, seed a notes file with existing content and check that a spoken request appends the new line. The provider must get an actual successful tool result before quoting a success reply. Negative fixture mode returns the same replies without tools; the independent assertions must fail.
- For Phase 5, drive the existing loopback shop using the fixture provider and real PC-task browser tools. The fixture supplies the URL behind the phrase “practice store.” Assert the cart's actual contents from the device's page read and count checkout requests at the HTTP server. The user fixture declines once and approves a separate attempt. The test must observe zero order requests before approval and one afterwards. Start with the UI assertions and check that the previous two-workflow provider cannot pass them.
- For Phase 0, link the existing Kokoro assets into the test profile and observe audio playback scheduled to the renderer's output and the first visible PC-task step. Measure from the injected utterance's end using the browser clock. The input stream feeds a separate audio destination, so it must never count as reply playback. Keep these measurements labeled local fixture measurements.
- The initial playback check discovered that the voice worker starts during Electron initialization. Prepare the model in the isolated profile before launch and verify the exact profile path afterwards.
- For Phase 6, use a local synthetic CRM with a single-use login link and a short session. Verify anonymous access is denied, browser access with the account reads the case, and the spoken draft includes a run-specific case code read from the page. Independently assert the CRM receives no send request.
- Verify the existing Phase 4 playback and stop control using a read-only local article. Use actual page text returned by `web_read`, assert that playback starts multiple output chunks, and stop in the middle. Confirm the active source stops and later chunks never start. Spoken interruption during playback requires a separate live check, since the renderer restarts the ordinary capture loop only after playback.
- The first article run played multiple chunks but timed out waiting for idle after clicking the mic. `sed -n '1,55p' agent/src/renderer/components/MicButton.tsx` shows that it is disabled during playback even though `toggleMic` in `App.tsx` already handles Stop in that state. Enable that control through existing state handling and keep its localized label consistent with the action. Changing the audio pipeline is unnecessary for the on-screen control.
- For Phase 3, verify the reminder scheduler completes a one-minute reminder in the isolated profile. Use the regular GNOME settings executable with a keyfile backend under the temporary home to verify dark mode without changing the user's preferences. Check the returned setting independently from the assistant reply.
- For Phase 2, `rg -n -A28 'export async function typeIntoFocused|export async function setElementText' agent/src/main/agent/ui.ts` and the AT-SPI helper show that the Linux accessibility typing fallback acts on the current field without comparing its window to the intended window. Reuse the existing unique-focus check, bind the fallback to that window's frame path, and recheck the frame and field in AT-SPI before inserting. The alternate option is to remove fallback typing, which would also disable safe edits wherever portal input is unavailable. Cover an ordinary focused field, wrong or ambiguous windows, terminal and permission dialogs, and a focus change between look and edit. Do not change Windows UIA or the portal permission policy.
- The final helper check must revalidate unique focus too. A Python test using a synthetic accessibility tree covers a second window gaining focus after the first check and a permission dialog that belongs to an otherwise ignored plumbing app. Share the client-side dialog definitions with the helper so both checks use the same criteria.

## Verification

- Run the new focused cancellation cases before changing runtime code. Confirm the old run dispatches an already-cancelled script or emits a reply for a cancelled one.
- Run isolated `npm run verify` in every touched package. For cancellation, undo each new check in a scratch copy and show that the corresponding regression fails.
- Record exact local runs in `docs/testing/EVIDENCE.md`. Live phase acceptance requires observing the requested effect in the window or device and recording any unavailable checks.

## Risks and open questions

Physical microphone, hosted provider latency, installed builds, Wayland portal reuse and the Phase 7 product decisions require their own evidence or user input.
