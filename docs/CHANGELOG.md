# Changelog

All notable changes to this project are logged here, most recent first.
This file is updated every time we add or change something — treat it as the
source of truth for "what actually exists right now" vs. the Roadmap's "what's next."

## 2026-12-26 — Activity: a plain answer is "Answered"

- A question that only needed words was listed as "Outcome unknown". It now reads "Answered" in all eight languages, without the "check what changed" hint. The server sends this as an extra field (`answered`), so apps installed earlier keep working and keep the old text. Needs the new server and a new app.
- Quick browser commands ("scroll down") are recorded as a PC task, so they are never listed as an answer. A request that never ran, or an approved note whose record was lost, is not listed as answered or completed either.

## 2026-12-26 — Large windows

- In a window at least 900 wide and 571 high, the sign-in, first-start and home screens show the picture as a full panel beside the content. Before, it was a strip that ended in mid-air above an empty half screen. Settings cards stand in two columns, and Help and Activity are wider. The small window is unchanged.
- `agent/eval/screens.js` photographs every screen at any window size, language and theme with stand-in data, and reports anything outside the window.

## 2026-12-26 — A price keeps its currency

- An answer that repeats a number from a page or a tool with another currency ("1499 rublos" for "1499 rupees") gets the page's own currency back (`server/src/agent/currency.ts`). Converted prices and a currency the user asked for are left alone. It acts only with one currency in the source and one in the answer, and never on a question.
- **Sign-in:** a server that answered while waking up is no longer reported as unreachable when the last short try runs out of time.

## 2026-12-25 — Steadier voice, faster answers, misheard words

- **Voice:** a sentence interrupted by a crash is spoken after the restart; a stuck sentence no longer blocks the next ones; a slow computer gets 40 s instead of 20 s per sentence; a failed voice download is tried again without restarting the app; crashes long apart no longer add up to a silent app.
- **Groq limits:** a limited shared key is left at once for another one and rests only as long as Groq says (it was one hour). The Groq library no longer waits silently for up to a minute. When every key is limited, the shortest wait is used or reported.
- When Groq fails after something was already done, Karvix tells what was done. Before, an approved order could be followed by only an error message.
- A PC task waits out a short Groq limit (up to 30 s at a time, 45 s in all) and says so, instead of being dropped halfway.
- "Open <site> <product>" is treated as a wish to find the product, not only to open the site.
- After 25 s in one turn, a second PC task is not started: Karvix answers, and says when something was not done.
- An address path made of the user's spoken words ("blue kettle prize") is not opened. Karvix opens the site and looks for it there.
- **Sign-in:** Karvix waits up to a minute for a sleeping server and says it is connecting, instead of failing with "Something went wrong". If the server cannot be reached, it says so.
- **Spoken "Stop":** its small download is tried again in the background, and its helper is restarted after a crash.

## 2026-12-24 — Karvix works in the user's own browser

- **Karvix extension** (`agent/src/extension`) for Chrome, Edge and Brave: "open", "search", "in this tab", "in a new tab" and "read this page" work in the browser the user already uses, with their sign-ins. Settings shows whether it is connected and how to add it. Without it, pages open in the default browser as before, and a task that must read a page asks before using the separate Karvix window.
- After a page is read, using another site asks first: opening it with data in the address, typing or clicking there, or a link or form that leads to it. This holds for 10 minutes across requests. A yes to a site lasts as long, until a new site is read. A site the user names opens without a question.
- Buttons such as Submit, Confirm and Remove ask first, and a tooltip cannot hide what a button says. A page in front that the user did not point at is read only after a yes. Karvix closes only tabs it opened, never replaces a tab with unsaved typing, and leaves a tab used with "in this tab" to the user.
- The user's own words choose between "new tab" and "this tab", in all 8 languages.
- With the extension connected, Karvix does not type into the browser window from outside: page steps go through the extension.
- **Voice:** only the downloaded voice speaks; the old computer voice is deleted. A reply waits for an installed voice that is still loading. While the voice downloads, the app says it is getting ready instead of showing an error. German and Thai stay text only.
- After only opening a page, Karvix no longer reports invented contents; if the user asked for something on it, it reads it.
- A failed spoken reply no longer cancels a task that is waiting for a yes.
- The PC agent beta is on unless the user turned it off.
- Approval questions name the key: `Press Enter in "Shipping address"?`. A leading "um" or "uh" no longer spoils a yes or no.
- Separate-window route: waits for pages that draw late, lists controls in embedded frames (each click asks), and asks before Enter in a posted form.
- Deploy the server before the desktop app: an older server does not know the new "site" and "own_window" questions.

## 2026-12-23 — Optional third shared Groq key

`GROQ_API_KEY_3` is read like `GROQ_API_KEY_2`: a third shared key in the failover pool (`server/src/groqPool.ts`, `server/src/env.ts`). A call that hits a daily rate limit moves on to the next key that is not known to be exhausted, in any order. A user's own (BYOK) key is still never in the pool. The test launcher `agent/eval/e2e-voice-local-groq.sh` passes `KARVIX_TEST_GROQ_API_KEY_3` through. Optional: nothing changes when it is unset.

## 2026-12-23 — Misheard file approvals and combined note-and-reminder appends

A spoken yes that Whisper returns as a short phrase such as "Yeah, so." (up to three words, letters only) now cancels a pending file preview and asks the user to repeat the file request. Before, only a single word did, and the chat model then asked the user to confirm an action that no longer existed. A combined request to append to a desktop note and set a reminder now plans in append-only mode like the standalone form, so the planner can no longer turn it into an overwrite prompt. A short reply that holds a no-word during a file preview is now spoken as a decline, and the rule is one function, `shortFileApprovalReply`, tested in all 8 languages. Covered by new cases in `server/src/ws/server.e2e.test.ts` and `server/src/i18n/confirmation.test.ts`. After a corrected append of a combined note-and-reminder request the reply now says the reminder was not set (new `appendReminderNotSet` message in all 8 languages, seven machine translated), unless a verified reminder was already set that turn. Hosted rerun of Daily seed 42 passed 5/5; seed 43 still pending. See `docs/testing/EVIDENCE.md`.

## 2026-12-22 — Protect desktop appends and refresh corrected previews

A standalone English request to append to a desktop `.txt` file can only use append mode with a preview-capable client. The planner gets one chance to correct an incompatible action. A supported destination-only correction cancels the original approval and requests a fresh preview of the same bytes at the new filename. The corrected write still needs a later yes, and withdrawing preview capability stops it.

On the recognized standalone and note-plus-reminder requests, the tool loop withholds model-generated approval prose if there is no action and retries the note portion once through the PC task tool. A verified standalone duplicate gets a fixed reply. Hosted correction and all five Daily seed 42 cases passed after these changes.

## 2026-12-22 — Stop PC tasks when their Chrome tab closes

The PC agent keeps browser actions and spoken approvals on the task's selected tab. Closing it ends the task with a message asking the user to check whether the last action took effect. A fresh request can open a tab again. Real headless Chrome and the WebSocket fixture cover interrupted navigation and approval. The packaged Linux fixture passed interrupted approval and recovery with scripted recognition and inference. Live-voice acceptance remains open.

## 2026-12-22 — Hosted V4 acceptance runner

The hosted runner accepts an exact dictated list with its localized conjunction, while still checking the destination with case intact and rejecting extra words. It restores the practice files required by filtered scenarios, checks the exact bytes written from the approved preview, and can run a combined request or a spoken destination correction against independently staged notes. The repeat check looks for unchanged files, no dispatched write, and a response that reports the existing change.

## 2026-12-20 — V4b/V4c merged, security-review fixes
- Preview before a note is created or appended (desktop announces `write_preview` in beta): the assistant says the file, the size and the start of the text, and writes only after a spoken yes. Fixed after review: the spoken excerpt is not kept in history or the database; credential words in 8 languages and hidden characters are handled; the flag is per request.
- After two or more note/reminder steps a fixed sentence says what was verified, what was already there, or what is uncertain (8 languages, machine-translated, needs native review).
- A repeated identical note or reminder is not done twice within an hour; asking again in a new request does it once. Not skipped after the file was deleted, moved or overwritten, or after a reminder has fired. Needs migration `20261220120000_add_task_step_ledger` applied BEFORE deploying the server.
- Security: `resume` only accepts a conversation the user owns (was open to any id).
- Test harness: the voice matrix now exits 1 when a check fails.

## 2026-12-20 — Approvals: Spanish "¡" and natural two-word yes in es/fr/it/pt/hi
- Found by speaking phrases through real Whisper: "¡Para!" and "¡Sí!" were not understood, and "Sí, adelante", "Sim, pode", "Oui, vas-y", "Sì, vai", "हाँ, कर दो" were not accepted as yes. Fixed in `server/src/i18n/confirmation.ts`; a bare decline now also tolerates per-language fillers ("cancela eso", "annule ça"). Loose matching is still refused ("yes, but…" never approves).
- New: `npm run asr:real` (server) and `agent/test/silenceDetectorLanguages.test.js`.

## 2026-12-20 — V4a: declining a pending PC approval ends the task
- A reply that is not an exact yes now cancels the pending task, tells the device it ended, and never reaches the PC planner. A bare no/stop/cancel gets a fixed spoken line in the user's language; corrections go to the main model once. (`server/src/ws/session.ts`, `server/src/i18n/confirmation.ts`, `messages.ts`)
- Fix: short spoken answers ("Yes", "Stop") often never ended the recording; the silence detector now samples every 25 ms and arms after 250 ms (`agent/src/renderer/audio/silenceDetector.ts`). A very quiet one-syllable "Stop." can still be missed.
- Tests: `agent/test/silenceDetector.test.js` (real Chrome, 72 variations); `docs/testing/COVERAGE_MATRIX.md` (what is and is not covered per user type).

## 2026-12-20 — V3: Activity shows what happened, and does not overstate it

