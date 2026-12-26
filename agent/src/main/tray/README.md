# agent/src/main/tray

**Purpose.** System tray icon with Show / Log out / Quit. The window shares `iconPath()` with the tray. Both use the PNG generated from KarvixMark.

## Files

| File | Responsibility |
|---|---|
| `trayMenu.ts` | `createTray(win, onLogout)`: builds the tray from `icon.png`; click shows the window. |

## How it fits

- Created in `../index.ts`; `onLogout` there disconnects the WS and calls `authManager.logout()`.
- Icon source is `agent/build/icon.png`, also the electron-builder icon.

## Invariants & gotchas

- Real bug, caught by launching the app: the dev path was one `..` short, and in packaged builds `build/` was never bundled. `iconPath()` now uses `process.resourcesPath/icon.png` when packaged, which only works because `electron-builder.yml` `extraResources` flattens `build/icon.png` to `resources/icon.png` (the bare-string form puts it in `resources/build/`).
- Closing the window quits the app (`window-all-closed` in `../index.ts`), so the tray is not a background-keepalive.

## When you change X, also change Y

- Icon location: `trayMenu.ts` and `agent/electron-builder.yml`.

## Tests

None; verified by launching a packaged build.
