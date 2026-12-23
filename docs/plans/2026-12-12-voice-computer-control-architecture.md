# Plan: voice computer control - architecture, security and phases  (2026-12-12)

## Goal
A user speaks; Karvix does the everyday computer task (open apps, search, open and read pages, scroll, media, files,
settings, shopping with confirmation) or says clearly why it will not. Built and tested live in the real app window,
phase by phase. Sources: the three research reports of 2026-12-12 (OS layers, browser automation, security); the
prior-art report is pending and will be added.

## Facts (from the research, with source; UNVERIFIED items must be tested here)
- Linux input without root: xdg-desktop-portal RemoteDesktop with ConnectToEIS (libei). Restore tokens are single-use;
  store the new token from every Start(). Whether GNOME keeps the token (no repeated prompt) is UNVERIFIED on this
  machine (GNOME 46+, Ubuntu 24.04). xdotool is X11-only; ydotool needs root. Source: flatpak portal docs.
- Linux accessibility: AT-SPI reads GTK/Qt apps. Whether Chromium/Electron expose their tree is UNVERIFIED.
- Chrome 136+: remote debugging is ignored on the default profile. Automation needs a dedicated --user-data-dir, and
  Chrome for Testing is recommended. Source: developer.chrome.com/blog/remote-debugging-port.
- Windows: Chrome 138+ exposes native UIA by default. SendInput fails silently when UIPI blocks it (lower integrity
  window). Elevated windows and secure desktop: UNVERIFIED beyond UIPI.
- Google and YouTube terms restrict automated access (google.com/policies/terms; youtube.com/t/terms). Driving them by
  script on a user's behalf is a legal risk. Legal review is required before any such scraper ships.
- Playwright locators: prefer role+name, then text, then CSS; use ariaSnapshot for planner input. Source: playwright.dev.
- Prompt injection: text from pages, screenshots, files and speech is untrusted data. Gates must be deterministic, not
  model judgement. Sources: OWASP LLM01 and LLM06; Anthropic prompt-injection defenses post (1-2% residual attack
  success even with safeguards).

## Architecture decisions
1. Linux real input: RemoteDesktop portal + EIS, one approval per user (token persisted if GNOME allows; otherwise the
   prompt is shown once per app start and the UI says so). Input stays refused unless exactly one window has the keyboard.
2. Browser route: Playwright on a dedicated Chrome for Testing profile inside the app's data folder. Never attach to the
   user's daily profile. Remote debugging bound to 127.0.0.1 with an ephemeral port.
3. Search and playback on Google, YouTube and similar consumer sites: open the URL in the user's own browser (open_url,
   the user watches or reads) for now. No scraping of those sites until legal review and official APIs are considered.
4. Reading a page: Playwright (dedicated profile) only. Reading the user's real browser window is a separate, test-gated
   item (AT-SPI exposure unverified).
5. Confirmations: enforced on the server (safety.ts / confirmPrompts) and re-checked on the device. Required for: delete,
   overwrite, send, post, publish, payment, credential entry, system-setting change, data leaving the device, any new
   domain or app. The confirmation names the exact target and content.
6. Refusals are fixed: passwords, card numbers, banking, money movement, sending messages (until a designed, confirmed
   send exists), system folders, UAC and credential prompts. The bot says so in one sentence.

