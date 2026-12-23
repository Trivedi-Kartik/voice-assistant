# Flow: authentication, tokens, WS tickets and session binding

A user signs up or logs in on one device. The server returns a short-lived access JWT and a rotating refresh token; the access token stays in desktop main-process memory and the refresh token is stored encrypted on disk. To open the WebSocket the desktop first fetches a single-use ticket (30 s, Redis `GETDEL`) and the server binds `{userId, deviceId}` to that one `Session` for the connection's life. Refresh tokens rotate on every use; presenting an already-rotated or expired token revokes every live refresh token for that (user, device) pair.

## Signup, login and WS binding

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant UI as Renderer LoginScreen
  participant M as Desktop main (authManager)
  participant API as Server /auth routes
  participant PG as Postgres (Prisma)
  participant RD as Redis (Upstash)
  participant WS as Server ws/server.ts
  participant SS as Session (one per connection)

  U->>UI: Email and password
  UI->>M: auth signup or login (IPC, no token to renderer)
  M->>API: POST /auth/signup or /auth/login with deviceId, platform, capabilities
  Note over API: Per-IP limiter (signup 10 per hour, login 20 per 10 min per IP and per account). Redis failure lets the limiter fail open
  alt Signup
    API->>API: zod validation, bcrypt cost 10
    API->>PG: create User, upsert Device
  else Login
    API->>PG: find User (dummy bcrypt compare if unknown email)
  end
  API->>PG: create RefreshToken row (SHA-256 of raw token stored, never raw)
  API-->>M: access JWT (HS256, 15 min default) and refresh token
  M->>M: Access token kept in RAM only. Refresh token saved encrypted (safeStorage)
  M->>API: POST /auth/ws-ticket (bearer access token)
  API->>RD: SET ws-ticket random with JSON payload, 30 s TTL
  API-->>M: ticket
  M->>WS: open wss /ws?ticket=...
  WS->>RD: GETDEL ws-ticket (atomic, single use)
  alt Ticket missing or already used
    WS-->>M: close 4401
  else Ticket valid
    WS->>PG: load Device (and user language), reject if missing or revokedAt set
    WS->>SS: create Session with readonly userId, deviceId, capabilities, language
    WS-->>M: auth_ok
    M->>WS: client_hello with features (assistant_audio, pc_agent)
    Note over SS: No later message carries identity. Every tool and turn uses this Session's fields
  end
```

## Refresh rotation and reuse detection

```mermaid
sequenceDiagram
  autonumber
  participant M as Desktop main (single in-flight refresh promise)
  participant API as Server POST /auth/refresh (120 per 10 min per IP)
  participant PG as Postgres refresh_tokens
  participant ATT as Attacker holding an old token

  Note over M: Any refresh is funnelled through one in-flight promise, so two parallel refreshes cannot look like reuse
  M->>API: POST /auth/refresh with current refresh token
  API->>PG: look up by SHA-256 hash
  alt Unknown hash
    API-->>M: 401
  else Token revoked, already replaced, or expired (reuse or stale)
    API->>PG: revoke ALL live tokens for this (userId, deviceId) chain
    API-->>M: 401, user must log in again
  else Token live and unused
    API->>PG: conditional update (revokedAt null, replacedById null) to claim it
    alt Lost the race (another request claimed it first)
      API->>PG: revoke whole (userId, deviceId) chain (reuse)
      API-->>M: 401
    else Won the claim
      API->>PG: create child RefreshToken, link replacedById
      API-->>M: new access JWT and new refresh token
      M->>M: Replace stored refresh token, reset proactive refresh timer at 80 percent of TTL
    end
  end
  ATT->>API: Replays an old token later
  API-->>ATT: Same kill path as above (whole chain revoked)
  Note over M: 4xx except 429 clears the stored token. Network, 5xx or 429 keeps it and reports unavailable
```

## Logout and session end

```mermaid
flowchart LR
  A["POST /auth/logout (bearer)"] --> B["Revoke all live refresh tokens for this device"]
  B --> C["Desktop clears refresh token file and access token"]
  C --> D["Access JWT is not revocable, lives out its TTL (up to 15 min)"]
  E["WS socket closes"] --> F["Session handleDisconnect: cancel loop and PC agent, fail pending tool calls, clear pendingConfirmation"]
```

## Notes

- **Device revocation is not enforced on refresh.** `Device.revokedAt` is read only at WS connect (`server/src/ws/server.ts`). No code in the server sets it, and `/auth/refresh` does not check device state. Unverified beyond a grep of `server/src`.
- **Device upsert keys on `deviceId` only.** A device UUID is client-generated; the server does not check that it belongs to the signing-in user. Impact not verified (see `docs/flows/auth-and-sessions.md`).
- **Language change needs reconnect.** `Session.language` is fixed at connect; a Settings change applies after the next reconnect (unverified at runtime).
- **Access JWT lifetime.** `JWT_ACCESS_TTL_SECONDS` defaults to 900 (15 min). Refresh TTL is `REFRESH_TOKEN_TTL_DAYS`, default 30.
- **Redis down.** Ticket issue and consume fail, so the WS cannot connect; the auth limiter fails open.
- **Tests.** Rate limiting has a test; rotation, ticket and session binding have no dedicated test in this pass (unverified).

## Source of truth

- `server/src/auth/routes.ts` (signup, login, refresh, logout, ws-ticket routes, device upsert, dummy bcrypt compare)
- `server/src/auth/jwt.ts`, `server/src/auth/refreshTokens.ts` (rotation, `killChain`, claim race)
- `server/src/auth/wsTicket.ts` (30 s Redis payload, `GETDEL`)
- `server/src/auth/authRateLimit.ts` (per-IP and per-account limits, fail-open)
- `server/src/ws/server.ts` (ticket check, device load, revokedAt read, `Session.create`, heartbeat)
- `server/src/ws/session.ts` (readonly identity fields, `handleDisconnect`)
- `server/src/crypto.ts` (SHA-256 token hash)
- `server/prisma/schema.prisma` (User, Device, RefreshToken)
- `agent/src/main/auth/authManager.ts` (single-flight refresh, proactive timer, 4xx vs unavailable)
- `agent/src/main/auth/tokenStore.ts` (safeStorage, mode 0600, basic_text warning)
- `agent/src/main/ws/connection.ts` (ticket fetch then WSS open)

Validation: read-only (sequenceDiagram and flowchart blocks checked by reading: `alt`/`else`/`end` balanced, quoted labels). Not parser-validated in this pass.