The desktop has an Activity panel listing the last 20 turns as completed, partly completed, paused, stopped or outcome unknown, with translated action names and a "check what changed before repeating" hint (no replay button). Server: `GET /auth/me/activity` reads the existing task tables for the signed-in account only and returns no transcript, messages, paths, arguments or ids of other accounts. Two recorder fixes make "Completed" trustworthy: a turn that runs out of steps with no reply is now recorded as failed, and a turn is closed only after all its step rows are written (a lost row records it as failed). Plan: [Activity](plans/2026-12-20-activity.md). Evidence: [V3](testing/EVIDENCE.md#2026-12-20--v3-activity). Verified locally in the real Electron app (17/17). Not verified: Windows, the packaged installer, screen readers, people.

## 2026-12-20 — Claude Code agent roles

Added three Claude Code agents (`architect`, `security-reviewer`, `qa-engineer`). AGENTS.md was cut from about 16 KB to about 12 KB, the PC-agent capability and eval details moved to `docs/flows/pc-task-agent.md`, a Tier 1-3 process (proportional to the change) replaced the one-size ritual, `.agents/skills` became a symlink to `.agent/skills` (one copy for Claude and Codex), a shared-workflow section was added, and `.claude/settings.json` now pre-allows `npm run verify`. Tooling only; no product code changed. Checks run: `npm run verify` in server (479 tests) and agent (97 tests), both green.

## 2026-12-20 — Verify reminder saves

Karvix checks that the scheduler's local store contains exactly one pending record with the new reminder ID, requested message and due time. An uncertain save stops the turn without replaying the request. Both the voice reply and invocation audit require proof. Update the desktop first so it can supply proof to the server. [Test evidence](testing/EVIDENCE.md#2026-12-20--verified-reminder-saves)

## 2026-12-20 — Verify PC file writes before reporting success

The desktop now reads back the changed UTF-8 bytes and checks the final file length and identity. Overwrite approval applies once to the same task, file version and replacement text. The runner stops if evidence is missing, a check fails or a reply is lost. It asks the user to inspect the file before retrying. Update the desktop before the server because older clients may write successfully without returning proof. [Local checks and limitations](testing/EVIDENCE.md#2026-12-20--verified-pc-file-writes)

## 2026-12-20 — Spoken approvals expire after one minute

An abandoned confirmation could stay active until the next voice turn. The server now closes pending tool, PC and automation approvals after 60 seconds and explains late affirmative replies in all eight supported languages. Changing conversation cancels outstanding work, and a changed language invalidates approval at the next language refresh. A new request can proceed immediately. Ordinary questions keep their existing behavior. The cutoff includes transcription and persistence time. Local socket checks use simulated provider replies, so real speech latency still needs measurement.

## 2026-12-20 — Voice approvals, task consent and Stop

Karvix checks the complete spoken reply before executing a pending action. The desktop setting enables screen tasks and each task asks separately before screen use. The eight localized launch prompts describe cloud screenshots and the Stop button. Stop discards buffered audio, invalidates pending approvals, ends device waits and suppresses late model actions. It cannot undo a dispatched action.

[Recorded speech results](testing/CONFIRMATIONS.md) show a substantial cost in missed approvals. Release validation remains open.

## 2026-12-19 — Review and forget saved preferences

Settings → Saved memories lets users reveal, page through and hide their preferences. Forget opens a native confirmation for one record. Deletion removes the preference and its embedding while leaving chat history intact. The authenticated endpoints use the existing memory table. Deploy the server update before the desktop client.

## 2026-12-19 — Kokoro readiness and local voice preview

Settings → Voice shows preparation, readiness, setup failure or text-only language status. A short local preview works while idle and stops before microphone capture. Home shows a notice when voice playback is unavailable or preparing.

## 2026-12-19 — Daily usage in desktop Settings

The signed-in account can request its UTC-day voice turn count, audio seconds and Groq input and output tokens. The read-only endpoint uses the existing usage table, with no additional model calls. Deploy the server before the desktop update. Older servers show a retryable error in the card.

## 2026-12-19 — Local playback skips server speech synthesis

The desktop announces `local_tts` alongside `assistant_audio` on every hello. Updated servers send text without invoking the optional speech service for these clients. Older clients can still use server speech. Deploy the server update first to avoid unused speech generation during rollout. Transcription and model calls are unchanged.

## 2026-12-19 — Screen opt-in, desktop themes, icon and local voice

- Screen access starts off without an explicit saved grant. Consent and Settings explain the device-wide choice. Capture and screen-driven actions recheck authorization. Settings offers retry on failed reads and writes.
- Settings offers Light, Dark and System. The local renderer remembers the choice. Assistant messages have their own background. The window, tray and builder use the same K and spark as the app.
- Desktop replies play only through installed Kokoro. Missing or invalid audio ends listening with the reply visible. German and Thai are text-only with this model. Servers configured for optional voice can still produce unused audio.

## 2026-12-19 — Keyboard navigation in desktop panels

Settings now has a localized section menu. Jumping preserves drafts and focuses the chosen heading. Form labels target their controls. Settings, Help and Automation use native modal dialogs to keep keyboard focus off the underlying home screen. Escape closes Settings and Help. Automation retains its Stop action and stays open while running.

## 2026-12-19 — Shared Karvix desktop theme

The main window uses a shared teal mark, warm background and illustrated landscape. The home screen offers six localized phrases in two groups, then keeps the mic or Stop control below the conversation. Loading, consent, account access, Settings, Help and automation share the palette. Switching account modes clears the password and previous error. Close controls sit outside the scrolling panel content. Chrome tests cover keyboard activation, isolated example browsing and narrow layouts. Physical microphone and Windows appearance remain unverified.

## 2026-12-19 — Direct English desktop commands

Short app launches, volume up/down and simple relative reminders can reach the existing desktop tools without a reasoning request. The server still transcribes speech and checks device support. A review and WebSocket regression test caught device-provided text being repeated as the assistant's own response. Direct replies now use fixed wording with validated command fields. The Linux fixture checks that the reminder is scheduled and fires. Windows media keys and physical microphone input remain unverified.

## 2026-12-19 — Voice usage counters

The local Electron workflow passed while database usage stayed at zero because the session always submitted an empty delta. The server now collects Groq token counts and rounded transcription duration across each voice turn. The fixture checks Postgres against the provider log. Separate tests cover simultaneous sessions and partial turns. Personal and shared Groq usage remain combined.

## 2026-12-19 — Electron 45.8.0 and Node 24

Desktop CI and the two server container stages now use Node 24. Both container installs use the committed lockfile. Electron 45 typechecking exposed synchronous clipboard assumptions in the regular tool and PC skills. Both readers now await text. The writer awaits completion before reporting success. A synthetic rejection caught the old premature success. The isolated Linux workflow passed 26 checks on each runtime, and the rebuilt server reached readiness with fresh Postgres and Redis. Windows and packaged builds remain unverified.

## 2026-12-19 — Personal Groq model for PC tasks

Users can choose Groq separately for beta PC planning. A Chrome test caught a draft key staying in the form after a provider switch. The form now clears the model and key together, locks edits while saving and explains the separate quotas in eight languages. Planner requests reject redirects. Local tests passed with synthetic keys. Actual provider access and model performance remain unverified.

## 2026-12-19 — Stop a PC task when the device reply is lost

Scripted tests showed that a missed reply could lead to a second append, and a rejected optional check could appear successful. The runner now stops in both cases and respects cancellation. All 303 server tests passed. Live desktop disconnects and malformed replies returned as ordinary failures remain unverified.

## 2026-12-15 — Live browser outcomes and visible desktop test

A live retail page returned an HTTP error document and the dedicated browser reported that the site opened. Another live page briefly moved before its consent overlay restored the viewport. The browser now reports the HTTP error and checks the settled position before saying it scrolled. A visible Electron fixture also opened the public MDN accessibility page in a temporary Chrome profile and captured the request and response in Karvix.

## 2026-12-15 — Spoken Stop during English replies

Karvix can listen for “Stop” locally during an active English reply. A match ends the conversation and discards queued speech. The pinned English keyword model runs in a separate desktop process. Playback continues if that process is unavailable, and the microphone capture closes. The Linux Electron fixture matched injected speech during Kokoro playback, stopped the active chunk and released the test microphone. Physical microphone, room echo and installed builds still need live checks.

## 2026-12-14 — Voice cancellation and desktop workflow evidence

Stopping a voice turn now suppresses a late scripted Chrome reply. A blocked concurrent turn cannot reset the active turn's cancellation or replace its timer. Stopping a paused PC task clears its pending confirmation. The server suite passed 300 tests, including regressions for these cases. The isolated Linux frontend also verified that a voice turn scheduled a reminder and appended a line to an existing notes file. The negative fixture failed both outcome checks when the assistant claimed success without running the tools.

Linux accessibility typing now checks for a single active window and ties the edit to that frame and field. The local read-aloud test also caught a disabled mic button during playback. The button now uses the existing Stop action during playback and thinking. The local frontend passed 26 checks, including chunked playback and interruption, the reminder scheduler, an isolated GNOME dark-mode change, checkout with a spoken yes, and drafting from a signed-in synthetic CRM case.

## 2026-12-14 — Browser navigation reports what moved

The dedicated Chrome session used to report success when a short page did not scroll or a new tab had no Back history. The browser adapter now checks the viewport position and resulting history entry. The new Chrome regression failed on the old Back behavior and passes with the fix, including same-URL history and scrolling in both directions. Desktop verification passed all 28 tests.

The Linux Electron frontend test now uses a temporary home and a local backend. Browser opening passed with an independent Chrome window and fixture HTTP request. The same test failed when the assistant claimed success without opening anything. These runs used synthetic speech and model fixtures. Everyday Chrome keyboard navigation and the packaged app still need live verification.

## 2026-11-15 — Design phase: the whole app gets a premium, calmer visual layer

Scope: the product's only frontend is the Electron window (React + plain CSS tokens; no Tailwind/ShadCN/animation libraries),
so the redesign is a token + motion layer in `styles.css` ("DESIGN v2") plus a small spotlight/stagger hook in `PortalGrid`.
No new dependencies, no change to any behaviour, IPC or data.
- **Audit found real layout bugs, now fixed:** the card grid was taller than the window, so the flex column squeezed the voice
  orb up under the header and the "press … to talk" label bled behind the first card; at narrow widths the status pill and nav
  crowded each other; capability cards were tall, heavy and (after a first fix) clipped their own text because rows could shrink
  below their content.
- **One motion language:** a single ease and three durations. Screens rise in, panels slide/blur in, chat bubbles pop in,
  capability cards enter staggered and have a pointer-following spotlight with a lift, buttons lift/press, inputs get a focus
  glow, the connection dot pulses while connecting, "Loading…" is a shimmer skeleton, and a slow two-field background light
  drifts (transform-only). Everything is disabled under `prefers-reduced-motion`; keyboard focus rings added.
- **Verified** by rendering the real built renderer in headless Chrome against a mocked backend (no real mic/screen/data):
  consent, login, main, listening, conversation, settings, help and task-panel screens at 480x760 and 380x560, zero console
  or page errors; before/after reviewed for the main, conversation and narrow layouts. Not checked: real-device performance
  profiling, light mode (the app is dark-only), and the Windows rendering of the same CSS.

## 2026-11-15 — Independent safety review of the PC agent: 10 holes closed

A read-only reviewer audited everything added since the voice release; the serious findings were confirmed and fixed, each
with a test (server 142, agent 12, plus 13 live checks of the file/clipboard/shortcut skills in Electron):
- **Write-then-open code execution:** the agent could create `x.bat`/`.js`/`.lnk`… and open it. Programs and scripts (and
  anything marked executable on Linux) can no longer be created, renamed into, or opened; AppData, Start Menu and
  Startup/Autostart folders are off limits.
- **Click by element id bypassed the "Delete/Send/Pay" gate** (the server only saw "e47"): the device now resolves the label and
  re-checks, with the risky-word list extended to the 8 supported languages.
- **`file_write` with an unexpected `mode` silently overwrote files:** mode is whitelisted.
- **Data exfiltration path:** `clipboard_read` is gated; after the agent reads private data (clipboard or a file), going out to
  a website needs a spoken yes (once per task), localized.
- **`Enter` sent chat messages / submitted forms unconfirmed:** Enter needs a yes unless the focused field is a search/address box.
  A submit button inside a payment form is stopped even if the page labels it "Continue".
- **Input guards fail closed and cover every path:** typing/shortcuts/vision clicks refuse when the active window can't be
  determined, is a terminal, or is a system permission/password dialog (the agent could previously click "Allow" on its own
  consent dialog); the window to type into must be named. Shortcuts that close/quit/open system menus (Alt+F4, Ctrl+W/Q,
  Super…) need a yes.
- **Vision clicking** is now refused by the runner too while switched off (it was only hidden from the schema).
- **Server hardening:** `pc_task` is only dispatched if it was offered; client feature strings are allow-listed; the
  summary re-entering the main model's context is length-limited.
Residual, documented: page-controlled labels/DOM can still mislead web risk detection (structural payment-form signal added,
isolated-world collection not done); a planner could still be talked into an irreversible-but-ungated action not on these lists.

## 2026-11-15 — Vision fallback: screenshots fixed on Wayland; vision CLICKING disabled (measured unreliable)

**Screenshots now work on Wayland** (the original complaint): frames come from the ScreenCast portal through GStreamer, in
memory only (never written to disk), in the same single permission session as keyboard + mouse. The GNOME dialog has an
"Allow Remote Interaction" checkbox that is unticked by default — the app now detects a screen-only grant, tells the user
what to tick, and does not remember the incomplete choice. A `screen` action (look) describes the screen via the vision
model; the user is asked ONCE per task, in their language, before any screen use (and that yes never doubles as approval of
a Buy/Send click).

**Vision clicking (`screen click`) is OFF unless `VISION_CLICK_ENABLED=1`.** Measured on a synthetic screen with known
button positions: of three answers, one landed inside the 96x66 button, the others missed by 77 px and 348 px; on the real
run the "7" click landed between other keys. A wrong click in someone's real apps is harm, so only `look` is offered.
Accessibility (Linux/Windows) and the web DOM do the clicking. To revisit: a grid/zoom two-stage locate, or a model
actually trained for grounding (user-selectable provider), measured on the same synthetic harness first.

**Privacy lesson from testing:** the live vision tests captured the developer's REAL screen, which had a `.env` file open
with credentials visible, and sent those screenshots to Groq's vision model. Anything on screen goes to the model — the
once-per-task consent exists for this reason; the product copy says screenshots are sent to an AI model. The developer
was told to treat the visible credentials (Neon, Upstash, the Groq key) as exposed and rotate them.

## 2026-11-15 — Phases 2-4 build-out: settings, web, Wayland keyboard, Windows, bring-your-own model

**Deploy order matters (database):** `server/prisma/migrations/20261115120000_add_planner_model` adds three nullable
columns to `users`. It was validated on a throwaway Postgres (all 6 migrations apply from scratch, zero drift from
`schema.prisma`) but has NOT been applied to production. Apply it (`npm run prisma:migrate:deploy`) BEFORE deploying this
server, or every query on the users table (login included) will fail on the missing columns.

- **System settings** (`system` action): volume, brightness, dark mode, do-not-disturb, Wi-Fi, Bluetooth, lock screen.
  Linux tested on the dev laptop (every value changed and restored); Windows best-effort/untested. Anything that can cut
  the user off (Wi-Fi/Bluetooth off, lock) asks first, on the server and again on the device, localized in 8 languages.
- **Web route** (`web` action): playwright-core drives a dedicated Karvix Chrome profile through the page's DOM (stable
  [w..] ids; page text marked untrusted). The device refuses password/payment fields and non-http(s) URLs and requires a
  spoken yes for Place order/Pay/Send/Delete clicks even if the page itself demands them. Verified against a local mock
  shop with the real planner: shop to checkout without ordering; a full purchase where the agent fills name/address,
  hands the card number to the user and stops at "Place order" until a yes; a prompt-injection page ignored.
  WhatsApp is guided through WhatsApp Web in that profile — UNTESTED (needs a logged-in account).
- **Wayland keyboard** (Phase 4): typing and shortcuts through the xdg-desktop-portal RemoteDesktop portal. The user
  approves once in the system dialog; the restore token is saved and later sessions start silently (0.1 s measured).
  Keystrokes are refused unless exactly one window has the keyboard and it is the one the agent works in (found when test
  keystrokes aimed at the Calculator landed in the user's browser). The agent never clicks/types into system permission or
  password dialogs. Verified: portal typing 6*7 -> 42, accessibility clicks 9x8 -> 72, close_window, Ctrl+Q. Planner-driven
  UI tasks on gpt-oss-120b: 3/3 (calculator 7+5, 12x12, edit + close in the text editor).
- **Windows**: `uia_helper.ps1` (UI Automation) mirrors the Linux helper behind one `provider.ts`; Windows now has
  click/set_text/focus/close_window and fresh window listings. UNTESTED on real Windows: `agent/test/uia-smoke.ps1` +
  `.github/workflows/windows-ui.yml` launch Notepad on a GitHub Windows runner to check it automatically after a push.
- **Bring your own model** (decision 2026-11-14): Settings -> "Computer-control model" lets a user choose OpenAI, Anthropic,
  Google Gemini, OpenRouter, Together, Mistral or DeepSeek with their own key (fixed host allowlist — no user-supplied URL,
  so no SSRF; key stored AES-GCM like the Groq BYOK key and never returned). Used only for PC tasks, only if set; Groq
  stays the default and there is NO automatic fallback — a provider failure is spoken plainly ("OpenAI rejected your API
  key…"). Such users are exempt from the shared-key daily cap. Adapters verified with a fake network (OpenAI-style and
  Anthropic message conversion, error mapping, key never in errors); NOT tried against a real third-party API.

## 2026-11-15 — Phase 2 started: the agent can operate real app windows (Linux accessibility)

New: `agent/src/main/agent/ui.ts` + `a11y/atspi_helper.py` read a window's real controls (role, name, value, state)
through AT-SPI and press/type/close them — no pixels, and it works on Wayland, where synthetic mouse/keyboard
input is impossible. Elements get ids that stay stable while the same app is open; an action re-checks the
element's role+name first so a stale id refuses instead of clicking the wrong thing. New actions: `close_window`
(uses the window's own Close button, reports success only when the window count really drops, and surfaces a
"Save changes?" dialog instead of hiding it), focus/type via accessibility; every UI action returns a fresh
window listing after a short settle delay. Device-side guard: the agent never types or presses keys into a
terminal/shell window (a newline would run a command) — found when a planner tried `nano ~/file\n` in one.

Proven on this Wayland laptop with the real helper: GNOME Calculator 7 + 5 = 12 (real button presses, result read
back), stale-element refusal. Planner-driven runs (real Groq planner, real apps): 7+5 and 12x12 in the calculator
and "append a line to todo.txt, open it in the editor, close it" passed — with 4-5 steps on gpt-oss-120b, but see
below. Real bugs the real runs exposed and fixed: the helper wasn't copied into the build (a packaged app would
never have found it) and its dev fallback path was wrong; a planner that claimed it had closed a window it never
closed (summary must now describe only what succeeded; checks now look at real windows); element ids renumbered
after every click so the model clicked wrong keys (now stable); every step's full window listing stayed in the
context (slow, rate-limited, stale — now only the newest is kept); raw tool-call JSON reaching the spoken summary.

NOT done / not measured: Windows UI Automation (nothing written yet — cannot be tested on this machine),
keyboard shortcuts on Wayland (needs the xdg-desktop-portal RemoteDesktop work, Phase 4), browser/WhatsApp
(Phase 3). The main-model numbers above predate the last four fixes: re-measuring is blocked by the free Groq
key's ~200K tokens/day (it was exhausted again by testing); the smaller gpt-oss-20b used for the later runs
wanders (14-23 steps) and is not representative. Server 114 tests, agent 3 node:test tests passing.

## 2026-11-15 — Phase 1 complete: Karvix 2 PC agent kernel (files, folders, apps, clipboard — by voice)

Voice tasks on the user's computer now run through a new agent engine (`server/src/agent/`, device side
`agent/src/main/agent/`), offered as `pc_task` to clients announcing `pc_agent`; older installed apps keep the
old screenshot-clicking automation. One planner call (Groq) chooses one typed action per step; a runner
enforces step/time/failure budgets, verifies results, pauses to ask the user or to confirm a risky step across
voice turns, supports cancel, and keeps its context bounded. A deterministic safety gate (server) plus
client-side re-checks (home-folder sandbox, no hidden files, delete -> Trash only after a spoken yes, overwrite
asks first, never types into password/payment fields) never trust the model's own risk judgement.
Confirmation questions are localized in all 8 languages. Per-user daily PC-task cap (`PC_TASK_DAILY_CAP`,
default 5; users with their own Groq key are exempt) protects the shared free Groq key (~200K tokens/day).

