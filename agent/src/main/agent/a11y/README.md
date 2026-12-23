# agent/src/main/agent/a11y

**Purpose.** Per-OS bridges that read real window elements (names, roles, values) and operate them without pixels, plus the Wayland xdg-desktop-portal helper for keyboard/mouse input and screenshots. `ui.ts` talks only to `provider.ts`, which speaks one JSON protocol to either backend.

## Files

| File | Responsibility |
|---|---|
| `provider.ts` | `runA11y()` / `a11yAvailable()`: picks UIA on `win32`, AT-SPI on `linux`, otherwise "unsupported". Holds `MISSING_A11Y_HINT`. |
| `atspi.ts` | Runs `atspi_helper.py` with `python3 -c <source> <json>` (source read via `fs`, so it works inside `app.asar`); caches availability. |
| `atspi_helper.py` | Linux AT-SPI2 helper, one request per process. Commands: `windows`, `snapshot`, `act` (`click`/`set_text`/`insert_text`/`focus`). Elements are addressed by child-index path + expected role + name so stale ids are refused. |
| `uia.ts` | Runs `uia_helper.ps1` via `powershell.exe -File`. The script is written (UTF-8 with BOM) to `userData/helpers/uia_helper.<hash>.ps1` because PowerShell cannot read from asar. |
| `uia_helper.ps1` | Windows UI Automation helper, same JSON protocol as the Python one (plus `focused_editable`, op `close`). ASCII-only source for PowerShell 5.1. |
| `portal.ts` | Long-lived `python3` process for `portal_helper.py`: start (user approves once, restore token saved to `userData/portal-token`, mode 0600), `portalKeys`, `portalType`, `portalClickAt`, `portalScreenshot`, `stopPortal`. |
| `portal_helper.py` | JSON-lines helper for the RemoteDesktop and ScreenCast portals (keys, text, `click_at`, `shot` via GStreamer; frames kept in memory, never written to disk). |

## How it fits

- Called by `../ui.ts` (snapshots/actions), `../desktop.ts` (Wayland typing/hotkeys), `../screen.ts` (portal click), and `../../tools/computerUse/screenshotStep.ts` (Wayland screenshots). `../../index.ts` calls `stopPortal()` on quit.
- Flow doc: [pc-task-agent](../../../../../docs/flows/pc-task-agent.md).

## Invariants & gotchas

- Linux needs `python3-gi` and `gir1.2-atspi-2.0` (`sudo apt install python3-gi gir1.2-atspi-2.0`); without them `ui` actions report a missing-accessibility hint. `portal_helper.py` additionally needs GStreamer for screenshots.
- GNOME's remote-interaction dialog has an "Allow Remote Interaction" checkbox unticked by default. If the user shares the screen but grants no keyboard/mouse, `portal.ts` deliberately does not remember that choice and stops the session so they are asked again. After a decline it backs off rather than nagging; the agent falls back to accessibility.
- Portal restore tokens are single-use; the newest is persisted. `START_TIMEOUT_MS` (85 s) is just under the device act timeout (90 s) so the user can read the dialog.
- `uia_helper.ps1` is written without access to Windows and is UNTESTED on real Windows (see `agent/test/uia-smoke.ps1`). The file must stay ASCII (a recent commit fixed PS 5.1 parse errors).
- `ExecutionPolicy Bypass` applies to this one process and our own file only.
- The helpers are copied into `dist/` by `agent/scripts/copy-assets.js`; `atspi.ts`/`uia.ts` fall back to the `src/` path in dev.
- Wayland blocks synthetic input from apps: that is why accessibility actions (`click`, `set_text`) are preferred over key events.

## When you change X, also change Y

- The JSON request/response shape: both `atspi_helper.py` and `uia_helper.ps1` (and `HelperResult` in `atspi.ts`), plus consumers in `../ui.ts`.
- Add a helper file: `agent/scripts/copy-assets.js`.
- Portal commands: `portal_helper.py` and `portal.ts` together.

## Tests

`agent/test/uia-smoke.ps1` (manual, Windows: opens Notepad, lists, snapshots, types, closes). Linux helpers are covered only by the eval UI tasks (`node_modules/electron/dist/electron --no-sandbox eval/run-eval.js --ui`). No automated unit tests.
## Linux focused text fallback

The desktop supplies the verified frame path, app and title for `focused_editable` and `insert_text`. AT-SPI checks for a unique active frame and an active permission dialog before lookup. Insertion resolves the field inside the verified frame and checks that it still has focus. From the repository root, `python3 agent/test/atspi-focus.test.py` checks the final frame gate on a synthetic accessibility tree.
