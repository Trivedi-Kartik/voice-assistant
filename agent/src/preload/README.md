# agent/src/preload

**Purpose.** The only bridge between the sandboxed renderer and the main process: `contextBridge.exposeInMainWorld("jarvis", ...)`. No `ipcRenderer`, `require` or Node API is exposed.

## Files

`auth.getMemories(after?)` returns a bounded page. `auth.forgetMemory(id)` asks for native confirmation and returns false on cancellation. Neither method accepts an account identifier.

`voice.status(language)` requests local voice readiness. `voice.onStatusChanged(cb)` delivers no native event data and returns an unsubscribe function.

`window.jarvis.auth.getUsage()` invokes `auth:getUsage` without arguments. Only the date and recorded totals cross the bridge.

| File | Responsibility |
|---|---|
| `index.ts` | Defines `window.jarvis`: `platform`, `tts`, `voice`, `consent`, `auth`, `planner`, `settings`, `audio`, `connection`, `conversation`, `hotkey`, `shell`, `customApps`. Event subscriptions (`on*`) wrap `ipcRenderer.on` and only forward payloads, never the event object. |

## How it fits

- Loaded by `../main/window.ts` (`preload: dist/preload/index.js`). Each method maps to a channel in `../main/ipc/ipcHandlers.ts`; events come from `webContents.send` in `../main/index.ts` and `../main/agent/agentHost.ts`. Typed in `../renderer/jarvis.d.ts`.
- Flow doc: [desktop-startup-and-ipc](../../../docs/flows/desktop-startup-and-ipc.md).

## Invariants & gotchas

- This file is the allowlist: anything not listed here is unreachable from the renderer. Keep it narrow; never expose a generic `invoke(channel, ...)`.
- `platform` is a plain string (not IPC) because the renderer needs it synchronously to choose the TTS engine.
- Listener registrations (`onTranscript`, etc.) are never removed; they are called once from `App.tsx`'s mount effect. Re-registering would duplicate callbacks.
- Sandboxed preloads cannot import arbitrary modules; keep it dependency-free (only `electron`).
- `onAssistantText` coerces `audioFollows` to boolean and `replyId` to string/undefined.

## When you change X, also change Y

- Any API change touches three files: `index.ts` (here), `../main/ipc/ipcHandlers.ts` (handler or `webContents.send`), `../renderer/jarvis.d.ts` (type). Then update callers in the renderer.

## Tests

None; `npm run typecheck` in `agent/` checks the renderer's use of `jarvis.d.ts` but not that it matches this file.
