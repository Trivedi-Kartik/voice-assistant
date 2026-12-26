# agent/src/main/updater

**Purpose.** Auto-update from GitHub Releases without interrupting a conversation.

## Files

| File | Responsibility |
|---|---|
| `autoUpdate.ts` | `initAutoUpdater(isConversationActive, onUpdateReady)`: auto-download, checks at startup and every 4 h; on `update-downloaded` calls `onUpdateReady` immediately, or polls every 30 s until the conversation is idle. |

## How it fits

- Started from `../index.ts` with `conversationActive` (kept current by the renderer through `conversation:setActive`) and `autoUpdater.quitAndInstall()`. The `publish` target (GitHub `Trivedi-Kartik/voice-assistant`) is in `agent/electron-builder.yml`.

## Invariants & gotchas

- Never force-quit mid-conversation. Errors are only logged.
- Needs a packaged, published build to do anything; in dev `checkForUpdatesAndNotify` fails and is logged.
- Linux AppImage updates and Windows NSIS use electron-updater's normal channels; behaviour on Linux AppImage was not verified here.
- `index.ts` imports `autoUpdater` itself and passes `quitAndInstall` as the callback; this file only decides when.

## Tests

None. Release procedure: `release-desktop` skill.
