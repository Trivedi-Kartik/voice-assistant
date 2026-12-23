# Flow: desktop startup, window security, and the preload/IPC surface

Verified against code on 2026-12-12 (`agent/`, Electron 32).

## Purpose
What happens from `electron .` to a usable window, how the sandboxed renderer talks to the Node-side main process through exactly one audited bridge, and where files live in dev vs packaged builds.

## Screen preference

Consent starts unchecked and writes false before recording acceptance. Only an explicit choice then writes true. Returning profiles keep their saved boolean. The preference is shared across Karvix accounts in the OS profile. Settings uses `screenPermission:get|set`. Read errors surface in Settings and deny access during capture. The main process rechecks before and after capture, before legacy input and after vision location.

## Actors / files
`agent/src/main/index.ts` (boot + `ServerMessage` router), `window.ts`, `csp.ts`, `preload/index.ts`, `main/ipc/ipcHandlers.ts`, `renderer/jarvis.d.ts`, `main/ws/connection.ts`, `main/auth/*`, `main/tray/trayMenu.ts`, `main/hotkey/*`, `main/updater/autoUpdate.ts`, `agent/electron-builder.yml`, `agent/vite.config.ts`, `agent/scripts/copy-assets.js`.

## Boot order (`main/index.ts`)
1. `import "dotenv/config"` first (`:9`) so `SERVER_HTTP_URL` / `SERVER_WS_URL` are in `process.env` before `authManager.ts` / `connection.ts` read them at module load. `.env` is dev-only and never bundled; packaged builds use the hardcoded Render URLs (`authManager.ts:15`, `connection.ts:7`).
2. Module-level: `new Connection({onStatus, onServerMessage})` (`:91-94`).
3. `app.whenReady()` (`:105`):
   1. `applyContentSecurityPolicy(!app.isPackaged)` (`:106`).
   2. `createMainWindow()` (`:107`).
   3. `startReminderScheduler()` (`:108`).
   4. `neuralVoice.start()` (`:110`), background model download then worker.
   5. `registerIpcHandlers({win, connection, onLoggedIn, onLoggedOut, onConversationActiveChanged})` (`:112-120`).
   6. Global hotkey registration (`:125-126`), tray (`:128-131`), auto-updater (`:133-136`).
   7. `authManager.tryRestoreSession()`; on `restored` call `connection.connect()`, then send `auth:sessionChanged` (`:138-142`). On `unavailable` (offline or cold server) retry every 10 s up to 12 times (`:147-159`).
4. Shutdown: `before-quit` stops the Wayland portal session and closes the Playwright browser (`:163-166`); `window-all-closed` quits except on macOS (`:168-170`).

## Window and CSP
- `BrowserWindow` 480x760, `contextIsolation:true`, `sandbox:true`, `nodeIntegration:false`, preload from `../preload/index.js` (`window.ts:7-18`).
- New windows denied; navigation allowed only to `http://localhost:5173` in dev or `file://` when packaged (`window.ts:24-28`).
- Dev loads Vite at `:5173` (`strictPort`, must match `vite.config.ts:9-10` and `window.ts:35`); packaged loads `dist/renderer/index.html` (`window.ts:36-38`).
- CSP is injected via `onHeadersReceived`, not a meta tag (`csp.ts:8-17`). Packaged: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'`. Dev adds Vite localhost, `unsafe-inline`/`unsafe-eval`. Because there is no `media-src`/`connect-src` override, audio must be played via Web Audio from bytes (see `SpeechQueue`), and the renderer cannot call the server directly; every network call goes through main.
- No `setPermissionRequestHandler` exists (grep), so microphone permission follows Electron defaults (unverified how Electron 32 answers `getUserMedia` on each OS).

## The bridge: window.jarvis -> ipcHandlers -> renderer types
Adding a capability means touching all three files, in lockstep:
| Layer | File | Role |
|---|---|---|
| Expose | `preload/index.ts:6-95` | `contextBridge.exposeInMainWorld("jarvis", {...})`, only named wrappers, never `ipcRenderer` |
| Handle | `main/ipc/ipcHandlers.ts:22-122` | every `ipcMain.handle/on`, one file, validates args |
| Type | `renderer/jarvis.d.ts:16-84` | `JarvisApi` interface + `Window.jarvis` |

