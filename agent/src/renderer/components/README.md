# agent/src/renderer/components

**Purpose.** React screens and widgets. Localized copy comes from `useDictionary()` and `i18n/voiceCopy.ts`. Native calls go through `window.jarvis`.

## Files

`ActivityPanel.tsx` loads recent turn results on demand through the authenticated bridge. It displays translated outcomes and translated action names (`activityActionLabel`; unrecognised names show "Other action"). Closing the panel or changing sessions discards its view and pending reads. The check-first hint is guidance for inspection and never executes an action.

`MemoryCard.tsx` lists preferences as plain text on request. Hide and unmount discard the list. Native confirmation is owned by main. After ambiguous errors reload the list before retrying.

`VoicePreview.tsx` displays local voice status and plays a fixed phrase in Settings. Only idle sessions can preview. Closing Settings or changing language stops playback. VoiceHome shows a notice when local speech is unavailable or starting.

`UsageCard.tsx` shows recorded UTC-day totals. The card fetches only on demand and clears stale values on errors. It contains the eight localized labels for this view.

| File | Responsibility |
|---|---|
| `ConsentScreen.tsx` | Optional device-wide screenshot grant, disabled initially. First-run explicit consent (`jarvis.consent.record`), link to the privacy policy. Separate from the OS mic prompt. |
| `LoginScreen.tsx` | Login/signup form; sends credentials to main via `jarvis.auth.login/signup`. |
| `StatusIndicator.tsx` | Connection state and a retry action (`jarvis.connection.retryNow`). |
| `VoiceHome.tsx` | Localized examples, status and transcript. Rotating examples never starts the mic. Voice controls use the same toggle as the hotkey. |
| `KarvixMark.tsx`, `Landscape.tsx` | Shared inline SVG identity (run `node scripts/render-icon.js` from agent after changing the mark) and illustrated landscape for account and voice screens. |
| `VoiceOrb.tsx` | Legacy orb, no longer mounted in the main window. |
| `MicButton.tsx` | Click target that calls `toggleMic()`; same path as the hotkey. |
| `BotMascot.tsx`, `BotAvatar.tsx`, `Particles.tsx` | Legacy decorative assets, no longer mounted in the main window. |
| `ConversationView.tsx` | Transcript of user/assistant turns. |
| `PortalGrid.tsx` | Legacy empty state. The main window now uses VoiceHome. |
| `PanelDialog.tsx` | Native modal focus management. Escape closes Help, Settings or Activity. Automation has no dismiss handler and remains visible until the task ends. |
| `HelpPanel.tsx` | "What can I ask?" (icons index-matched to `t.help.groups`). |
| `SettingsPanel.tsx` | Language picker, general Groq key, separate PC planner key, custom apps and privacy. Planner choices come from the server. Switching provider clears both draft fields. Keep this invariant covered in `agent/test/plannerSettings.test.js`. |
| `AutomationPanel.tsx` | Overlay shown while a PC task or automation runs: goal, step list, Stop button. |

Keep the Settings jump menu in heading order and match its options to the sections currently rendered. Jumping focuses a heading without unmounting fields, saving drafts or changing switches.

## How it fits

- Composed in `../App.tsx`. Reads/writes `../state/store.ts`; strings from `../i18n`. Panels reuse the same full-screen overlay CSS class from `../styles.css`.
- Flow docs: [rate-limits-and-byok](../../../../docs/flows/rate-limits-and-byok.md), [pc-task-agent](../../../../docs/flows/pc-task-agent.md), [i18n](../../../../docs/flows/i18n.md).

## Invariants & gotchas

- Components never hold tokens or call the server; secrets (API keys) are sent over IPC and cleared from state after saving (planner key).
- `HelpPanel` and `PortalGrid` icons are matched by array position, so reordering the dictionaries' groups/cards without reordering the icons silently mismatches them.
- `SettingsPanel` hides the planner-model section if `planner.get()` fails (older server).
- The mic-blocked banner's button calls `shell.openMicSettings`, which opens a Windows `ms-settings:` URI (not meaningful on Linux).

## When you change X, also change Y

- New label/string: `../i18n/types.ts` + all 8 dictionaries.
- New component calling native code: the `window.jarvis` three-file rule (preload, ipcHandlers, `jarvis.d.ts`).
- New tool or capability to advertise: help/portal text in dictionaries (and `confirms` flags mirroring server confirmation prompts).

## Tests

None.
