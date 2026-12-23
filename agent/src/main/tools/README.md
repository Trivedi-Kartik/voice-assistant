# agent/src/main/tools

**Purpose.** Executors for the v1 client tools (the ones the server's tool-calling LLM invokes via `tool_call`), the platform-split helpers behind them, and the screenshot/input primitives used by vision features.

## Files

| File | Responsibility |
|---|---|
| `index.ts` | `REGISTRY` of the 9 tools, boot-time drift check against `shared/toolContract.ts`, `dispatchToolCall(name, rawArgs)` (always resolves; zod parse, 10 s timeout, 90 s for `add_custom_app`). |
| `types.ts` | `ToolDefinition` (`name`, `riskLevel`, `permissions`, `parseArgs`, `execute`), `ToolResult`, `RiskLevel`. |
| `openApp.ts`, `closeApp.ts` | Whitelist lookup via `appRegistry`; open via `appExec`. `close_app` is `medium` risk and needs a registered `processName`. |
| `openUrl.ts`, `webSearch.ts` | `shell.openExternal`; http(s) only. `web_search` opens a Google results page and never reads it back (keeps page text out of LLM context). |
| `controlMedia.ts` | Media keys via PowerShell `keybd_event`; Windows-only, returns an error elsewhere. |
| `setReminder.ts` | Stores a relative-delay reminder and returns a verification flag after disk readback (`../reminders`). |
| `readClipboard.ts` | Awaits Electron's clipboard read and returns up to 4000 chars (`medium`, confirmed server-side). Both clipboard routes have synthetic coverage in `agent/test/clipboardAsync.test.js`. |
| `takeScreenshot.ts` | Screenshot -> server `/vision/describe` (`medium`, confirmed server-side). |
| `addCustomApp.ts` | Dispatches by platform; adds to `../customApps`. |
| `appRegistry.ts` / `.win.ts` / `.linux.ts` | Built-in app name -> command table; the un-suffixed file merges user custom apps first and picks the platform table. `appTypes.ts` holds `AppEntry`. |
| `appExec.ts` / `.win.ts` / `.linux.ts` | Launch/close: Windows `cmd /c start ""` + `taskkill /IM /F`; Linux detached `spawn` + `pkill -x -i`. |
| `addCustomApp.win.ts` / `.linux.ts` | Windows: `Get-StartApps` / Store AppIDs / file dialog; Linux: `.desktop` entry lookup. Both enforce a denylist (shells, `sudo`, `reg.exe`...). |
| `computerUse/` | `screenshotStep.ts` (capture, 1280 px max width, JPEG q70, returns `scale`; Wayland via portal), `inputSim.ts` + `.win.ts` + `.linux.ts` (click/type/key/scroll for the legacy automation loop and vision clicks). |

### The `*.win.ts` / `*.linux.ts` convention

OS differences live in sibling files; the un-suffixed file (`appRegistry.ts`, `appExec.ts`, `addCustomApp.ts`, `computerUse/inputSim.ts`) chooses at module load with `process.platform === "win32"` (Linux is the else branch; macOS is not supported). Callers (`openApp.ts`, `closeApp.ts`) import only the un-suffixed file and stay platform-agnostic. Add a new platform-specific tool piece by creating both siblings and a dispatching file with the same exported shape.

## How it fits

- `../index.ts` calls `dispatchToolCall` for every `tool_call`; `../agent/skills.ts` also calls it for `open_app`/`open_url`. Confirmation for medium-risk tools happens on the server as a spoken question resolved by the next voice turn, so by the time `execute()` runs it is already confirmed.
- Server counterparts: `server/src/tools/toolDefinitions.ts` (canonical), `schemas.ts`, `toolNames.ts`; the device's `DEVICE_CAPABILITIES` (`../deviceCapabilities.ts`) gates which schemas the server sends.
- Flow doc: [tool-execution-and-confirmation](../../../../docs/flows/tool-execution-and-confirmation.md); automation: [computer-use-automation](../../../../docs/flows/computer-use-automation.md).

## Invariants & gotchas

- `dispatchToolCall` must always resolve: parse error, throw or timeout all become `{ ok: false, message }` so the server loop never waits on a lost `callId`. ZodErrors are mapped to a friendly message.
- Commands use fixed argv (`execFile`/`spawn`), never shell strings. Windows PowerShell scripts take only values from fixed enums (`control_media`).
- Linux launch uses `spawn` + 250 ms race for `ENOENT` rather than `execFile`, which would hang until the GUI app exits.
- `riskLevel` and `permissions` here are inert metadata (not read by `dispatchToolCall`); the real gate is the server's `CONFIRMATION_PROMPTS`.
- The Linux app registry is explicitly unverified on real desktops and GNOME-biased; the Windows registry is best-effort. `pkill` matches names truncated to 15 chars. Apps without a clean equivalent are intentionally left out on Linux.
- Real bug (comment in `addCustomApp.win.ts`): Store/UWP apps are not exe paths and need `shell:AppsFolder\<AppID>`.
- `inputSim.linux.ts` refuses on Wayland; automation input needs X11. Screenshots on Wayland work through the portal.
- `control_media` is in the registry/contract on every platform but only in `DEVICE_CAPABILITIES` on Windows.

## When you change X, also change Y

Use the `add-tool` skill. In short: `../../shared/toolContract.ts` + `server/src/tools/toolNames.ts`, the file here and its registry entry in `index.ts`, `../deviceCapabilities.ts`, server `toolDefinitions.ts`/`schemas.ts` (confirmation prompts in 7 languages), help text in renderer dictionaries.

## Tests

No agent-side tests for the tools. `index.ts` self-checks the registry against `TOOL_NAMES` on load; server has `toolDefinitions.test.ts`.
