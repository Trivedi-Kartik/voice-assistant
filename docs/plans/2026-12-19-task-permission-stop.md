# Revisit task permission and Stop using the safety findings

## Facts and goal
- `rg -n 'screenAllowed|screenConsent' server/src/agent/runner.ts` lines 109, 259–263 show a saved setting pre-approves future PC task screenshots.
- `rg -n skipScreenGate server/src/toolLoop.ts` line 212 skips the entire task question on the legacy automation path when screen_ok is present. Desktop permission is opt-in now. The previous plan intentionally removed this prompt.
- `sed -n '227,284p' server/src/ws/session.ts` shows Stop clearing the PC runner only, while disconnect clears all pending gates. `rg -n 'cancelRequested|pendingConfirmation' server/src/ws/session.ts` shows a stale confirmation can survive Stop.
- The safety review and user request to challenge the plan justify revisiting both. Protect the user from stale approvals and unrequested screenshot tasks while avoiding prompts for every screenshot.

## Options
1. Retain standing opt-in and clear only stale pending confirmations. Less friction but the first screenshot for an unrelated new task still needs no explicit decision.
2. Use the device toggle as eligibility, require a spoken confirmation before screen use in each new task, preserve repeat frames for that approved task, and invalidate outstanding permissions and actions on Stop. Choose this. Reuse existing localized prompts, wire format and device rechecks. About 100 changed lines plus tests. Deploy server before relying on new prompts. Rolling back restores the old behavior.

## Cases and verification
Screen off, screen on, old clients, PC and legacy routes, explicit yes/no, risky steps, repeated frames, permission changes, Stop while waiting and during transcription, model or tool awaits, disconnect, restart. No action already dispatched can be recalled. Fail current tests for skipped prompts and stale approvals, run both package suites and isolated workflow, scratch mutation and safety review. No real screen capture. Update localized explanations and evidence.

## Desktop capture follow-up

- `nl -ba agent/src/renderer/audio/micCapture.ts` (89–115) shows that a recorder's final event can queue a chunk and `audio_end` after `task_cancel`. The send queue is shared across recordings.
- `nl -ba agent/src/renderer/App.tsx` (111–115, 132–160, 344–350) shows that silence and session termination share the flushing method, and the automation panel and hotkey take a separate cancellation path.
- Option 1: send `task_cancel` after the normal recorder drain. This leaves an opportunity for stale audio to start a server turn before cancellation. Option 2: invalidate the recording synchronously when the session ends, give each recorder its own queue, and gate delayed encodes and the final end signal on the recording still being current. Choose option 2, keeping silence's final chunk and ordered end signal. Route the automation controls through the same session end, retaining the task-specific message to close the desktop automation panel immediately. The wire contract is unchanged.
- Cover Stop during pending mic permission, before the final recorder event, during encoding and after silence begins draining. A quick restart owns its own stream and queue. Empty recorder events remain ignored, and a stopped recording's pending permission failure cannot end a later session. Unsupported MIME handling and preferred codec stay in place. The server clears the already received prefix for existing clients. Rollback can revert the renderer independently with the old stale-audio behavior.
- First add desktop tests with fake MediaRecorder, FileReader, microphone tracks and IPC to reproduce late uploads and premature track use. Verify final chunks and audio end in order on silence. Use a scratch mutation to check the generation guard and report physical microphone and provider timing as separate gaps.
