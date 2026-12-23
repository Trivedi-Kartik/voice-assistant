# agent/src/renderer/state

**Purpose.** The renderer's global UI state (Zustand).

## Files

| File | Responsibility |
|---|---|
| `store.ts` | `useAppStore`: `loggedIn` (`null` until known), `language`, `connectionStatus`, `micState` (`idle/listening/thinking/speaking`), `turns`, `lastError`, setters, and `resetConversation()`. Exports `UiStatus`, `MicState`. |

## How it fits

- Written mostly by `../App.tsx` event handlers; read by components and by `../i18n/index.ts` (`useDictionary`). Event handlers registered once on mount read `useAppStore.getState()` directly to avoid stale closures.
- Flow doc: [desktop-startup-and-ipc](../../../../docs/flows/desktop-startup-and-ipc.md).

## Invariants & gotchas

- Not persisted. The server is the source of truth for the language (hydrated from `auth:getSession`); the login state comes from main.
- `resetConversation()` runs on logout so the next account on a shared machine never sees the previous transcript.
- `UiStatus` must match main's `ConnectionStatus` (`../../main/ws/connection.ts`); `setConnectionStatus` casts without checking.
- `micState` is the single source of truth for "are we recording", used by `toggleMic()`.

## When you change X, also change Y

- New connection status or mic state: `StatusIndicator.tsx` / `VoiceOrb.tsx`, `dictionaries` (`orbLabels`, status text).

## Tests

None.
