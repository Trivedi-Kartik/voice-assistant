# agent/src/main/hotkey

**Purpose.** The global push-to-talk trigger. Emits a single "toggle" signal; the renderer decides whether that means start or stop.

## Files

| File | Responsibility |
|---|---|
| `triggerSource.ts` | `TriggerSource` interface (`start(onPress)`, `stop()`), written so other trigger types can plug in. |
| `hotkeyTriggerSource.ts` | Registers `CommandOrControl+Shift+Space` via `globalShortcut`. |

## How it fits

- `../index.ts` creates `HotkeyTriggerSource` and forwards presses as `hotkey:pressed` to the renderer; `renderer/App.tsx` `toggleMic()` handles it (same function as the mic button).
- A wake-word source would implement the same interface (`../wakeword/`, not wired).
- Flow doc: [desktop-startup-and-ipc](../../../../docs/flows/desktop-startup-and-ipc.md).

## Invariants & gotchas

- Deliberately a single `onPress` signal, not activate/deactivate: if main tracked its own recording state, the button and hotkey could disagree and start two recorders. The renderer is the single source of truth.
- While a PC task or automation panel is showing, the same press means "Stop" (handled in `App.tsx`).
- `globalShortcut.register` returns false if the combo is taken by another app; the result is not checked here (silent failure, unverified how often it happens). The accelerator is also mentioned in UI copy (`MicButton` comment) and dictionaries, so grep before changing it.

## Tests

None.
