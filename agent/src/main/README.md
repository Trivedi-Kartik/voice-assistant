# agent/src/main

**Purpose.** The Electron main process: the only place with OS access. It owns the window, tray, global hotkey, auth tokens, the WebSocket to the server, and every tool/PC-agent executor. The renderer reaches it only through the `window.jarvis` bridge (see `../preload` and `ipc/`).

## Files (top level)

| File | Responsibility |
|---|---|
| `index.ts` | Entry point. Loads `dotenv/config` first (dev only), wires `Connection`, `handleServerMessage()` (switch over every `ServerMessage`), session restore, background retry when the server is cold/offline, quit cleanup. |
| `window.ts` | `createMainWindow()`: 480x760 window with `contextIsolation`, `sandbox`, no `nodeIntegration`; denies new windows and off-app navigation; loads `http://localhost:5173` in dev, `dist/renderer/index.html` when packaged. |
| `csp.ts` | Sets the Content-Security-Policy header from the main process (looser in dev for Vite HMR, strict when packaged). |
| `consent.ts` | First-run consent record (`electron-store`, file `consent`); separate from the OS mic prompt. |
| `deviceCapabilities.ts` | `DEVICE_CAPABILITIES`: tool names this device can execute, sent to the server at signup/login. `control_media` is added only on `win32`. |

Subfolders: [agent](agent/README.md) (PC agent), [auth](auth/README.md), [automation](automation/README.md), [customApps](customApps/README.md), [hotkey](hotkey/README.md), [ipc](ipc/README.md), [reminders](reminders/README.md), [tools](tools/README.md), [tray](tray/README.md), [tts](tts/README.md), [updater](updater/README.md), [voice](voice/README.md), [wakeword](wakeword/README.md), [ws](ws/README.md).

## How it fits

- Startup order in `index.ts` (`app.whenReady`): CSP -> window -> reminder scheduler -> `neuralVoice.start()` -> IPC handlers -> hotkey -> tray -> auto-updater -> `authManager.tryRestoreSession()` -> `connection.connect()`.
- On `auth_ok` the client announces `assistant_audio` for compatibility. It includes `pc_agent` for the beta and `screen_ok` only with explicit screen permission. The renderer uses local Kokoro exclusively.
- `tool_call` -> `tools/dispatchToolCall` -> `tool_result` back over WS, plus a `conversation:toolActivity` event to the renderer. `agent_request`/`agent_status` -> `agent/agentHost`. `automation_*` -> `automation/automationRunner`.
- On `reconnecting`/`error`/`idle` status it resets any running automation or PC task so the renderer's "stop" meaning is not stuck.
- Flow docs: [desktop-startup-and-ipc](../../../docs/flows/desktop-startup-and-ipc.md), [voice-turn](../../../docs/flows/voice-turn.md), [tool-execution-and-confirmation](../../../docs/flows/tool-execution-and-confirmation.md), [auth-and-sessions](../../../docs/flows/auth-and-sessions.md).

## Invariants & gotchas

- `import "dotenv/config"` must stay the first import: `authManager.ts` and `connection.ts` read `SERVER_*_URL` at module load. A packaged build never has `.env`, so it always uses the hardcoded Render URLs.
- Security boundary: window flags in `window.ts` (sandbox + contextIsolation) and the narrow preload API are the whole defence against a compromised renderer. Do not enable `nodeIntegration` or expose `ipcRenderer`.
- `will-navigate` allows only `http://localhost:5173` in dev and `file://` when packaged; the dev port is duplicated in `window.ts`, `csp.ts`, and `../../vite.config.ts`.
- `DEVICE_CAPABILITIES` must match what `tools/index.ts` can actually run; the server only offers the LLM schemas for declared capabilities. Capabilities are only sent at login/signup, so a changed list takes effect on next login.
- `conversationActive` in `index.ts` only exists so the auto-updater does not restart mid-conversation.
- `before-quit` stops the Wayland portal helper and closes the agent's Playwright browser.
- Tray `Log out` calls `connection.disconnect()` then `authManager.logout()`.

## When you change X, also change Y

- New `ServerMessage` or `ClientMessage` type: `../shared/protocol.ts` and `server/src/protocol.ts` (hand-duplicated), then the switch in `index.ts`.
- New renderer-facing event: `webContents.send` here, `../preload/index.ts`, `../renderer/jarvis.d.ts`.
- New tool: `tools/` (file + registry), `../shared/toolContract.ts`, `deviceCapabilities.ts`, server side (use the `add-tool` skill).

## Tests

No direct tests of `index.ts`. Related: `../../test/guards.test.js`, `../../test/browser.test.js` (run via `npm test` in `agent/`).
