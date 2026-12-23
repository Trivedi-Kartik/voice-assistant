# agent/src/main/ipc

**Purpose.** The single registry of every `ipcMain.handle` / `ipcMain.on` the renderer can reach. Keeping them in one file makes the full renderer-facing surface auditable; it mirrors `src/preload/index.ts` one-to-one.

## Files

`auth:getMemories` accepts an optional page cursor. `auth:forgetMemory` requires the main frame, serializes confirmation dialogs and defaults to Cancel. Main reads the text from the server before asking.

`voice:status` accepts a language code and returns only the readiness state. The `voice:statusChanged` event is sent directly from main on worker state transitions.

`auth:getActivity` is read-only and argument-free. It requires the sender to be the app window's main frame, rejects when the session changes during the read, and returns only the parsed, allowlisted list.

`auth:getUsage` is a read-only, argument-free call. The caller cannot choose an account or date.

| File | Responsibility |
|---|---|
| `ipcHandlers.ts` | `registerIpcHandlers(ctx)` where `ctx = { win, connection, onLoggedIn, onLoggedOut, onConversationActiveChanged }`. |

Channels registered (invoke = request/response, send = fire-and-forget):

| Group | Channels |
|---|---|
| screen access | `screenPermission:get` propagates read errors for Settings retry. `screenPermission:set` validates the boolean, persists and updates hello. Runtime checks deny access on errors. |
| consent | `consent:hasConsented`, `consent:record` (invoke) |
| auth | `auth:getSession`, `auth:signup`, `auth:login`, `auth:logout`, `auth:setGroqKey` (invoke) |
| planner model | `planner:get`, `planner:set`, `planner:clear` (invoke; `set` validates string types) |
| settings | `settings:setLanguage` (invoke) |
| audio | `audio:chunk`, `audio:end` (send -> WS `audio_chunk` / `audio_end`) |
| connection | `connection:retryNow` (send) |
| conversation | `conversation:setActive`, `conversation:cancelAutomation`, `conversation:cancelTask` (send) |
| shell | `shell:openMicSettings`, `shell:openPrivacyPolicy` (send) |
| custom apps | `customApps:list`, `customApps:remove` (invoke) |
| speech | `tts:speak` (invoke), `tts:stop` (send), `voice:synthesize` (invoke; returns base64 WAV or null) |

## How it fits

- Called once from `../index.ts`. Delegates to `../auth`, `../ws`, `../consent.ts`, `../customApps`, `../tts`, `../voice`, `../automation`, `../agent`.
- Events main -> renderer (`auth:sessionChanged`, `connection:status`, `conversation:*`, `hotkey:pressed`) are sent with `webContents.send` from `../index.ts` and `../agent/agentHost.ts`, not here.
- Flow doc: [desktop-startup-and-ipc](../../../../docs/flows/desktop-startup-and-ipc.md).

## Invariants & gotchas

- Treat all arguments as untrusted (the renderer is the less-trusted side). Existing validation is uneven: `planner:set` and `voice:synthesize` type-check; others rely on TypeScript only. Add runtime checks for anything new that reaches a shell, filesystem or URL.
- `conversation:cancelAutomation` cancels a PC-agent task first, else an old-style automation. `conversation:cancelTask` sends `task_cancel` (stops the server tool loop) and is safe when nothing runs.
- `shell:openMicSettings` opens `ms-settings:privacy-microphone`, which is Windows-only; on Linux it does nothing useful (unverified what `openExternal` does with that URI there).
- Login/signup call `ctx.onLoggedIn()` (opens the WS) after tokens are stored.

## When you change X, also change Y

- Adding/removing a channel: `../../preload/index.ts` and `../../renderer/jarvis.d.ts` (the three-file rule), then the renderer caller.
- New session-affecting handler: consider `../index.ts` `afterLogin`/`afterLogout`.

## Tests

None automated; the three files are kept in sync by hand and `npm run typecheck` catches renderer/type drift but not a missing channel string.
