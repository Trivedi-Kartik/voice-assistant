# agent/src/main/agent

**Purpose.** Device side of the Karvix 2 PC agent (`pc_task`). It answers the server planner's `agent_request` messages (observe / act / verify) by running deterministic skills, accessibility-driven UI actions, keyboard input, DOM-based web actions, and a consent-gated vision fallback, and it mirrors `agent_status` into the renderer's task panel.

## Files

The desktop retains at most one overwrite prompt in memory. The next write consumes it. Task identity, file path, proposed text and file version must match. Task start, end, local cancellation and reset clear the prompt. A 90-second cleanup bounds local retention while the server enforces the 60-second reply window.

| File | Responsibility |
|---|---|
| `pcAgentBeta.ts`, `pcAgentBetaStore.ts` | Device preferences and hello features. Every hello includes local_tts and assistant_audio. The beta is on when never chosen; screen access needs a literal true. Read errors deny access. The two switches are independent. |
| `agentHost.ts` | Entry: `handleAgentRequest` (observe/act/verify -> `agent_response`), `handleAgentStatus` (drives the renderer automation panel), `cancelActiveAgentTask`, `resetAgentTask`. Runs the device-side re-checks before any input action. |
| `fileWrite.ts` | PC text creation, replacement and append. Per-call option `writeDocument(a, taskId, { writePreview })` (`write_preview`, off by default; no module state: `agentHost.ts` passes `a.writePreview === true` with each request, so overlapping requests cannot affect each other; the flag comes from the trusted server and turning it off restores the old behaviour): create/append first return `needsConfirmation` kind `create`/`append` with `preview {bytes, excerpt, existingBytes?}` and a snapshot; the confirmed call writes only if the path is still absent (create, `O_EXCL`) or dev/inode/size/ctime/mtime match (append). Flag off: unchanged. Verify the exact UTF-8 range in bounded reads plus length and file identity. Return only a boolean receipt in data. |
| `previewExcerpt.ts` | Redacted, single-line excerpt (max 200 chars) of text about to be written; redaction runs before the cap. Used only by the `write_preview` path in `fileWrite.ts`. |
| `skills.ts` | `SKILLS` map: `file_read/write/list/mkdir/move/copy/delete/open`, `open_app`, `open_url`, `clipboard_read/write`, `system_setting`, `screen_look/click`, `wait`. Also `AgentActionResult` and `skillErrorMessage`. |
| `paths.ts` | `resolveUserPath`: home-only, no hidden entries, no `appdata`/`startup`-style dirs, symlink-resolved. |
| `guards.ts` | Pure, unit-tested checks: terminal windows, system permission dialogs, risky web labels, secret fields, URL scheme, executable extensions, risky shortcuts, Enter-needs-confirmation, `humanTextFromRejected`. |
| `desktop.ts` | `observe()` (windows + active window), `observeUi()`, `runUiAction()` for `click/set_text/type_text/focus_window/close_window/hotkey`; Windows via PowerShell SendKeys, Linux X11 via xdotool, Wayland via portal/accessibility. |
| `ui.ts` | Platform-neutral accessibility view: snapshots, stable element ids (`e1`...), click/set_text/close/focus, keyboard-target check, risky-click gate. Linux fallback typing binds the edit to the verified active frame. |
| `screen.ts` | Vision fallback (`screen_look`, `screen_click`) checks the task consent signal and local screen permission. Vision clicks recheck the device grant after the model returns coordinates. |
| `settings.ts` | `changeSetting`: volume, brightness, dark mode, DND, Wi-Fi, Bluetooth, lock (Linux GNOME tools; Windows best-effort, untested). |
| `a11y/` | OS accessibility and Wayland portal helpers. See [a11y/README.md](a11y/README.md). |
| `browser/` | Playwright web route on a dedicated Chrome profile. See [browser/README.md](browser/README.md). |

## How it fits

- Called from `../index.ts` (`agent_request`, `agent_status`), `../ipc/ipcHandlers.ts` (`cancelActiveAgentTask`), and by `../index.ts` on disconnect (`resetAgentTask`).
- Server counterpart: `server/src/agent/` (`actions.ts` action schemas, `runner.ts`, `safety.ts`, `wsDevice.ts`). Wire types: `../../shared/protocol.ts` (`AgentActionWire`, `AgentExpectationWire`).
- Reuses `../tools` (`open_app`, `open_url` via `dispatchToolCall`), `../tools/computerUse/screenshotStep.ts` and `inputSim` (vision click on X11/Windows), and `../auth/authManager.ts` (`describeScreenshot`, `locateOnScreen`).
- Flow doc: [pc-task-agent](../../../../docs/flows/pc-task-agent.md); plan: [../../../../docs/PC_CONTROL_PLAN.md](../../../../docs/PC_CONTROL_PLAN.md).

## Invariants & gotchas

These are the safety invariants from the root `CLAUDE.md`; the device enforces them whatever the server asked for (fail closed).

- Never type into terminals (`isTerminalWindow`) or system permission/password dialogs (`isSystemPermissionDialog`); never into password/payment fields (`SECRET_FIELD` in `agentHost.ts`, `isSecretField` for web).
- `type_text`/`hotkey` must name a window; `INPUT_ACTIONS` (`type_text`, `hotkey`, `set_text`, `screen_click`) check the front window first and refuse if it cannot be determined. `keyboardTargetCheck` in `ui.ts` requires exactly one window with the keyboard that matches the intended one.
- Delete, overwrite, clipboard read, risky hotkeys, risky clicks, Enter in non-search fields, and disabling Wi-Fi/Bluetooth/lock screen need `a.confirmed`; the skill returns `needsConfirmation` otherwise. Delete goes to Trash (`shell.trashItem`), never permanent.
- Files are home-only and never hidden; executable/script extensions cannot be created, moved to, or opened (`isExecutablePath`). On POSIX, files with an exec bit are not opened.
- Page, screen and file text is untrusted: observations label it so. Screenshots go to a third-party model, so `screen_*` refuses unless the server passes `consented: true`.
- Element ids are stable across looks (a past bug renumbered per snapshot and the model clicked wrong keys); ids of vanished elements are never reused. After a UI action a short settle delay precedes the attached observation (the Calculator was read mid-update).
- On Wayland a newly opened window often does not get focus; `setAgentWindowHint` makes default looks target the window the agent opened.
- `RISKY_WEB_LABEL`/`SECRET_FIELD` regexes exist in `guards.ts` and again as strings in `browser/browser.ts` (page script cannot import). Keep them in sync.
- `AgentExpectationWire.elementNamed` exists in the protocol but `verify()` does not check it (unverified whether the server uses it).
- Windows paths (UIA helper, PowerShell SendKeys, `settings.ts` Windows branch) are untested on a real Windows machine.

## When you change X, also change Y

- A new action name: `server/src/agent/actions.ts` (keep schemas small: tokens are quota), the dispatcher in `agentHost.ts`, and server `safety.ts` risk rules.
- A new guard in `guards.ts`: add a case to `../../../test/guards.test.js`.
- A new helper script: `../../../scripts/copy-assets.js`.
- A new confirmation `kind`: `AgentActionResult.needsConfirmation` in `skills.ts` and the server runner's prompt handling.

## Tests

`agent/test/guards.test.js` covers `guards.ts`; `agent/test/browser.test.js` covers `browser/`. Everything else is exercised by `agent/eval/run-eval.js` (real planner + these skills in a sandbox home; `--ui` for real GUI tasks). Run `npm test` in `agent/`.
