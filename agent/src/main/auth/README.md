# agent/src/main/auth

**Purpose.** Client-side identity: signup/login/refresh/logout against the server's HTTP API, the in-memory access token, the persisted (encrypted) refresh token, and the per-install device id. It is the only module that holds or sends the access token.

## Files

`getMemories` retrieves an authenticated, noncached page. `forgetMemory` re-reads the exact item, requests confirmation using its stored text, and checks the same session before issuing DELETE.

`AuthManager.getUsage()` requests daily usage with the current bearer token. It rejects session changes and validates the returned counters before passing data to IPC.

| File | Responsibility |
|---|---|
| `authManager.ts` | `authManager` singleton: `signup`, `login`, `tryRestoreSession` (`restored` / `none` / `unavailable`), `logout`, `getWsTicket`, proactive refresh at 80% of TTL, `setLanguage`, `setGroqKey` (BYOK), planner-model get/set/clear, `describeScreenshot` (`/vision/describe`), `locateOnScreen` (`/vision/locate`). Exports `SERVER_HTTP_URL`. |
| `serverAwake.ts` | `waitForServer()`: before a sign-in or sign-up, waits up to 60 s for a sleeping server on `/ready`; the credentials are sent only once. |
| `tokenStore.ts` | Saves/loads/clears the refresh token in `userData/auth.enc` via Electron `safeStorage` (mode 0600). Never throws on save. |
| `deviceId.ts` | Random UUID persisted in `electron-store` (`device`); `getDeviceName()` is `os.hostname()`. |

## How it fits

- Called by `../ipc/ipcHandlers.ts` (renderer auth requests), `../index.ts` (restore session, logout from tray), `../ws/connection.ts` (`getWsTicket`), `../tools/takeScreenshot.ts` and `../agent/screen.ts` (vision calls).
- Server counterpart: `server/src/auth/` (routes, refresh rotation, `wsTicket.ts`). Login sends `deviceId`, `deviceName`, `platform` (`windows`/`linux`/`mac`), and `DEVICE_CAPABILITIES`.
- Flow docs: [auth-and-sessions](../../../../docs/flows/auth-and-sessions.md), [rate-limits-and-byok](../../../../docs/flows/rate-limits-and-byok.md).

## Invariants & gotchas

- The access token lives in main-process memory only and never crosses to the renderer. Do not add a generic authenticated-fetch helper; add a narrow method here instead (see the comment on `describeScreenshot`).
- Refresh tokens are single-use and the server revokes the whole (user, device) chain if one is reused, so every refresh goes through one `refreshInFlight` promise. Do not call `/auth/refresh` from anywhere else.
- `tryRestoreSession` distinguishes a rejected token (4xx other than 429: cleared) from "server unreachable / 5xx / cold start" (`unavailable`: token kept). It used to delete the token on any failure and silently log users out when offline. `../index.ts` then retries every 10 s, up to 12 times.
- Proactive refresh retries every 30 s on transient failure until the server actually rejects the token.
- Real bug, caught by tracing a packaged build: `agent/.env` is not bundled, so the hardcoded fallback `https://karvix-server.onrender.com` is the real production default.
- Linux without a keyring: `safeStorage` falls back to `basic_text` (effectively obfuscation). The token is still written (0600) with a warning; with no encryption at all it is not persisted and the user re-logs in next launch.
- `platform` is mapped from `process.platform`; `mac` is accepted by the server schema but macOS is not a supported target.

## When you change X, also change Y

- New server auth endpoint used by the client: add a method here, an IPC handler in `../ipc/ipcHandlers.ts`, the bridge in `../../preload/index.ts` and `../../renderer/jarvis.d.ts`.
- Capability list sent at login: `../deviceCapabilities.ts`.

## Tests

None for this folder. Exercised manually and by `agent/eval/e2e-voice.js` (which signs up a throwaway user against a local server).
