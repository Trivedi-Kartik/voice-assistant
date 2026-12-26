# What Karvix can actually do right now

A living, user-facing summary of shipped functionality — not what's planned
(`ROADMAP.md`), not why it's built this way (`docs/ARCHITECTURE.md`), not a
dated history (`docs/CHANGELOG.md`). Just: what works today, if you talk to
it right now. Update this file in the same change as any new/changed tool or
capability — this is the checklist item `ROADMAP.md`'s Phase 3 section
already calls for on every increment.

## Talking to it

- **Hotkey:** `Ctrl+Shift+Space`, system-wide — works from any app, you don't
  need to switch to the Karvix window first. Press to start, press again to
  stop; Karvix's window is never auto-raised, so whatever you were looking at
  stays on screen and in focus.
- There's also a clickable mic button inside the Karvix window itself — that
  one does need the window visible.
- The current desktop uses installed Kokoro for speech. German and Thai are text-only with this voice.

## PC beta file changes

Karvix checks the changed text after creating, replacing or appending to a document. If the reply is lost or the check fails, inspect the document before repeating your request. The change may already be present. If another editor replaces the file while you are approving an overwrite, Karvix stops. [Local test results](testing/EVIDENCE.md#2026-12-20--verified-pc-file-writes)

## Things it can do (tools)

### English shortcuts

Try “Open Chrome”, “Launch Firefox”, “Open Calculator” or “Open VS Code”. Windows devices with media controls also accept “Volume up” and “Turn the volume down”. For a reminder, say “Remind me in one minute to check the notes” or “Remind me in 2 hours to call Sam”. Use a number or “one” and a delay of up to seven days. These commands skip the reasoning model when matched. Speech transcription still requires a connection. Other phrasings and languages follow the existing assistant flow.

| Say something like... | What happens |
|---|---|
| "Open Chrome" / "Open the camera" / "Open file explorer" | Launches one of a fixed set of whitelisted apps — browsers, editors, Office, Spotify/VLC, WhatsApp/Teams/Slack/Discord/Zoom, camera, file explorer, task manager, paint, settings, control panel, terminal, PowerShell, and a few more. Full list: `agent/src/main/tools/appRegistry.ts`. |
| "Close Chrome" / "Close Spotify" | Force-closes a running app from that same list — **always asks you out loud to confirm first** ("Close Chrome? Say yes to confirm."), since this can lose unsaved work. Say "yes" (or similar) on your next turn to actually close it — anything else, including staying silent or saying something unrelated, cancels it. No popup, no mouse needed. File Explorer, Settings, and Control Panel can never be closed this way (closing them would take down the whole desktop shell, not just one window). |
| "Search for the best pizza in Ahmedabad" | Opens a web search in your default browser. It only opens the tab — the assistant never reads the results back into the conversation. |
| "Open example.com" | Opens a specific URL in your default browser. |
| "Pause/play the music" / "Skip this song" / "Turn the volume up" / "Mute" | Simulates the actual media keys, so it works no matter which app is currently playing audio. |
| "Remind me to call mom in 20 minutes" | Sets a reminder that fires as a desktop notification after that delay. Only understands **relative** delays ("in 20 minutes," "in 2 hours") — not "at 6pm" yet, since nothing tells it your timezone. Stored only on this device: it needs the app running (the system tray counts) at fire time, doesn't sync to other devices, and if the app was fully closed when a reminder was due, it fires as soon as you reopen it instead of being lost. |
| "I prefer Chrome over Edge" / "I live in Ahmedabad" | The assistant may explicitly choose to remember something you said as a durable fact, and bring it back up in later conversations (semantic recall, not literal keyword match). It only remembers when it decides something is clearly worth it — not a passive transcript scan of everything you say. |
| "What's on my clipboard?" / "Can you fix the grammar in what I copied?" | Reads your current clipboard text and shares it with the assistant — **always asks you out loud to confirm first**, since clipboard contents can be private (passwords, OTPs, anything). Say "yes" on your next turn to actually share it. Long content gets truncated to 4,000 characters. |
| "What's this error say?" / "Describe what's on my screen" | Takes a screenshot of your primary monitor and describes it back to you — **always asks you out loud to confirm first**, since this is the most sensitive thing the assistant can access (a screenshot goes to a cloud AI model to be described). Say "yes" on your next turn to actually take it. Since the hotkey is global, you don't need to switch to Karvix to use this — say it while looking at whatever you want described, and Karvix's own window is never brought to the front during the process. Only your primary monitor is captured, not every screen. |
| "Add Photoshop as an app I can open" | **Always asks you out loud to confirm first.** Say "yes" — it first checks your own installed apps list (works correctly for Microsoft Store apps too), and only opens a file picker for you to browse and select manually if it can't find a clear match. Once added, say "open Photoshop" / "close Photoshop" just like any built-in app — though a Store app can only be opened this way, not closed (Windows doesn't give it a normal process name to close by). Only added on this device, for you — manage or remove what you've added in Settings → "My apps." |

## Accounts & limits

- Real accounts (email/password signup), your data isolated per user.
- A free daily usage cap on the shared Groq key; add your own Groq API key in
  Settings for unlimited use (no billing/subscription in v1).
- First-run consent screen discloses: your audio goes to Groq for
  transcription, and the assistant can take the real actions listed above
  from a fixed, safe list — nothing outside it.

## Known gaps, today

- Opening/closing apps now works on Linux too (best-effort — a smaller,
  less-tested app list than Windows' — see `docs/ARCHITECTURE.md`).
  Media control and "add a custom app" are still Windows-only for now.
- Screen description only covers your primary monitor, not every display.
- Reminders and preferences don't sync across multiple devices.
- No email or calendar access yet (`send_email_draft` is next, pending
  Gmail OAuth setup — see `ROADMAP.md`).

For what's coming next, see `ROADMAP.md`. For why any of this is built the
way it is, see `docs/ARCHITECTURE.md`.