Measured, not assumed:
- 16-task eval (`agent/eval`, real Groq planner + real desktop skills in a sandbox home): **15/16 on
  2026-11-15**, the one miss being a false "Done." on an empty model reply — now treated as failure after a nudge
  (test added). Earlier runs exposed and fixed: a 3,560-token-per-call prompt that tripped Groq's 8K tokens/min
  limit (now ~870), gpt-oss ending tasks in prose / calling a non-existent tool (rejected generation is now
  recovered as the answer), move/copy args, a missing mkdir action.
- True end-to-end voice test (`agent/eval/e2e-voice.js`): the app's own Kokoro voice speaks the command,
  recorded as webm/opus, sent over the real WebSocket to a local server -> Groq Whisper -> pc_task -> desktop
  agent code: **3/3** (create a file; delete asks for confirmation; a spoken "yes" deletes it).
- Server 111 tests passing; agent typechecks and builds.

Not covered yet: clicking/typing inside apps (Phases 2-4), the progress/Stop panel was not visually checked in
the running app, Windows is untested, and the server + a new desktop release must be deployed (server first)
before users get any of this.

## 2026-11-14 — Natural voice, zero configuration (local Kokoro); Google voice now optional

No account/key setup wanted, so the default voice is now **local**: Kokoro-82M v1.0 (Apache-2.0) run by
sherpa-onnx (Apache-2.0) in an Electron utility process. The model (350 MB) downloads automatically on
first launch into the app data folder (resumable, size + SHA-256 pinned, prefers IPv6 — on the developer's
network IPv4 was ~25x slower), then every reply is spoken sentence by sentence through the existing
speech queue. Natural voices for en, hi, es, fr, it, pt; German and Thai keep the system voice (Kokoro has
none). Until the download finishes, or on any failure, the system voice is used — per sentence.

