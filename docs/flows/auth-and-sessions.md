# Flow: authentication, tokens, WS tickets and sessions

Verified against code on 2026-12-12.

## Purpose
Strangers sign up, get a short-lived access token plus a rotating refresh token, open a WebSocket with a single-use ticket, and every message on that socket is bound to one `{userId, deviceId}` for the connection's lifetime.

## Actors / files
Server: `server/src/auth/{routes,jwt,middleware,refreshTokens,wsTicket,authRateLimit}.ts`, `crypto.ts`, `ws/server.ts`, `ws/session.ts`, `ws/userLock.ts`, Prisma `User`/`Device`/`RefreshToken`. Agent: `agent/src/main/auth/{authManager,tokenStore,deviceId}.ts`, `ws/connection.ts`, `ipc/ipcHandlers.ts`, `main/index.ts`, renderer `LoginScreen.tsx`.

## Sequence: signup / login
1. `LoginScreen` -> `window.jarvis.auth.signup|login` -> IPC `auth:signup|login` (`ipcHandlers.ts:31-41`) -> `authManager.postCredentials` (`authManager.ts:207`) sends `{email,password,deviceId,deviceName,platform,capabilities}`. `deviceId` is a UUID generated once and kept in `electron-store` (`deviceId.ts:7-14`).
2. Server `POST /auth/signup` (`routes.ts:55`): per-IP limiter 10/h (`authRateLimit.ts:59-64`), zod validation (password 8-128 chars, `routes.ts:21-33`), 409 if email exists, bcryptjs cost 10 (`:74`), create `User`, `upsertDevice` (`:35-47`), `issueSessionTokens` (`:49-53`).
3. `POST /auth/login` (`:81`): limiter 20/10 min per IP and per account (`authRateLimit.ts:49-57`). Always runs a bcrypt compare, against a dummy hash for unknown emails, to prevent timing-based email enumeration (`:89-96`).
4. Tokens: access JWT HS256 `{userId,deviceId}` TTL `JWT_ACCESS_TTL_SECONDS` default 900 (`jwt.ts:9-11`, `env.ts:25`); refresh token = 32 random bytes base64url, only its SHA-256 stored (`refreshTokens.ts:10-17`, `crypto.ts:33-39`), TTL `REFRESH_TOKEN_TTL_DAYS` default 30.
5. `authManager.applyTokens` (`:248-253`): access token kept in main-process memory only; refresh token written by `saveRefreshToken`; proactive refresh timer at 80% of TTL (`:259-269`). The renderer never sees either token.

## Sequence: refresh rotation and reuse detection
1. `POST /auth/refresh` (`routes.ts:102`, 120/10 min per IP) -> `rotateRefreshToken` (`refreshTokens.ts:29`).
2. Unknown hash -> null (401). A token that is revoked, already replaced, or expired -> `killChain()` revokes **every** live refresh token for that (user, device) and returns null (`:34-44`).
3. Otherwise claim it with a conditional `updateMany` (`revokedAt: null, replacedById: null`); losing a race = reuse = `killChain` (`:50-57`). Then issue the child and link `replacedById` (`:59-61`).
4. Agent side: all refreshes funnel through one in-flight promise (`authManager.ts:60,227-246`) because a double refresh would trip reuse detection and log the user out. 4xx (except 429) = rejected, token cleared; network/5xx/429 = "unavailable", token kept (`:39-47,240`).
5. Startup: `tryRestoreSession` (`:74-85`) uses the stored refresh token; main retries every 10 s up to 12 times if the server is cold-starting (`main/index.ts:147-159`).
6. Logout: `POST /auth/logout` (bearer) -> `revokeAllForDevice` (`routes.ts:137-144`); agent clears memory + token file (`authManager.ts:87-98`). The access token is not revocable and lives out its TTL.

