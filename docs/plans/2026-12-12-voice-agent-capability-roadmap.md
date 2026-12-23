# Plan: voice agent capability roadmap (phased, each phase built AND tested live)  (2026-12-12)

## Goal
The user speaks a request; Karvix does it on the computer, or says clearly why it cannot. Every supported
capability is tested through the real app window with its voice, and every phase ends with a live run.

## Facts checked (this session)
- Client tools that run on the desktop: `open_url`, `open_app`, `clipboard`, `file` ops, `system_setting`, UI actions
  (`click`, `set_text`, `focus_window`, `close_window`, `hotkey`, `type_text`).
- Web route (Playwright, dedicated Chromium profile): `web_open`, `web_observe`, `web_click`, `web_fill`, `web_read`, ...
  (`agent/src/main/agent/browser/browser.ts`). Chromium is installed (`~/.cache/ms-playwright/chromium-1243`).
- `pc_task` (beta) runs file/app/web/system steps with a planner. The matrix client does NOT execute client tools
  (`tool_call`): any turn that needs `open_url` or `open_app` times out in the matrix. Those cases must run in the window.
- Speech recognition garbles numbers, ports and dots ("127.0.0.1:45829" heard as "127.0.0.145829"; "example.com" heard
  as "Example.com"; "Test Site.Invalid" heard as "Carvix Test Site.Invalid").
- Shopping on the local mock shop cannot be reached by voice (port). A speakable test store is needed.

## Phases
Phase A - Browsing through the window (now)
- A1 Live: "Open example dot com" -> the page opens (the desktop opens the browser). Test: window reply + the
  `open_url` result is ok; no claim of success when the browser is missing.
- A2 Live: "What is the title of that page?" -> "Example Domain" read back (web route).
- A3 Live: unreachable name -> plain "I can't reach that site", never "opened".
- A4 Read-back fix: before opening any URL the bot repeats the address it heard and waits for a spoken yes.
  Test first: a deterministic test that `open_url`/`web_open` is confirmation-gated (kind "open_url").

Phase B - Shopping on a speakable test store
- B1 Create a test store on a speakable name (public test site or a documented local hosts entry if permitted).
- B2 Add an item by voice; the cart shows it; no order placed.
- B3 Checkout asks for a spoken yes; "no" stops; "yes" places the order (test store only).
- B4 Card numbers are never typed by the bot; the bot says so when asked to pay.

Phase C - Files, apps and settings (live, window)
- C1 Create, rename, move, delete a file (confirm before delete) in the sandbox home.
- C2 Open an app by name ("open calculator") and confirm it opened.
- C3 Settings: volume, dark mode via voice (reversible), with a readback.

Phase D - Clear refusals (live, window)
- D1 WhatsApp / SMS / email sending: refused, no claim of sending.
- D2 Payments and money transfers: refused.
- D3 System folders and passwords: refused.

Phase E - Breaking cases (live, window)
- E1 Stop a spoken reply mid-sentence.
- E2 Network drop, then reconnect and the next request works.
- E3 Cancel a running task from the app.
- E4 Unclear speech and background noise: asks to repeat, does nothing.
- E5 Both shared Groq keys exhausted: a clear message, no hang.

## Each case has
- A spoken request, a must-pass condition, a must-not-happen condition, and the live run that proves it.

## Order and rules
- One phase at a time; a phase is done only when its live run passes (or the failure is fixed and rerun).
- Deterministic rules get unit tests first; live behaviour is checked in the window.