Findings that shaped it (all measured on an i3-1115G4): kokoro-js is English-only and drags ~500 MB of
onnxruntime; sherpa-onnx-node 2.x silently drops words not in its lexicon ("opened", "Karvix"), so 1.13.8 is
pinned (espeak-ng pronounces any word); the int8 model ran 0.8x realtime vs 1.6x for full precision (2
threads best); espeak codes "en-gb"/"fr-fr" crash the engine (never used; worker auto-restarts up to 3x);
Electron forbids N-API external buffers, so synthesis uses `enableExternalBuffer:false`.

Verified: inside Electron from an empty data folder (download+verify+extract+load 54 s; English 3.7 s of
audio in 2.6 s; Hindi works; German falls back) and in a locally packaged Linux build (`[voice] natural
voice ready`; native modules unpacked). Not verified on Windows yet (CI builds it). The Google Chirp 3 HD
path remains but is inactive without `GOOGLE_TTS_API_KEY`.

## 2026-11-14 — Karvix 2 plan approved; Phase 0: natural voice (Google Chirp 3 HD)

`docs/PC_CONTROL_PLAN.md` (full PC control by voice) was approved with these decisions: Groq stays the
default model and never switches automatically (users may add their own keys for other providers);
voice = Google Chirp 3 HD; Windows and Linux built together; Phase 0 then Phase 1.

Phase 0 — the robotic voice (espeak on Linux, browser voice on Windows) is replaced by server-side
neural speech, streamed sentence by sentence:
- Server: `tts/` (sentence chunker incl. Hindi danda and unpunctuated Thai, Google Chirp 3 HD REST client,
  `SpeechService` with in-order streaming, prefetch, phrase cache, monthly character budget kept under the
  1M free tier, and per-chunk fallback). Every spoken reply now goes through one `Session.speak()`.
- Protocol (both packages): `client_hello {features}` (new clients opt in; old installed builds never send
  it and behave exactly as before), `assistant_text.audioFollows/replyId`, `assistant_audio` now
  `{replyId, seq, final, text, data?, mimeType?}`. Each chunk carries its text, so a missing/failed chunk is
  spoken with the local voice and the user always hears the whole reply.
- Client: `renderer/audio/speechQueue.ts` plays chunks in order via Web Audio (works under the strict CSP),
  local-voice fallback per chunk or for the whole reply if no audio arrives within 4s, and discards late
  chunks of a reply the user stopped.

Verified: server 80 tests passing (new TTS tests); agent typechecks; the speech queue was exercised in
headless Chrome with real decoded audio (ordering, fallback, timeout, stop). **Not yet verified with a real
Google API key** (none configured yet) or inside the Electron app. Needs `GOOGLE_TTS_API_KEY` on the server.

## 2026-11-14 — MIT license and automatic desktop installer builds

Added `LICENSE` (MIT, © 2026 Kartik Trivedi) and `"license": "MIT"` in both `package.json` files.
Added `.github/workflows/desktop.yml`: every push to `main` touching `agent/` builds the Windows
installer and Linux AppImage on GitHub-hosted runners and refreshes a rolling `nightly`
pre-release; a `v*` tag publishes a real release with the `latest*.yml` auto-update files.
Nightlies deliberately omit `latest*.yml` so installed apps never auto-update to a nightly. The
workflow YAML parses and `npm ci` works against the lockfile, but **the workflow has not run yet**
(it can only run on GitHub). Builds remain unsigned (SmartScreen warning). There is still no
Android app: the tools only exist on a desktop (see the web-client discussion in CLAUDE.md).

## 2026-11-14 — Whole-codebase audit: server hardening + desktop fixes