## Sequence: WebSocket handshake and binding
1. After login main calls `connection.connect()`; `Connection.open` fetches `POST /auth/ws-ticket` (bearer; one automatic refresh-and-retry on 401, `authManager.ts:121-137`).
2. Server `issueWsTicket` stores `ws-ticket:<random>` = JSON payload in Redis with 30 s TTL (`wsTicket.ts:8-18`).
3. Agent opens `wss://.../ws?ticket=...` (`connection.ts:94`).
4. `ws/server.ts:64-92`: missing ticket -> close 4401; `consumeWsTicket` uses atomic `GETDEL` (single use, `wsTicket.ts:24`) -> 4401 if absent; loads `Device` (+ user language) and closes 4401 if missing or `revokedAt` set (`:79-86`); updates `lastSeenAt`; `Session.create(ws, userId, deviceId, capabilities, language)` (`:89-90`); sends `auth_ok`.
5. The `Session` constructor makes `userId`, `deviceId`, `capabilities`, `language` readonly (`session.ts:155-166`). No later message is trusted for identity; `pendingCalls` is per-instance so a stray `callId` cannot cross users (`:112-116`).
6. On `auth_ok` the agent sends `client_hello` (`main/index.ts:34-38`). A heartbeat pings every 30 s and terminates dead sockets (`ws/server.ts:19-35`). `ws.on("close"|"error")` -> `handleDisconnect`.

## Token storage on desktop
- Access token: `AuthManager.session` field, RAM only (`authManager.ts:52-53`).
- Refresh token: `<userData>/auth.enc`, encrypted with Electron `safeStorage` (DPAPI / keyring), mode 0600 (`tokenStore.ts:13-26`). If encryption is unavailable it is not persisted (re-login next launch). Linux `basic_text` backend only obfuscates and logs a warning (`:23-27`).
- Device id and consent in `electron-store` files `device`, `consent`.

## User lock
`ws/userLock.ts`: in-memory `Set<userId>`; `tryAcquireUserLock` in `runTurn` (`session.ts:345`), released in `finally` (`:586`). A second device or a rapid second utterance gets `turnInProgress`. It is not shared across processes: scaling past one Render instance breaks it. A `pc_task` holds it for the task's duration (budget 10 min).

## Failure modes
| Failure | Result |
|---|---|
| Redis down | ticket issue/consume fails -> WS cannot connect; auth limiter fails open (`authRateLimit.ts:33-35`) |
| Neon blip during connect | `handleConnection` catch closes 1011 (`ws/server.ts:57-61`) |
| Refresh token reused | whole device chain revoked; user must log in again |
| Access token expired during WS use | ticket fetch refreshes once; an already-open socket is unaffected until it drops |
| Render cold start | agent keeps token, retries (see step 5 above) |

## Invariants not to break
Hash-only refresh storage; rotation + reuse kill-chain; single-use 30 s ticket; identity fixed at handshake; access token never in renderer; refresh/login limiters stay in front of bcrypt.

## Observations (verify before relying on)
- `Device.revokedAt` is read at WS connect but no code path sets it (`grep revokedAt server/src`: only reads and refresh-token updates). `/auth/refresh` does not check device state.
- Fixed 2026-12-12 (plan: docs/plans/2026-12-12-security-and-doc-fixes.md). `upsertDevice` now refuses a `deviceId` owned by another account (`409 device_belongs_to_another_account`, row unchanged; signup refuses before creating the user). The WS connect also checks `device.userId === ticket userId` and closes `4401 device_owner_mismatch`. Tests: `server/src/auth/routes.test.ts`, `server/src/ws/server.e2e.test.ts`. Before the fix, a foreign device UUID rewrote that row (`updateMany` is now scoped by owner).
- Fixed 2026-12-12: the session re-reads `User.language` at the start of every turn (`session.ts` `refreshLanguage`), so a Settings change applies without reconnecting. A failed read keeps the last value and the turn continues. Test: `server/src/ws/session.test.ts` (per-turn language).

## Where to change what
TTLs/caps: `server/src/env.ts`. Limits: `authRateLimit.ts`. Password policy: `routes.ts:21-33`. New auth field: also update `authManager.ts` payload.

## Tests
`server/src/auth/authRateLimit.test.ts`. Rotation, ticket and session binding have no dedicated tests (unverified: grep `refreshTokens` in tests found none).
