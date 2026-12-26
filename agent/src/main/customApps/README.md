# agent/src/main/customApps

**Purpose.** Per-device store of user-added apps (name -> launch command), created through the `add_custom_app` tool and viewable/removable from Settings. Merged ahead of the built-in app lists when resolving `open_app` / `close_app`.

## Files

| File | Responsibility |
|---|---|
| `customAppStore.ts` | `electron-store` (`custom-apps`): `listCustomApps`, `findCustomApp`, `addCustomApp` (same name replaces), `removeCustomApp`. Entry: `{ name, openCommand, processName?, args? }`. |

## How it fits

- Written by `../tools/addCustomApp.win.ts` / `addCustomApp.linux.ts`; read by `../tools/appRegistry.ts` (`lookupApp`, `knownAppNames`, custom entries win over built-ins); listed/removed by `../ipc/ipcHandlers.ts` (`customApps:list`, `customApps:remove`) for `SettingsPanel`.
- Flow doc: [tool-execution-and-confirmation](../../../../docs/flows/tool-execution-and-confirmation.md).

## Invariants & gotchas

- Names are lower-cased and trimmed; keys must match `appRegistry` convention.
- Windows `openCommand` is an exe path or `shell:AppsFolder\<AppID>` (Store/UWP, no `processName`, so it can be opened but not closed). Linux uses `openCommand` + `args` from a `.desktop` Exec line.
- Local only, never synced to the server or other devices. The IPC `customApps:list` return type in `jarvis.d.ts` omits `args`.
- Removal from Settings is a plain action (no spoken confirmation).

## When you change X, also change Y

- The `CustomApp` shape: both `addCustomApp.*.ts`, `appRegistry.ts`, and `../../renderer/jarvis.d.ts` / `SettingsPanel.tsx`.

## Tests

None.