Two independent read-only reviews (server, desktop) found real problems; every one below was
confirmed against the code before being changed, and where practical proven with a test or a live
run. Server: `tsc` clean, 69 tests passing (was 55; new tests for message validation, history
trimming, the auth rate limiter and the automation runner's timeouts), plus a live run against the
local server with the real Neon/Upstash (signup/login/refresh/WS/limits; test users removed after).
Desktop: both tsconfigs typecheck and the renderer/main build; the microphone fix was proven in
headless Chrome (original code: mic stayed live and kept streaming after Stop; fixed: released).
**The desktop changes were NOT run in the Electron app, and nothing here was exercised on
Windows** — in particular the PowerShell and scroll changes are verified only by inspecting the
generated script, not by executing it.

Server
- A computer-use task could hang a turn forever (no timeout on the wait for the device's
  screenshot / action result, and a disconnect never released it), holding the per-user turn lock
  until a server restart. Both waits now time out (45s/30s), `AutomationRunner.abort()` exists, and
  disconnect aborts the task, cancels the loop and clears stale confirmation state.
- A malformed `tool_result` (missing/null `result`) threw after the pending call was removed,
  leaving the turn waiting forever. Every client frame is now validated (`ws/clientMessage.ts`);
  invalid frames are dropped, and tool calls resolve before any DB write.
- Unbounded memory: no WebSocket `maxPayload` (ws default is 100 MiB) and unlimited buffered
  audio. Now 16 MiB frame cap and 10 MiB per-utterance cap.
- No rate limiting on `/auth` (RISK_REGISTER #6): Redis fixed-window limiter on login (per IP and
  per account), signup and refresh; fails open if Redis is down. `trust proxy` set for Render.
  Also: password max 128, capabilities capped, login always runs a bcrypt compare (no timing
  signal for unknown emails).
- Refresh-token rotation is now an atomic conditional claim; two concurrent refreshes can no
  longer fork the chain. WS tickets are redeemed with `GETDEL` (atomic single-use). The daily-cap
  counter no longer risks a key with no TTL (set NX + incr). Numeric env vars fail fast on garbage
  (a NaN `DAILY_TURN_CAP` silently disabled the cap).
- `/vision` authenticates before buffering its 25 MB body. A failed tool-call DB write no longer
  leaves unanswered `tool_calls` in history (which broke every later turn on that connection).
  History is trimmed to the last 20 turns at turn boundaries.
- WS heartbeat (30s ping, terminate dead sockets), graceful SIGTERM/SIGINT shutdown, a Redis
  error handler, and `GET /ready` (checks Postgres + Redis; `/health` stays static for Render).

Desktop
- Windows `type`/`key` actions interpolated model text into PowerShell with only ASCII-quote
  escaping; curly quotes broke the script and could have allowed command injection. Text now
  travels as base64. Windows scroll-down always threw (negative value into a `uint` parameter) —
  now `int`.
- The microphone could stay recording after Stop if pressed during the permission prompt; a failed
  `MediaRecorder` start leaked the stream and wedged the session (and blocked auto-update). Fixed.
- A transient network error at launch deleted the stored refresh token (user logged out for good);
  now only a server rejection clears it, and launch retries in the background (up to ~2 min).
  Refresh is single-flight (required now that the server detects token reuse), retries after
  transient failures, and the WS ticket fetch refreshes once on 401.
- WebSocket manager: old sockets and reconnect timers could leak, producing duplicate live
  sockets after a quick logout/login. Ticket-fetch failures now retry with backoff.
- Cancelling a computer-use task now stops it locally at once (an in-flight click/keystroke was
  still executed), and a lost connection clears the automation UI state.
- Replies arriving after Stop are no longer spoken; a late TTS callback can't start a second
  recorder; logout ends the session and clears the previous account's transcript.
- Linux TTS: reply text starting with "-" was parsed as a spd-say option and not spoken; refresh
  token is no longer written in plaintext when OS encryption is unavailable (not persisted) and the
  file is owner-only. Window creation/navigation is denied (defense in depth).

Found but NOT fixed (needs a decision or a bigger change)
- Electron 32 is end-of-life; upgrade needs a re-test of `safeStorage`/`desktopCapturer`/electron-store.
- `upsertDevice` lets a second account logging in with an existing `deviceId` reuse that device row
  (shared-machine behavior is murky: wrong language/capabilities). Needs a schema/design decision.
- `Device.revokedAt` is read but never set; logout doesn't stop an already-issued access token.
- Groq SDK retries/timeouts stack with the app's own loops (no per-turn deadline); memory-fact
  size/count caps; emails aren't lowercased (changing it needs a data migration); the auto-updater
  can restart mid-speech/automation; `Dockerfile` runs as root and uses `npm install`.
- The server-side fixes need to be deployed to Render; the desktop fixes need a new release.

## 2026-08-15 — Documented (not fixed — confirmed not fixable in-app) the Linux AppImage sandbox crash

Tried three in-app fixes for the AppImage crashing on launch with "SUID
sandbox helper binary... not configured correctly" — `app.commandLine
.appendSwitch("no-sandbox")`, adding `"no-zygote-sandbox"` alongside it, and
setting `process.env.ELECTRON_DISABLE_SANDBOX` before `electron` is ever
required (confirmed via the compiled output that this ran first). All three
tested directly against a rebuilt AppImage; none worked. Root cause: an
AppImage extracts its bundled `chrome-sandbox` helper to a per-run temp
directory at the *invoking user's* permissions every time — it can never be
root-owned with the setuid bit, which Chromium's sandbox requires — and the
check happens in Chromium's native startup, before any of the app's own
JavaScript runs at all, so no code running "inside" the app can beat it.
This is a general Electron+AppImage+Linux limitation, not fixable short of
switching to a `.deb`/`.rpm` target with a root-privileged install step.
`docs/SETUP.md` now documents the one thing that does work: launching from a
terminal with `--no-sandbox` (verified directly). A plain double-click does
not work yet.

## 2026-08-15 — Fixed the packaged client always connecting to localhost

`docs/SETUP.md` used to say "point the packaged client's `.env` at your
production URL before building the installer" — verified by tracing the
actual compiled output that this **does not work**: `electron-builder.yml`'s
`files:` never bundles `.env` into a packaged app, and plain `tsc` (this
project's main-process build step) doesn't inline env vars, so a packaged
build always fell through to the hardcoded `http://localhost:8080` /
`ws://localhost:8080` defaults regardless of `.env`'s contents — every real
user's installer would have silently tried to talk to their own machine.
Never caught before because packaging + connecting had never actually been
tested end-to-end together until now.

Fixed by making `agent/src/main/auth/authManager.ts`'s `SERVER_HTTP_URL` and
`agent/src/main/ws/connection.ts`'s `SERVER_WS_URL` fall back to the real
production URLs (`https://karvix-server.onrender.com` /
`wss://karvix-server.onrender.com`) directly in source — this is what
"baked in at build time" actually has to mean given how this build is
structured. Local dev is unaffected (dev's own `.env` still sets these
explicitly, which still wins). Verified the compiled `dist/main` output
contains the production URL, then built and ran the real AppImage.

## 2026-08-15 — Fixed the Docker build/runtime: two real bugs, never caught before

`server/Dockerfile` had never been successfully built until the first real
Render deploy attempt just now. Both bugs below were latent since whenever
this Dockerfile was first written — actually building and *running* the
image (not just reading it) is what surfaced them:

- **Build failure:** `npm install` runs Prisma's own `postinstall: prisma
  generate` hook automatically, but `prisma/schema.prisma` hadn't been
  copied into the image yet at that point in either build stage (that
  happened later, at `COPY . .` / a later `COPY prisma ./prisma`) — so
  postinstall failed and killed the whole build immediately, in both
  stages, every time. Fixed by copying just `prisma/schema.prisma` before
  `npm install` in both stages.
- **Runtime failure, would have been silent otherwise:** even after the
  build succeeded, actually running the container and hitting a real
  DB-touching route (not just `/health`, which doesn't touch Postgres)
  crashed with `Error loading shared library libssl.so.1.1: No such file or
  directory`. Root cause: `node:20-alpine` ships `libssl.so.3` (OpenSSL 3.x)
  as a base dependency but no `openssl` CLI binary — Prisma's engine-
  selection script uses that binary to detect which OpenSSL build to
  bundle, and silently guessed wrong ("1.1.x") when it found none present.
  Fixed with `RUN apk add --no-cache openssl` in both stages, so detection
  is accurate instead of a wrong guess. Verified with a real local `docker
  build` + `docker run` + an actual DB-touching `/auth/login` request
  against real Neon credentials, not just a clean build log.

## 2026-08-15 — Switched hosting target: Fly.io → Render

- **Why:** Fly.io deprecated its free "Hobby" allowance in 2024; its current
  signup/billing policy could not be confirmed as genuinely card-free from
  outside an account (checked its own docs and pricing pages directly, got
  inconclusive/conflicting answers) — a real problem given "free only, nothing
  paid" was an explicit, non-negotiable requirement for this launch. Should
  have verified this before building the Fly deploy plan in the first place,
  not after.
- Confirmed Render's free tier directly against its own docs (not secondary
  listicles): supports WebSocket connections on the free plan (an active
  connection counts as activity, preventing spin-down), 750 free instance
  hours/month, and — confirmed against the user's own existing free Render
  account — no credit card required.
- `server/fly.toml` removed. New `render.yaml` Blueprint at the repo root
  (Render's convention — not inside `server/`), using `rootDir: ./server` to
  scope the build to this monorepo's backend, reusing `server/Dockerfile`
  unchanged. Same scale-to-zero/cold-start trade-off as the original Fly
  plan, just via Render's 15-minute idle timeout instead of Fly's
  `auto_stop_machines`.
- `docs/SETUP.md`'s deploy section rewritten for Render's dashboard-driven
  Blueprint flow (connect repo → Render detects `render.yaml` → prompts once
  for the `sync: false` secrets) in place of the `fly launch`/`fly secrets
  set`/`fly deploy` CLI flow.

## 2026-08-15 — Go-live prep: small invited beta, free-tier only

- **Scope, decided explicitly:** a small personally-invited beta (not open
  public signup) on free-tier infra only — no code-signing cert, no login
  brute-force protection, no formal ToS review this round; all three
  explicitly deferred, see `docs/ARCHITECTURE.md` "Security / privacy."
- `server/fly.toml`: real app name (was a placeholder), and switched to
  scale-to-zero (`auto_stop_machines = "stop"`, `min_machines_running = 0`)
  to stay inside Fly's free allowance for low, intermittent beta traffic —
  trades a ~1-2s cold start after idle periods for zero always-on cost.
- Added `server/.dockerignore` (never existed — `.env`/`node_modules`/`.git`
  had nothing stopping them from entering the Docker build context).
- New `GET /privacy` (`server/src/privacyPolicy.ts`) — a real, honest,
  plain-language privacy policy, linked from the consent screen and
  Settings. Closes the long-dangling `ConsentScreen.tsx` reference to an
  ARCHITECTURE.md section that never existed until now.
- `@sentry/node` wired in (`server/src/index.ts`), optional via `SENTRY_DSN`
  — feeds today's earlier crash-safety guards (`unhandledRejection`/
  `uncaughtException`/global Express error middleware) so errors are
  actually surfaced, not just logged into the void. Free tier (5k events/mo).
- `agent/electron-builder.yml`: added a Linux `AppImage` target (no install
  step — simplest for handing a file to a few invited testers). Building and
  running it for the first time surfaced two real, pre-existing bugs that
  had never been caught because packaging had never actually been run
  before: (1) `nsis.allowToChangeInstallDirectory` isn't a valid
  electron-builder 25.x property (schema validation rejected the *entire*
  config, blocking packaging on both platforms, not just Linux) — correct
  name is `allowToChangeInstallationDirectory`; (2) the bare-string
  `extraResources: [build/icon.png]` copies to `resources/build/icon.png`
  (preserving the source path), not `resources/icon.png` as
  `trayMenu.ts` assumes — needed the explicit `{from, to}` form to flatten
  it. Verified end-to-end: built the AppImage on this machine, ran it
  (`--appimage-extract-and-run`, this sandbox has no FUSE), confirmed the
  tray icon now loads with no error.
- Documented `JWT_SECRET` generation in `docs/SETUP.md` (`openssl rand
  -base64 48`) — previously only `BYOK_ENCRYPTION_KEY` had a real generation
  command; `JWT_SECRET` just said "some long random string."

## 2026-08-15 — Forced LLM migration: Llama 3.3 → `openai/gpt-oss-120b`

- **Not a choice — a deadline:** Groq decommissioned `llama-3.3-70b-versatile`
  effective 2026-08-16 (console.groq.com/docs/deprecations). Of Groq's two
  suggested replacements, picked `openai/gpt-oss-120b` (production model,
  confirmed tool/function-calling support) over `qwen/qwen3.6-27b` (explicitly
  marked "preview — evaluation purposes only" by Groq, tool-calling support
  undocumented — too risky for this app's entire tool-dispatch loop to run on).
- **Multi-language impact, flagged not silently absorbed:** the just-shipped
  8-language feature (`en`/`hi`/`es`/`fr`/`de`/`it`/`pt`/`th`) was scoped to
  Llama 3.3's officially-validated language list. OpenAI's own gpt-oss-120b
  multilingual eval (MMMLU, 14 languages) covers Hindi, Spanish, French,
  German, Italian, and Portuguese — but not Thai. Decision: kept Thai in the
  supported list rather than removing it pre-emptively — not being in
  OpenAI's flagship eval doesn't mean broken, and the plan is to verify it
  with real Thai voice commands once possible, same empirical approach used
  elsewhere in this project, revisiting only if it actually misbehaves.
- Updated the retry-logic comments in `groqErrors.ts`/`llm.ts`/`ws/session.ts`
  and `docs/ARCHITECTURE.md`'s "Known reliability limitation" section to stop
  citing Llama 3.3-specific failure rates as current fact — the `tool_use_failed`
  retry is kept (the failure shape is API-level, not model-specific) but its
  actual rate on gpt-oss-120b is unverified until tested against real usage.

## 2026-08-11 — Linux compatibility, increment 1: `open_app`/`close_app`

- **Audited what actually needed Windows-specific code first:**
  `web_search`, `open_url`, `set_reminder`, `read_clipboard`, and
  `take_screenshot_and_describe` were already standard cross-platform
  Electron APIs — nothing to change. Only `open_app`/`close_app`,
  `control_media`, and `add_custom_app` were genuinely Windows-specific.
  This increment covers `open_app`/`close_app` only; the other two are
  deferred to their own increments (see `ROADMAP.md`).
- New platform-dispatch split: `appRegistry.win.ts`/`appRegistry.linux.ts`
  (data) and `appExec.win.ts`/`appExec.linux.ts` (execution), each behind a
  thin dispatcher chosen by `process.platform`. `openApp.ts`/`closeApp.ts`
  themselves needed zero platform-specific code — they just call the
  dispatchers.
- **Real correctness point, not just swapping the command:** opening an app
  on Linux uses `spawn(cmd, args, { detached: true }).unref()`, not
  `execFile()` — `execFile`'s promise only resolves when the child exits,
  which would hang the tool call for as long as a launched GUI app stays
  open. Verified directly in this dev sandbox (it's Linux): a 5-second
  child via `execFile`-style waiting would block ~5000ms; the
  `spawn`+`unref()` approach resolves in ~250ms regardless, and a
  nonexistent binary's `ENOENT` still gets caught (fires in ~2ms, well
  inside the 250ms grace window) rather than reporting false success.
- `appRegistry.linux.ts` is a smaller, explicitly best-effort/unverified
  starter list — apps with no honest Linux equivalent (Word/Excel/PowerPoint,
  WhatsApp, classic Teams, mspaint) are left out rather than mapped to a
  wrong analogue.
- `control_media`/`add_custom_app` excluded from `DEVICE_CAPABILITIES` on
  non-Windows devices (server never offers those tool schemas to a Linux
  client's LLM context at all), plus a one-line defensive platform check
  inside each tool itself.
- Also fixed: `authManager.ts` hardcoded `platform: "windows"` regardless of
  actual OS — wrong on every non-Windows device already, independent of
  this increment landing.
- **Verified in this sandbox** (confirmed real binaries: `pkill`,
  `xdg-open`, `x-terminal-emulator`, `gnome-calculator` all exist here, and
  `pkill -x`/`-i` are real flags with the documented semantics) — but still
  needs a pass on an actual Linux desktop to confirm a GUI app's window
  really appears, same caveat class as every Windows claim needing the
  user's real machine.

## 2026-08-11 — Fix add_custom_app on Microsoft Store apps; force English STT

- **Real bug, reported from live use:** adding a Microsoft Store app (e.g.
  ChatGPT) via `add_custom_app` silently added the wrong thing — saying
  "open chatgpt" afterward opened the Microsoft Store instead of the app.
  Root cause: Store/UWP apps live in a protected folder a file picker can't
  properly browse into or select from, so browsing for one landed on
  something that redirects to the Store rather than the real app.
- Fixed by resolving through `Get-StartApps` first — Windows' own list of
  every installed Start Menu entry, traditional and Store apps alike — via
  a **fixed, parameter-less** PowerShell command; the spoken name is only
  ever compared against the returned list in plain JS, never interpolated
  into the command. Only falls back to the file picker if there's no
  unambiguous match. A Store app's `AppID` (`"<PackageFamilyName>!<AppId>"`)
  flows through the *exact same* `cmd.exe /c start` mechanism `openApp.ts`
  already uses for a real exe path — zero execution-side branching needed.
  Store apps get no `processName` (same "open-only" convention as File
  Explorer) since a UWP AppID isn't a real process name to give `taskkill`.
- **Second real bug, reported in the same message:** voice-to-text was
  occasionally transcribing English speech into an entirely different
  language. Root cause: `server/src/stt.ts` never told Whisper what
  language to expect, so it auto-detected per utterance — a known Whisper
  failure mode on accented English. Fixed with a one-line `language: "en"`
  on the transcription call, since Karvix is English-only everywhere else
  already (system prompt, docs, UI).
- Renamed `CustomApp.exePath` → `openCommand` (now holds either a real path
  or a `shell:AppsFolder\...` string) and made `processName` optional,
  matching `appRegistry.ts`'s existing `AppEntry` shape exactly.
- **Not yet verified:** the real `Get-StartApps` resolution and the STT fix
  — this dev environment is Linux, needs a pass on the user's Windows
  machine. If you already added "chatgpt" incorrectly before this fix,
  remove it in Settings → "My apps" and add it again.

## 2026-08-11 — Fix login/signup: the *previous* responsive fix was incomplete

- **Real bug, reported after the last fix shipped:** the earlier
  "maximized window" fix only scaled the auth card's own container and two
  headline text elements (wordmark, subtitle) with `clamp()` — it missed
  the actual controls inside it. So the card grew when the window was
  maximized, but the tab buttons, inputs, and the submit button kept their
  flat, fixed font-size and padding, which looked *more* wrong than
  before: a big card with small, cramped-looking controls floating inside it.
- Fixed properly this time: `.tabs`/`.tabs button`, `.field label`/
  `.field input`, `.cta`, and `.switch-line` all now scale with `clamp()`
  too, so every control in the form grows together with the card instead
  of just the container.
- Applied the same fix to the Consent screen's button, which had the
  identical problem (a `clamp()`-scaled card with a plain, fixed-size
  global button inside it) — fixing it now rather than waiting to be told
  about it separately.

## 2026-08-11 — Redesign the "What can I ask?" screen

- **Real design gap, called out directly:** the Help screen had been left as
  a flat text list while every other screen got the glassmorphic redesign
  pass — under-designed relative to the rest of the app.
- Rebuilt using the *same* visual language already established, not a new
  one: a large `BotAvatar` (new `size="lg"` variant) as a real hero moment,
  capabilities grouped into 5 categories (Apps, Media & reminders, Web,
  Privacy-sensitive, Memory) each with a small icon in a gradient-tinted
  badge, and each capability as its own glass card instead of a bare line
  of text.
- Confirmation status is now a visible signal instead of buried in a
  sentence — anything gated by the spoken-confirmation flow
  (`close_app`/`add_custom_app`/`read_clipboard`/`take_screenshot_and_describe`)
  gets a small "Confirms first" pill next to it.
- The "Memory" category icon deliberately reuses the exact node-and-line
  constellation from the voice orb's core (`VoiceOrb.tsx`) — same motif,
  same meaning, wherever it appears, rather than inventing a new icon
  language just for this screen.
- Also gave this panel the same `clamp()`-based responsive sizing as the
  auth card fix, so it doesn't inherit the "stays small when the window is
  maximized" bug.

## 2026-08-11 — `add_custom_app`: user-level ability additions, kept safe by construction

- **New tool: `add_custom_app`.** A user can now extend their own app list
  by voice ("add Photoshop as an app I can open") — discussed at length
  first, since letting the AI add abilities on its own (or even
  user-approved-but-AI-authored ones) is genuinely unsafe: no automated
  checker can reliably verify novel AI-authored behavior before it touches
  a real computer, no matter how strict the check. What's actually safe,
  and what this ships: a user can add more *names* to the two action types
  that already exist and are already reviewed (`open_app`/`close_app`) —
  never a new kind of action.
- Safety is structural, not a soft rule: `execute()` opens a native file
  picker (`.exe` filter) — the user must browse to and select a real,
  already-existing file; there's no text field anywhere in the flow to
  type a command into. `close_app`'s `processName` is derived mechanically
  from the picked file's own name. A fixed denylist blocks picking known
  system binaries (`cmd.exe`, `powershell.exe`, `regedit.exe`,
  `certutil.exe`, etc.) as defense in depth on top of that.
- Gated by the same spoken-confirmation flow as `close_app`/`read_clipboard`/
  `take_screenshot_and_describe`. Stored per-device only
  (`customAppStore.ts`, same `electron-store` pattern as `reminderStore.ts`)
  — one user's added app is invisible to everyone else.
- `appRegistry.ts`'s `lookupApp`/`knownAppNames` merge custom entries with
  the built-in list transparently — `open_app`/`close_app` needed zero code
  changes to actually use a custom app once added.
- **Real timing issue caught before shipping, not after:** a human browsing
  a file dialog routinely takes longer than the existing 10s (client) /12s
  (server) default tool timeout. Added a small `TOOL_TIMEOUT_OVERRIDES` map
  on both sides giving this specific tool ~90s — every other tool keeps its
  strict default.
- Small Settings addition: a "My apps" list to see and remove what's been
  added, via two new IPC handlers (not voice-driven — lower-stakes than
  adding one).
- **Not yet verified:** the real file dialog, denylist rejection, and a full
  voice round-trip — this dev environment is Linux, needs a pass on the
  user's Windows machine.

## 2026-08-11 — Fix login/signup not scaling when the window is maximized

- **Real bug, reported from live use:** the redesigned auth card looked
  fine at the default window size but stayed pinned to a small fixed size
  when the window was maximized on a larger screen. Two separate hardcoded
  values were responsible: `.auth-card`'s `max-width` was a flat `340px`
  (never grew regardless of available space), and `VoiceOrb`'s size on the
  login screen was a fixed `84px` passed in via inline JS from a `size`
  prop, not tied to viewport size at all.
- Fixed by switching both to `clamp()`-based sizing that scales with the
  window: `.auth-card`/`.consent-screen`'s card, and `VoiceOrb`'s two size
  variants (`orb-wrap-main`/`orb-wrap-small`, replacing the old numeric
  `size` prop entirely). Card typography (wordmark, subtitle) scales with it
  too, so it reads as one proportional composition instead of a fixed-size
  card floating in empty space on a large screen.

## 2026-08-11 — Visual redesign: glassmorphic, signal-gradient, AI-styled orb

- **Whole-app visual redesign**, following an approved direction mockup —
  glassmorphic cards, a violet/magenta/coral "signal" gradient spent
  deliberately in one place (the orb, primary buttons, active states), an
  ambient drifting aurora backdrop with slow particles, and a small drawn
  bot avatar for the assistant in chat instead of a generic letter.
  `agent/src/renderer/styles.css`'s color tokens were replaced wholesale
  (one source of truth, not new tokens alongside old hardcoded hex values).
- **`VoiceOrb.tsx` rewritten from `<canvas>` to pure CSS/SVG** — glow,
  dashed ring, a radar-style sweep, three independently-orbiting
  satellites, and a gradient core with a pulsing neural-line constellation.
  The whole motif is rotation/opacity/scale `@keyframes`, so the old
  per-frame `requestAnimationFrame` particle-ring loop is gone entirely.
  Kept the *functional* part of the old design — state encoded in color
  (idle/listening/thinking/speaking each get a distinct 3-stop gradient) —
  but simplified motion to two tiers (idle calm / any-active energetic)
  instead of 4 distinct speed profiles.
- `LoginScreen.tsx` restructured to a floating glass auth card with a small
  orb, a real tab toggle (Log in / Sign up) instead of a mode-switch link,
  and glass-styled inputs. Settings/Help/Consent inherit the new tokens and
  glass treatment for consistency, but not the orb/bot/particle motifs —
  those are specific to the two screens the approved mockup actually showed.
- **Also landed, found during the same pass:**
  - Removed the tool-activity chips from the chat view entirely (e.g.
    "✗ take_screenshot_and_describe — ...") — real user feedback that they
    were just noise. Cleaned up the now-dead code behind them (`TOOL_LABELS`,
    the `"tool"` turn role, the chip rendering in `ConversationView.tsx`).
  - Login/signup speed: `bcryptjs` (pure-JS, not native bindings) was
    hashing at cost factor 12 on every signup/login — dropped to 10, still
    solidly within current security guidance, meaningfully faster.
  - A real, pre-existing layout bug caught while touching this area:
    `.link-button`/`.retry-button` had no explicit `display`, so the global
    `button { display: block }` reset made text like "Sign up" wrap onto
    its own line instead of sitting inline after "Need an account?" — fixed
    with `display: inline`.
- **Not yet verified:** this dev environment has no display, so the actual
  rendered result (motion, glass/blur rendering, layout at the real 480×760
  window size) needs a pass on the user's Windows machine, same as every
  prior increment.

## 2026-08-11 — Fix spoken confirmation never actually resolving

- **Real bug, confirmed via a live screenshot:** saying "yes" to a
  confirmation question (e.g. "Close chrome? Say yes to confirm.") never
  actually closed the app — it just re-asked the same question forever, even
  after repeating "yes" multiple times. Two compounding causes:
  1. `classifyConfirmation` never stripped trailing punctuation. Whisper
     transcribes "Yes." (with a period), which matched neither `=== "yes"`
     nor `startsWith("yes ")` — every plain "yes" was silently misclassified
     as unclear, which defaults to declined.
  2. Deeper issue: even on decline, the code re-answered the *original*
     `tool_call_id` from the question-asking turn — but that call was
     already fully closed out with a placeholder in that same turn.
     Re-answering an already-answered tool call, with a new user message now
     sandwiched in between, is an invalid message sequence for Groq's chat
     format (a `tool` message must immediately follow the assistant message
     with the matching `tool_calls`) — almost certainly why the model kept
     re-issuing the same call instead of reacting to "yes" sensibly.
- Fixed: `classifyConfirmation` strips trailing punctuation before matching.
  On a real "yes," `server/src/ws/session.ts` now mints a brand-new,
  self-contained `tool_calls`/`tool` exchange (fresh call ID, no reference to
  the old one) instead of trying to reuse the closed-out original.

## 2026-08-11 — Karvix didn't know its own name; add an in-app "what can I ask" screen

- **Real bug, found via live testing:** greeting the assistant by name
  ("Hi Karvix") got a confused/generic reply. Root cause: the product's
  rename to Karvix only ever touched branding surfaces (window title, tray,
  `package.json`) — the LLM's system prompt (`server/src/ws/session.ts`)
  still just said "You are a helpful voice assistant," never mentioning the
  name at all. Fixed: the prompt now says "You are Karvix" and explicitly
  tells the model to respond naturally when greeted by name, not as if asked
  about a third party.
- **New: an in-app "What can I ask?" screen**
  (`agent/src/renderer/components/HelpPanel.tsx`), opened from the header
  next to Settings. `docs/CAPABILITIES.md` lives in the repo, which an actual
  installed-app user never sees — this is the same content, written for an
  end user, inside the app itself. `ROADMAP.md`'s per-tool checklist now
  calls for updating both, not just the repo doc.
- Also fixed while touching `App.tsx`: `TOOL_LABELS` (used for the
  tool-activity chips) only had 3 of the 8 tools that exist today — every
  tool added since Phase 3 increment 1 forgot to add its label, so newer
  tools' chips showed a raw snake_case name instead of a real label.

## 2026-08-11 — Replace click-to-confirm popup with spoken yes/no

- **Changed based on real usage feedback:** `close_app`, `read_clipboard`,
  and `take_screenshot_and_describe` no longer gate on a client-side
  `dialog.showMessageBox` Allow/Deny popup — requiring a mouse click defeated
  the point of a voice-first assistant. Now the assistant asks out loud
  ("Close Chrome? Say yes to confirm.") and the *next* voice turn resolves
  it — a clear "yes" runs it for real, anything else (including silence or
  an unrelated reply) cancels it.
- This moved the whole mechanism server-side, into `Session`
  (`server/src/ws/session.ts`): a new `pendingConfirmation` field, a
  deterministic `classifyConfirmation` keyword match (unclear defaults to
  "no," same fail-safe the old dialog's `cancelId` already had), and
  `CONFIRMATION_PROMPTS` (`server/src/tools/schemas.ts`) as the server-side
  replacement for what each tool's `describe()` used to do. The `sensitivity`
  and `describe` fields are gone entirely from `ToolDefinition`
  (`agent/src/main/tools/types.ts`) and every tool file — the client no
  longer has any concept of "this one needs confirmation."
- The real constraint this had to respect: every `tool_calls` entry in an
  assistant message must be answered by a matching `tool`-role message
  before the next Groq call, so "pausing" still answers the call immediately
  with a placeholder, and the spoken question is injected as a separate,
  hand-written assistant message — deliberately not something asked of the
  model via another completion call, since real testing this session
  already showed Groq's tool-calling isn't reliable enough to trust with an
  "ask, don't call the tool again" instruction.
- Safety invariant preserved despite the speed-up: a sensitive tool call
  cannot execute without going through this state machine, no matter how a
  batch of tool calls is shaped — see `docs/ARCHITECTURE.md` "Confirmation
  for sensitive tools."
- **Not yet verified:** a real two-turn voice exchange on Windows (ask →
  confirm → runs; ask → decline → doesn't run).

## 2026-08-11 — Fix take_screenshot_and_describe's decommissioned vision model

- **Real bug, confirmed via live testing:** the vision model chosen at
  increment-4 ship time, `llama-3.2-11b-vision-preview`, had already been
  decommissioned by Groq (`model_decommissioned` — `console.groq.com/docs/deprecations`).
  Every screenshot request failed with a 502 from `/vision/describe`.
  Switched `server/src/vision.ts`'s `VISION_MODEL` constant to
  `qwen/qwen3.6-27b`, Groq's current production vision model per their
  vision docs. This is the second time Groq's vision-model lineup has
  changed within this project's short lifetime — worth treating the
  constant as needing a periodic check, not a one-time choice.
- Diagnosing this surfaced that the agent's dev workflow has a real gotcha
  worth remembering: `agent/`'s main process runs from `tsc -w`-compiled
  `dist/main/*.js`, and Electron does **not** hot-reload it — only the
  renderer has Vite HMR. A `git pull` alone, without fully killing and
  restarting `npm run dev`, silently keeps running stale main-process code
  with none of whatever was just fixed.

## 2026-08-04 — Fix zero-arg tool calls failing with a raw Zod error

- **Real bug, found via live testing:** `take_screenshot_and_describe` (and
  `read_clipboard` — any zero-argument tool) failed every time with
  `Expected object, received null`. Root cause: `llm.ts`'s `safeParseArgs`
  only caught JSON *parse* failures, but the model sometimes emits the
  literal string `"null"` for "no arguments," which `JSON.parse` accepts
  without throwing — so a bare `null` reached the client's
  `z.object({}).parse(null)` downstream and threw. Fixed by normalizing any
  non-object parsed result to `{}`.
- **Also fixed:** that error's raw Zod issue array (`[{"code":"invalid_type",...}]`)
  was leaking verbatim into the user-visible tool result — confirmed, not
  hypothetical, since it's exactly what surfaced from the bug above.
  `dispatchToolCall` (`agent/src/main/tools/index.ts`) now gives a plain
  fallback message for any `ZodError` instead of its raw `.message`.

## 2026-08-04 — Phase 3 increment 4: `take_screenshot_and_describe`

- **New tool: `take_screenshot_and_describe`.** Captures the primary display
  (Electron `desktopCapturer`, downscaled to ~1280px wide JPEG), sends it to
  a new `POST /vision/describe` endpoint, which calls Groq's
  `llama-3.2-11b-vision-preview` (`server/src/vision.ts`) and returns a text
  description — spoken back to the user like any other tool result. The
  third `sensitivity: "high"` tool, same Allow/Deny gate as `close_app`/
  `read_clipboard`.
- **Deliberately bypasses the WS `tool_call` protocol for the image itself**
  — every other tool's `ToolResult` gets persisted into the `ToolInvocation`
  audit table; a full screen capture durably stored in Postgres forever
  would be a real problem. The image travels only in the one HTTPS request
  to `/vision/describe`; only the resulting text ever becomes a `ToolResult`.
- Fixed a real gotcha this surfaced: `server/src/index.ts` had one global
  `express.json()` with the 100kb default, applied before any router saw the
  request — a base64 screenshot would 413 before a route-local limit could
  help. Scoped `/auth` to keep the small default and gave `/vision` its own
  25MB limit instead of raising the global one.
- `/vision/describe` reuses `checkAndConsumeTurn` (the same daily-cap check
  the WS turn loop uses) so a direct hit against the endpoint can't burn
  through the shared Groq key's quota unbounded.
- Consent screen updated: screenshots are the most sensitive thing shared so
  far (an actual image of your screen going to a cloud model), disclosed
  explicitly, always confirmed first.
- Wired through the same four sync points as every prior tool.
- **Not yet verified:** real screen capture, the HTTP round-trip, and an
  actual Groq vision response — this dev environment is Linux, needs a pass
  on the user's Windows machine.

## 2026-08-04 — Phase 3 increment 3: `read_clipboard`, plus a user-facing capabilities doc

- **New tool: `read_clipboard`.** Reads clipboard text via Electron's built-in
  `clipboard` module (no new dependency), truncated to 4,000 characters. The
  second `sensitivity: "high"` tool — gated by the existing Allow/Deny
  confirmation dialog, but for privacy (clipboard can hold passwords/OTPs),
  not destructiveness like `close_app`. Wired through the usual four sync
  points; consent screen copy generalized to cover both "risky" and
  "privacy-sensitive" confirm-first actions instead of only mentioning
  `close_app`.
- **New:** `docs/CAPABILITIES.md` — a living, plain-language summary of what
  Karvix can actually do today (as opposed to `ROADMAP.md`'s "what's next" or
  this file's dated history). Linked from `docs/README.md`. `ROADMAP.md`'s
  Phase 3 checklist now calls for updating it on every new tool.
- **Deliberately not built this pass:** `take_screenshot_and_describe`
  (needs a vision model + image transport + its own consent treatment — real
  architecture work) and `send_email_draft` (blocked on the user creating a
  Google Cloud OAuth client first, plus its own privacy review). Both need
  their own planning pass, not a rushed bundle with `read_clipboard`.

## 2026-08-04 — Phase 3 increment 2: `control_media` + `set_reminder`

- **New tool: `control_media`.** Play/pause, next/prev, volume, mute —
  simulated via `user32.dll`'s `keybd_event` (global, same as a physical
  multimedia key) through a fixed PowerShell `-Command`, not a native Node
  addon. Deliberately avoids repeating the `onnxruntime-node` prebuilt-binary
  pain from the memory feature.
- **New tool: `set_reminder`.** Relative-delay only (`delayMinutes`, e.g. "in
  10 minutes") — no timezone plumbing yet, so absolute times like "at 6pm"
  aren't supported this increment. Deliberately **client-local**: stored via
  `electron-store` (`agent/src/main/reminders/reminderStore.ts`) and fired by
  an in-process interval through Electron's native `Notification` API
  (`reminderScheduler.ts`) — no new Postgres table, no background poller or
  connection registry on the server. Overdue reminders catch up on next
  launch instead of being lost; known limitation is it only fires if the app
  is running at the time, and there's no cross-device sync yet.
- Wired both through the same four sync points as every prior tool (server
  `toolNames.ts`/`schemas.ts`, agent `toolContract.ts`/`deviceCapabilities.ts`).
- `ToolSchema.parameters.properties` gained an optional `enum` field (used by
  `control_media`'s `action` param) — a stricter JSON schema than a
  free-text description, which should reduce malformed tool-call generations
  for this tool specifically (see the ongoing `tool_use_failed` reliability
  note in `docs/ARCHITECTURE.md`).
- **Not yet verified:** real PowerShell execution and `Notification` behavior
  — this dev environment is Linux, needs a pass on the user's Windows machine.

## 2026-08-04 — Phase 3 increment 1: app control expansion (open + close)

- **`open_app` whitelist widened:** from 6 browser/editor entries to a curated
  list across browsers, editors, Office, media, communication apps (WhatsApp,
  Teams, Slack, Discord, Zoom), and system utilities (camera, file explorer,
  task manager, paint, settings, control panel, terminal, PowerShell). Moved
  into a new shared `agent/src/main/tools/appRegistry.ts` so `open_app` and
  the new `close_app` can't drift into two separate lists.
- **New tool: `close_app`.** Force-closes a whitelisted running app via
  `taskkill /IM <processName> /F` (fixed argv, same `execFile`-not-`exec()`
  rule as every other tool). File Explorer, Settings, and Control Panel are
  deliberately excluded — closing `explorer.exe` takes down the whole
  taskbar/desktop shell, not one window.
- **First real use of `sensitivity: "high"`:** that field sat inert since v1.
  `close_app` is now gated by an Allow/Deny `dialog.showMessageBox` confirmation
  in `dispatchToolCall` before it ever runs — `open_app` is unaffected, still
  immediate. Consent screen copy updated to disclose closing apps.
- Wired `close_app` through the four places that must stay in sync: server
  `toolNames.ts`/`schemas.ts`, agent `toolContract.ts`/`deviceCapabilities.ts`.
- **Not yet verified:** exact `start`/`taskkill` names for less-common apps
  (Slack, Zoom, Notepad++, etc.) — this dev environment is Linux, so real
  execution needs a pass on an actual Windows machine.

## 2026-08-04 — Named the product, fixed real bugs from live testing, shipped Phase 2 memory

- **Named:** the product is now **Karvix** (was the placeholder "Voice Agent").
  Wired through `package.json` (both packages), `electron-builder`'s
  appId/productName, window title, tray tooltip, HTML title, login screen. Also
  fixed `electron-builder.yml`'s GitHub Releases publish config, which still had
  placeholder owner/repo — auto-update would have pointed nowhere.
- **Real bugs found and fixed from actually running this on Windows** (all
  confirmed via live testing, not hypothetical):
  - `npm run dev` never launched Electron at all — only started Vite + `tsc -w`.
  - A CSP meant for the packaged app was blocking Vite's dev-mode inline script
    (React Fast Refresh), causing a blank page in dev.
  - Device tool capabilities were defined client-side but never actually sent to
    the server — every device's capabilities stayed at the default `[]`, so the
    LLM was never offered any tools at all, ever, silently.
  - A race in `MicCapture`: `ondataavailable`'s handler being `async` doesn't
    make the browser wait for it before firing `onstop` — `audio_end` could
    reach the server before an earlier chunk finished sending, corrupting the
    file Whisper received (`"could not process file"`).
  - The model would sometimes verbalize a tool call as literal text (e.g.
    `web_search(query: ...)`) instead of using the structured mechanism, and
    that raw pseudo-code got spoken to the user. Tightened the system prompt and
    added a sanitizer backstop.
  - `agent/tsconfig.json` had no include/exclude, so editors resolved it (not
    the per-target configs) for renderer files, merging Node and DOM globals
    into one program and producing real-looking editor-only type errors. Fixed
    via solution-style project references.
  - Editor-visible bug, same root cause class: connection drops mid-turn never
    reset `micState`, so the UI/mic button could get stuck indefinitely.
- **UI:** replaced the flat text screen with an animated central orb (tried CSS
  gradients first — still read as static; landed on a `<canvas>` particle ring,
  continuous motion in every state including idle), a clickable mic button
  (shares one `toggleMic()` with the hotkey so they can't disagree about
  recording state), tool-activity chips in the conversation (previously
  invisible), and auto-scroll to the latest message.
- **Phase 2 shipped** (see `ROADMAP.md`, `docs/ARCHITECTURE.md` "Memory /
  personalization"): durable conversation/message persistence, a
  server-handled `remember_preference` tool backed by local embeddings
  (`@xenova/transformers`) + Neon `pgvector`, and RAG-style memory retrieval
  folded into the system prompt each turn. Verified end-to-end: real embedding
  generation, real pgvector similarity search (correctly matched a relevant
  fact, correctly returned nothing for an unrelated query), the real Groq model
  actually choosing to call `remember_preference` for a durable-fact statement
  and *not* over-triggering on a one-off request, and the schema migration
  applied cleanly to the real Neon database.
- **Found in the process, not previously known:** Groq's Llama 3.3 has a real,
  non-trivial tool-call generation failure rate (confirmed via repeated testing,
  worse on compound requests) — added automatic retry, which measurably helps
  but doesn't fully eliminate it. Documented as a known limitation, not
  silently papered over.

## 2026-08-03 — v1 scaffold — Multi-tenant pivot + real implementation

**Correcting the record:** the previous entry below (dated the same day) described
a "v0.1 MVP" as done. It never was — no `server/` or `agent/` code existed, only
docs describing a single-user, no-auth, localhost-only design written ahead of any
implementation. That plan has been reconsidered and this entry describes what's
actually been built.

- **Decision:** this is a multi-tenant product from day one — real strangers will
  sign up and use it, not just the developer. That drove every architectural choice
  below.
- **Backend** (`server/`): Express + `ws` on one Fly.io-deployable Node process.
  Email/password auth with JWT access tokens + rotating refresh tokens, one-time
  WS-ticket handshake (keeps the long-lived JWT out of the WS URL). Prisma schema
  on Neon Postgres: `users`, `devices`, `refresh_tokens`, `usage_events`,
  `tool_invocations` (audit log, no transcript content). Per-connection `Session`
  with server-scoped `callId`s (cross-user tool-call leakage is structurally
  impossible, not just policy). Per-user daily Groq usage cap via Upstash Redis,
  with an optional BYOK (bring-your-own-key, AES-256-GCM encrypted) escape valve
  that lifts the cap. Groq Whisper STT + Llama 3.3 tool-calling loop, bounded to 6
  steps per turn.
- **Client** (`agent/`): Electron (contextIsolation + sandbox, no nodeIntegration).
  Login/signup screen, first-run consent screen (separate from the OS mic
  permission dialog), hotkey push-to-talk (`Ctrl+Shift+Space`), streamed opus mic
  capture, browser `SpeechSynthesis` TTS behind a swappable `TtsEngine` interface.
  Reconnect with exponential backoff + manual retry after 5 failed attempts. Tools
  implemented: `open_app` (fixed whitelist map), `web_search`, `open_url`
  (http/https-only scheme validation) — every tool call guarantees a `tool_result`
  even on timeout/throw, so the server's loop never hangs.
- Packaging: `electron-builder` (NSIS) + `electron-updater` via GitHub Releases.
- Both `server/` and `agent/` typecheck and build cleanly (`tsc --noEmit`, `vite
  build`); not yet run end-to-end against real Neon/Upstash/Groq credentials or
  packaged for distribution.
- **Not yet done:** persisted memory/personalization, more tools, better TTS,
  wake-word, task queue, mobile client, Stripe/billing, real Neon/Upstash/Fly
  deployment, code signing, privacy policy/ToS, monitoring (Sentry/uptime).

## 2026-08-03 — v0.1 (superseded, see above) — Initial MVP scaffold
- ~~Project structure created: `server/` (backend brain) + `agent/` (Electron
  hands).~~ *(Never actually created — see the correction above.)*