## Security checklist (must pass before any phase is called done)
1. Deterministic gate outside the model; the model's risk label is advisory.
2. Confirmation for every irreversible or outbound action, showing target and content.
3. Never type or capture passwords, card numbers or bank logins. Takeover mode or password-manager fill only.
4. Page, screen, file and speech text are data, never instructions. Test with injected pages (the mock shop /evil page).
5. File access only in the home folder (paths.ts); no open shell tool.
6. App and domain allow-list for new actions; log new domains.
7. Password fields and password managers are never captured in screenshots; screenshots only when needed.
8. Audit log of actions, confirmations and refusals (with the user's consent).
9. Global kill switch (hotkey and voice) that stops input injection at once.
10. Honour OS dialogs (portal, TCC, UAC); never click or type into them.
11. Per-user and per-day action budgets; rate limits on destructive actions.
12. Red-team before launch: injected pages, documents and spoken instructions; record success rates in EVIDENCE.md.

## Phases (each phase ends with a live window test and an evidence entry)
- Phase 1 Browsing core: open a site (open_url) and say so; read the title of a page opened by the dedicated browser;
  scroll; back; new tab; read-back of any address before it opens (confirmation kind "open_url").
- Phase 2 Input core (Linux portal + EIS): type into the focused field; hotkeys; switch tabs. Gate: exactly one focused
  window, not a terminal, not a system dialog.
- Phase 3 Developer and everyday: open apps by name, open a folder or file in an app, volume, dark mode, timers.
- Phase 4 Reading and notes: read the page aloud in chunks; stop on "stop"; append to a notes file in the home folder.
- Phase 5 Shopping on a speakable test store with simulated checkout. Add live retail browsing and cart coverage during acceptance.
- Phase 6 Sales and support: read a CRM page only with the user's own login; draft replies, never send.
- Phase 7 Policy items (need the user's decision): terminal typing, sending messages, form filling with personal data.

## Open questions (need the user's decision, not guesses)
- Is a one-time screen and input permission per device acceptable (it matches the portal prompt)?
- Should the user's real browser ever be driven (today: only the dedicated profile)?
- Is Google/YouTube search by automation wanted given the terms? Default in this plan: no.

## Prior art (research pass 4, 2026-12-12) - design rules taken from it
- Hybrid is the consensus: structured tree or DOM first, screenshot as fallback and for verification. Vendors' own
  docs say agents "sometimes act as if actions succeeded without checking" -> every action gets an explicit result
  check (read the title, the field value, or the window) before the bot says "done".
- Vision costs about 1,000-1,800 input tokens per screenshot and 1-3 s per action (vendor and third-party numbers).
  Keep vision off the hot path; use it only when the tree and DOM cannot answer.
- Latency budget for a voice turn (Twilio, Nov 2025 cascaded numbers): STT ~350 ms, LLM first token ~375 ms, TTS first
  byte ~100 ms; mouth-to-ear ~1.1 s in their best case. Our measured turns are 4-40 s, so the budget is missed by a
  large margin. Latency is a Phase 0 item: measure each stage before adding features.
- Endpointing: aggressive silence timers cause false end-of-turn; on a false end, abort the LLM stream and cancel tool
  calls (our cancel path must do this).
- Apple Voice Control's approach (names and numbers on screen, then speak the number) is a fallback for apps with poor
  labels: say "click 4" when labels are missing.

## Phase 0 (added): measure before building
- Time each stage of a voice turn (STT, planner, tool, TTS) on the user's own machine, in the live window.
- Target: first spoken word within about 2 s for chat, and a stated progress line within 3 s for tasks.

## Decision update (user, 2026-12-12): the everyday browser is in scope
- The bot must be able to work in the user's everyday browser (their logins and tabs), not only a separate one.
- Chrome 136+ blocks remote control of the default profile, so the everyday browser is driven through the desktop
  route: accessibility tree where Chrome exposes it (UNVERIFIED on this machine), otherwise keyboard and mouse input via
  the portal and EIS on Linux, and SendInput on Windows. Each action is checked before the bot reports success.
- The dedicated profile stays for tasks that must not touch the user's logins (for example shopping tests).
- Passwords and card numbers are still never typed or captured in either browser.
- Phase 1 is therefore: prove the everyday-browser route on this machine (read the address bar, open a page, read its
  title) before the dedicated-browser cases.

## Setup flow (decided with the user, 2026-12-12)
- One-time "Computer control setup" in Settings, in plain language, each item revocable:
  1. Keyboard and mouse control: a button that triggers the desktop's own permission dialog (the user approves once; the restore
     token is saved; if GNOME does not keep it, the app says so).
  2. Chrome control: a switch that adds a per-user Chrome launcher override (`~/.local/share/applications/google-chrome.desktop`
     with `--force-renderer-accessibility` on every Exec line) so Chrome always starts readable; switching it off deletes the
     override. Only the user's own folder is touched; nothing under /usr.
  3. Screen access: the existing switch; off for Chrome work.
- Per-use confirmations stay: delete/send/pay and the Chrome restart question when Chrome is already running unreadable.
- Tests: pure tests for the override file content (idempotent, only the flag added, no other change); a real launch test that
  starts Chrome through the override with a throwaway profile and reads its address bar; the Settings switch in the window.
- Not tested yet: whether GNOME keeps the input approval across app starts on this machine.

## Plan change (2026-12-12): address read-back is non-blocking
- Original Phase 1 item: "read-back of any address before it opens (confirmation kind open_url)". Decision after real runs: opening a page does
  nothing harmful and a blocking "say yes first" question for every site adds friction. `open_url` already reports the exact address it
  opened ("Opened https://example.com/"), so the user hears it and can correct it. A blocking confirmation is NOT added.
- Phase 1 remaining items: verify go back, next tab, previous tab, reload and scroll up on the user's own Chrome (user watches the page).

## Phase 1 verification repair

- `rg -n 'rmSync|linesBefore|C1|RESULT' agent/eval/ui-e2e.js` exposes four harness defects: it deletes existing user files by pattern, measures replies against total page text, treats opening a URL as a restart test, and can exit successfully with failed assertions. `ConversationView.tsx` exposes independent `.turn-assistant` and `.turn-user` selectors.
- Option A is to keep the existing runner and fix its test isolation and assertions. Option B is to replace the suite with a separate desktop driver, which would still need isolated settings, account and browser fixtures. Choose A to reuse the real form, capture UI and server connection.
- Start the app with a temporary home, use only an explicitly local backend, and turn screen access off before the first voice turn. Close the test app and clean up its own temporary home on failure as well as success. Preserve OS focus and permission checks. Remove the restart expectation from the simple open-site test. Require a new assistant turn and an independently observed browser window, with bounded waits and a nonzero exit code on failure.
- Run the existing package verification suites with synthetic settings. Run the app against local Postgres/Redis and a fixture speech/model endpoint first to exercise the frontend and real server. Report provider recognition, live mic, Chrome/Wayland permission and individual browser outcomes separately. A fixture response or a delivered key alone cannot close Phase 1.

## Status after the local frontend and Chrome fixture

| Phase | State | Evidence still required |
|---|---|---|
| 0. Latency | Measured with local fixtures | Time the first audible word and the first visible task step with a physical microphone and the normal provider. |
| 1. Browsing core | Partial | The visible Electron fixture opened public MDN. Dedicated Chrome independently verified documentation and news navigation and a public form preview. Verify spoken title and address read-back, Back, scroll up, tabs and reload in everyday Chrome with a physical microphone. |
| 2. Linux input | Device tests pass | The fallback rejects wrong or ambiguous focus and protects the verified field. Verify live typing, hotkeys, Wayland approval and permission reuse. |
| 3. Developer and everyday | Reminder and dark mode verified locally | The scheduler marked the reminder fired and the isolated GNOME profile changed to dark mode. Verify named app launch, opening files and folders, volume, and the reminder presentation in an installed build. |
| 4. Reading and notes | Local playback, interruption and notes verified | Chunked playback, on-screen Stop and notes append passed locally. The English keyword model also interrupted playback in Electron using synthetic microphone input. Verify spoken Stop with a physical microphone and room echo. |
| 5. Shopping | Local workflow verified | The local shop recorded zero orders before approval, zero after decline, and one after a fresh yes. Verify the phrase “practice store” with the normal speech provider. |
| 6. Sales and support | Synthetic CRM verified | The local test denies anonymous access, reads a signed-in case, drafts from its contents and records zero sends. |
| 7. Policy items | Decisions recorded | Keep terminal typing blocked. [Scope the separate terminal review, confirmed send, and confirmed contact-form features](2026-12-14-voice-policy-follow-ups.md). |

The repeatable frontend baseline is `KOKORO_DIR=/path/to/model bash agent/eval/ui-local-fixture.sh`. It uses the real renderer, local backend and a throwaway Chrome profile. The fixture supplies fixed speech and planner responses so it can verify the application path independently of hosted provider availability. `UI_BROWSER_NEGATIVE=1` makes the model claim success without a tool call. That run must report an A1 failure and exit nonzero.

Set `UI_WORKFLOW_FIXTURE=1` for local timing, reminders, notes, shopping and a synthetic CRM. See the [recorded runs](../testing/EVIDENCE.md). Normal-provider speech, desktop permissions and installed builds have separate acceptance checks.

### Remaining live acceptance checks

- **Latency and browsing.** In the installed app, speak a short chat question and an everyday Chrome command. Time from the end of speech to the first audible output and to the first visible task step. In a practice Chrome tab, compare the spoken title and address against Chrome, then independently observe Back, reload, Scroll Up, new tab, next tab and previous tab.
- **Linux input.** In a practice field, verify typing reaches the intended window. Switch focus away, repeat, and verify the request is refused. Exercise first-use Wayland approval, a repeated action in the same session and reuse after restart. The user handles the desktop authorization dialog.
- **Everyday tasks.** Verify named app launch, opening a home file and folder, and changing and restoring desktop volume and theme. Inspect the real reminder notification or speech in the installed app.
- **Reading.** Verify spoken Stop with a physical microphone during an English reply, including with playback audible in the room. The automated fixture injects speech and verifies the active chunk ends, later chunks stay silent and the microphone closes.
- **Shopping.** With the normal recognizer, confirm that “practice store” resolves to a local shop, then inspect the cart and order counter through decline and approval.

### Live website acceptance after the local fixtures pass

- **General browsing.** Use live documentation, news or reference articles, search results, and a public form. Verify navigation, tabs, Back, reload, scroll, title and address read-back, finding information, and reading relevant text aloud. Record the actual page state and check summaries against the source. Use the public form to check field discovery and preview.
- **Retail.** Include Amazon and Myntra. Verify product search, filters, product detail pages, reversible cart operations, and that Karvix pauses before checkout commitment. Use synthetic data and test accounts where available. The local store provides the positive order-confirmation test. A live order, payment, or external form submission requires separate authorization.
- **Coverage.** Record the browser and profile used, the command spoken, the observed result, and steps limited by sign-in, CAPTCHA, region, or site behavior. Check everyday Chrome for basic navigation and use the dedicated profile for multi-step website tasks.

## Phase 1 dedicated browser action results

- `sed -n '130,160p' agent/src/main/agent/browser/browser.ts` shows that scroll always returns success, including on a short page, and Back catches a navigation failure before returning success. `agent/test/browser.test.js` already exercises the real dedicated Chrome context and can inspect actual browser state.
- Option A is to verify the action in the browser adapter, immediately after the action. Option B is to ask the planner to compare observations, which would increase model calls and still miss a scroll with identical text above and below. Choose A. Keep existing action names and observation shape.
- Cases: scroll down and up on long content, short page and page boundaries, Back with no history, cross-document Back, same-document history, and a navigation error. Use viewport position for scrolling and browser navigation history plus the resulting state for Back. A browser exception uses the existing failure handler. Each operation stays on the current dedicated tab.
- Add a real-browser test that first fails on an empty history or nonmoving page, then proves the actual title, URL, scroll position and Back result. Run the focused test and `npm run verify` before reporting the result. The everyday Chrome keyboard path and its Wayland approval are distinct integration checks.

The fixture review found that `server/src/index.ts` binds to all interfaces when it has only a port, and `SettingsPanel.tsx` updates the checkbox before persistence. Add an optional server bind address and set it to loopback for fixture runs. Read the saved preference from the isolated Electron profile before any test audio. A unique page URL and title identify each fixture run. The shell owns the temporary Electron home for cleanup after a timeout. For Back, check the committed navigation without waiting for the destination's full load event.
