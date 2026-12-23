# server/src/auth

**Purpose:** Account and device identity: signup/login, short-lived JWT access tokens, rotating refresh tokens, single-use WebSocket tickets, and per-user settings endpoints (BYOK Groq key, PC-agent planner model, language). Also throttles the unauthenticated endpoints.

## Files

`GET /auth/me/memories` supports a UUID page cursor (`after`) or a single exact `id`. `DELETE /auth/me/memories/:id` scopes the delete to the verified account and returns 404 for either an absent or foreign ID.

`GET /auth/me/activity` returns the verified account's 20 newest turns as outcome plus allowlisted action names (see `../tasks/activity.ts`). Identity comes only from the bearer token (a `userId` query parameter is ignored); responses are `private, no-store`.

`GET /auth/me/usage` uses the verified bearer identity and current UTC date to read just four UsageEvent counters. No row returns zeros. Responses are private and uncached.

| File | Responsibility |
|---|---|
| `routes.ts` | `authRouter` (mounted at `/auth` with `express.json()`): `POST /signup`, `POST /login`, `POST /refresh`, `POST /ws-ticket`, `POST /logout`, `PUT`/`DELETE /me/groq-key`, `GET`/`PUT`/`DELETE /me/planner-model`, `PUT /me/language`. Zod-validates bodies; upserts the `Device` row (name, platform, capabilities) on signup/login |
| `jwt.ts` | `signAccessToken` / `verifyAccessToken`; payload is `{ userId, deviceId }`, TTL from `JWT_ACCESS_TTL_SECONDS` |
| `middleware.ts` | `requireAuth`: Bearer token to `req.auth`; 401 `missing_bearer_token` or `auth_expired` |
| `refreshTokens.ts` | `issueRefreshToken`, `rotateRefreshToken` (reuse detection), `revokeAllForDevice`. Only the sha256 of a token is stored |
| `wsTicket.ts` | `issueWsTicket` (Redis `ws-ticket:<token>`, 30 s TTL) and `consumeWsTicket` (atomic `GETDEL`, single use) |
| `authRateLimit.ts` | Redis fixed-window limiter plus `loginLimiter` (20 per 10 min, per IP and per email), `signupLimiter` (10 per hour per IP), `refreshLimiter` (120 per 10 min per IP) |

## How it fits

- Used by the desktop client (`agent/src/main/auth/authManager.ts`): signup/login return `{ accessToken, refreshToken, expiresIn, language }`; the client then calls `/auth/ws-ticket` and opens `/ws?ticket=...`.
- `ws/server.ts` calls `consumeWsTicket()` and binds `{userId, deviceId}` to one `Session`. `vision/routes.ts` uses `requireAuth`.
- `routes.ts` uses `crypto.ts` (encrypt BYOK and planner keys, hash/random tokens), `agent/providers.ts` (planner allowlist and model-name regex), `i18n/languages.ts`.
- Flow docs: [auth-and-sessions](../../../docs/flows/auth-and-sessions.md), [rate-limits-and-byok](../../../docs/flows/rate-limits-and-byok.md).

## Invariants & gotchas

- **Identity is fixed at the WS handshake.** No later WS message carries a user id, so cross-user leakage is structural, not policy.
- **The ticket is single-use on purpose.** `GETDEL` is atomic; get-then-del let two simultaneous upgrades both succeed. It exists to keep the long-lived JWT out of the WS URL (proxy logs).
- **Refresh rotation claims the old token with a conditional `updateMany` before issuing the child.** The older read-then-write let two concurrent refreshes fork the chain. Reuse of a revoked, replaced or expired token revokes every un-revoked token for that (user, device).
- **Login uses a dummy bcrypt hash** (`DUMMY_PASSWORD_HASH`, cost 10) so unknown-email timing matches real hashes. Passwords are limited to 8..128 chars (bcrypt only reads 72 bytes; unbounded is a CPU-burn vector).
- **`authRateLimit.ts` fails open** if Redis is down (an outage must not lock everyone out). The per-account login bucket only delays, never locks. Behind Render's proxy, `app.set("trust proxy", 1)` in `index.ts` is what makes `req.ip` per-client.
- **BYOK and planner API keys are stored encrypted (AES-256-GCM) and never sent back.** `GET /me/planner-model` returns provider/model metadata and the provider list (see `routes.ts` around line 176; exact response fields unverified).
- Language and planner provider are validated against fixed allowlists, not free text.

## When you change X, also change Y

- New or changed endpoint: the client call sites in `agent/src/main/auth/` and, if the renderer needs it, the `window.jarvis` trio (`preload/index.ts`, `ipc/ipcHandlers.ts`, `renderer/jarvis.d.ts`).
- Token claims or TTLs: `middleware.ts`, `ws/server.ts` flow, docs in `docs/flows/auth-and-sessions.md`.
- Signup/login `capabilities`: must be tool names the client implements (`agent/src/main/deviceCapabilities.ts`); they filter the schemas offered per device (`../tools/schemas.ts`).
- Prisma `User`/`Device`/`RefreshToken` fields: see [../../prisma/README.md](../../prisma/README.md).
- Adding a limiter: reuse `rateLimit()`; keys must not be attacker-controlled unbounded strings (`emailOf` caps at 320 chars).

## Tests

`authRateLimit.test.ts` (limit then 429 with `Retry-After`, independent keys, fails open; mocks Redis). `routes.test.ts` drives the real router with a mocked database (signup, login, devices, memories, usage, Activity). There are no direct tests for `refreshTokens.ts` or `wsTicket.ts`. Run `npx vitest run src/auth` from `server/`.
