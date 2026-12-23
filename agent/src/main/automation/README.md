# agent/src/main/automation

**Purpose.** Device side of the legacy `computer_use_task` loop (screenshot -> server decides one action -> device executes -> new screenshot). With screen access enabled, the server can offer this loop alongside the separate `pc_agent` beta. The device grant skips the spoken launch prompt.

## Files

| File | Responsibility |
|---|---|
| `automationRunner.ts` | `handleAutomationServerMessage` for `automation_start` / `automation_action` / `automation_stop`; `requestCancelActiveAutomation` (Stop button/hotkey); `resetActiveAutomation` (connection lost); tracks one `activeTaskId` and the last screenshot `currentScale`. |

## How it fits

- `../index.ts` routes `automation_*` server messages here and calls `resetActiveAutomation` on disconnect. `../ipc/ipcHandlers.ts` calls `requestCancelActiveAutomation` for `conversation:cancelAutomation` (only when no PC-agent task is active).
- Uses `../tools/computerUse/screenshotStep.ts` (capture, resize to 1280 px) and `../tools/computerUse/inputSim.ts` (click/type/key/scroll). Renderer panel: `../../renderer/components/AutomationPanel.tsx`.
- Server counterpart: `server/src/automation/runner.ts`. Flow doc: [computer-use-automation](../../../../docs/flows/computer-use-automation.md).

## Invariants & gotchas

- Vision coordinates are in the resized screenshot space; `scaleAction` multiplies x/y by the scale of the most recent screenshot, or clicks land near the top-left (real bug found in live testing).
- Cancel ends the task locally and immediately: later `automation_action`/`automation_stop` for that task id are ignored, and the code re-checks `activeTaskId` after an action finishes so a cancelled task does not continue the loop.
- One task at a time (single session per connection). The server still asks for spoken confirmation before sending each action marked high risk. The device separately checks screen permission.
- Wayland is unsupported for input here (`inputSim.linux.ts` returns an error); only X11 and Windows.
- Screen permission is checked before every input action and on both sides of screenshot capture. Revocation or capture failure cancels the active task. Late frames and failures from stopped tasks are discarded. Already dispatched input cannot be recalled. See `agent/test/screenPrivacy.test.js`.

## When you change X, also change Y

- `AutomationAction` / automation message types: `../../shared/protocol.ts` and `server/src/protocol.ts`.
- Input behaviour: `../tools/computerUse/inputSim.{win,linux}.ts` together.

## Tests

Run `node --test test/screenPrivacy.test.js` from agent after building main. The harness stubs both capture and input.
