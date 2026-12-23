# agent/src/main/ws

**Purpose.** The client's WebSocket connection to the server: ticket-authenticated connect, JSON framing, and the reconnect/backoff policy.

## Files

| File | Responsibility |
|---|---|
| `connection.ts` | `Connection` class: `connect()`, `disconnect()`, `retryNow()`, `send(ClientMessage)`; status callback (`idle` / `connecting` / `connected` / `reconnecting` / `error`) and `onServerMessage`. `SERVER_WS_URL` defaults to `wss://karvix-server.onrender.com`. |

## How it fits

- Owned by `../index.ts` (passes `onStatus`, `onServerMessage`); used by `../ipc/ipcHandlers.ts` to send audio and cancels.
- Gets its one-time ticket from `authManager.getWsTicket()` (`POST /auth/ws-ticket`), then opens `/ws?ticket=...`. Identity is bound server-side at that point (`server/src/ws/server.ts`); no later message carries identity. `ClientMessage` still lists an `auth` variant that this client never sends (unverified whether the server still accepts it).
- Flow docs: [auth-and-sessions](../../../../docs/flows/auth-and-sessions.md), [voice-turn](../../../../docs/flows/voice-turn.md).

## Invariants & gotchas

- Backoff: `min(1s * 2^(n-1), 30s)`, up to 5 silent retries, then status `error` and the UI shows "Retry" (`retryNow()`).
- A ticket-fetch failure goes through the same retry policy (a brief network blip used to end the chain after one attempt).
- `detachSocket()` removes all listeners before closing, so a late `close` from an old socket cannot schedule a second reconnect or deliver messages after logout/login (real double-socket bug).
- `retryCount` resets only on `auth_ok`.
- `send()` silently drops messages when the socket is not open (audio chunks into a dead socket give no error). The renderer ends the session on `reconnecting`/`error` for this reason.
- Malformed frames are ignored.
- The server's per-user turn lock is in-memory, so this client assumes a single server instance.

## When you change X, also change Y

- Message shapes: `../../shared/protocol.ts` and `server/src/protocol.ts`.
- Status values: `renderer/state/store.ts` (`UiStatus`) and `StatusIndicator.tsx`.

## Tests

None directly; `agent/eval/e2e-voice.js` speaks the same protocol against a local server.