Request/response (`invoke`/`handle`): `consent:hasConsented|record`, `auth:getSession|signup|login|logout|setGroqKey`, `planner:get|set|clear`, `settings:setLanguage`, `customApps:list|remove`, `tts:speak`, `voice:synthesize`. Fire-and-forget (`send`/`on`): `audio:chunk`, `audio:end`, `connection:retryNow`, `conversation:setActive|cancelAutomation|cancelTask`, `shell:openMicSettings|openPrivacyPolicy`, `tts:stop`. Main -> renderer events: `auth:sessionChanged`, `connection:status`, `conversation:transcript|assistantText|assistantAudio|error|toolActivity|automationStart|automationStep|automationStop`, `hotkey:pressed`. `window.jarvis.platform` is a plain string for sync engine choice.

Rules: validate IPC arguments in main (`planner:set`, `voice:synthesize`, `speakNative` already do); never pass the access token or filesystem paths to the renderer; `shell.openExternal` only with fixed URLs (`ipcHandlers.ts:95-101`).

## Server message routing (`main/index.ts:32-81`)
`auth_ok` -> `client_hello`; `transcript`, `assistant_text`, `assistant_audio`, `error` -> renderer events (`assistant_text` and `error` also clear `conversationActive`); `tool_call` -> `dispatchToolCall` -> `tool_result`; `agent_request` -> `handleAgentRequest`; `agent_status` -> panel; `automation_*` -> legacy runner. On `reconnecting|error|idle` status, any active automation/agent task UI is reset (`:83-89`).

## Tray, hotkey, updater
- Tray: Show / Log out / Quit; icon from `process.resourcesPath/icon.png` packaged, `build/icon.png` in dev (`trayMenu.ts:8-12`).
- Hotkey: `CommandOrControl+Shift+Space` via `HotkeyTriggerSource`; the press only emits `hotkey:pressed`, the renderer decides start vs stop (`index.ts:122-126`). `WakeWordTriggerSource` is a throwing stub, not wired.
- Updater: `electron-updater` against GitHub Releases (`electron-builder.yml` `publish`); downloads automatically, installs only when `conversationActive` is false, polling every 30 s; re-checks every 4 h (`autoUpdate.ts`).

## Packaging and resource paths
- `npm run build` = `vite build` (renderer -> `dist/renderer`) + `tsc -p tsconfig.main.json` (main, preload, shared -> `dist/`) + `scripts/copy-assets.js` (copies `atspi_helper.py`, `portal_helper.py`, `uia_helper.ps1` into `dist/main/agent/a11y/`). Helpers are read with `fs` and run via `python3 -c` / PowerShell, which works inside `app.asar`.
- `electron-builder.yml`: `files: dist/**/*`; `extraResources` flattens `build/icon.png` to `resources/icon.png`; `asarUnpack` for `sherpa-onnx-*` native libraries; targets NSIS (Windows) and AppImage (Linux). Linux AppImage needs `--no-sandbox` because the setuid chrome-sandbox cannot exist in an extracted AppImage.
- User data (`app.getPath("userData")`): `auth.enc`, `device`/`consent`/custom-app/reminder stores, `voices/`, `browser-profile/`.
- CI: `.github/workflows/desktop.yml` typechecks and packages; `windows-ui.yml` runs the UIA helper smoke test.

## Failure modes
Port 5173 busy in dev: Vite exits (strictPort). Missing preload build: blank/undefined `window.jarvis` (renderer throws). Offline at launch: login screen is not shown until the 12 retries end; token stays on disk. Stale compiled files can linger in `dist/main` (e.g. `continuousMode.js` has no source) because `tsc` does not clean.

## Invariants not to break
Renderer stays sandboxed with no Node; access token stays in main memory; one bridge file pair + type; CSP strict in packaged build; no new windows or navigation.

## Where to change what
New renderer capability: `adding-things-checklist.md` (window.jarvis). Boot ordering: `main/index.ts:105-160`. Packaged resource path bugs: `electron-builder.yml` comments describe prior failures; test with `npm run package` and launch the artifact.

## Tests
`agent/test/guards.test.js`, `browser.test.js` (`npm test` builds main, runs `node --test test/`). No tests cover IPC, window or boot; use `npm run dev`.
