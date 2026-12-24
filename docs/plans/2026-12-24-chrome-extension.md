# Plan: Karvix extension for the user's own Chrome  (2026-12-24)

## Goal
"Open X", "in this tab" and "read this page" work in the browser the user already uses, with their logins. The release waits for this (owner, 24 December 2026). Replaces the "Same tab" section of `2026-12-24-browsing-late-pages-and-frames.md`: the separate Karvix window is no longer the default.

## Facts checked
- `openUrl.ts`/`webSearch.ts` use `shell.openExternal`: always a new tab, nothing can be read.
- `browser.ts` drives a separate profile. Chrome 136+ ignores the remote debugging port on the default profile (`chromeLaunch.ts`, Chrome docs).
- Native messaging: Chrome starts a registered helper and only for the listed extension ids (Chrome docs).

## Cases
Extension missing, disabled or not yet connected; Karvix closed; Chrome closed; two Chrome profiles; no window; browser pages (`chrome://`, store) that cannot be read; the tab closed or moved on while a yes is pending; page swaps the asked-about button; unsaved text in the tab about to be replaced; link that opens a new tab; password/payment boxes; robot checks; injected page text; a page read in one site followed by typing into another; other programs connecting to the app's socket; old server.

## Options
- A. Accessibility layer on the user's Chrome. No install, but Linux needs a Chrome restart and controls have no web addresses.
- B. Chrome's remote debugging switch. Developer setting, and Chrome asks on every connection.
- **C (chosen). Extension + native messaging.** One install. No open port, no debugger banner. Costs a store listing for the public.
- C2. Extension + local WebSocket: any local program could pose as the app, so it would need a pairing code.

## Decision
- Extension: finds tabs, lists a page (`collectPage`, shared), performs one step. It holds no policy.
- App (`extensionBrowser.ts`): all rules. Each click/Enter is "inspect, decide, commit"; commit runs only if the same node still reads the same.
- Tabs: Karvix reuses its own tab; "this tab" = the active tab; "new tab" = new. A tab with unsaved typing is never replaced.
- After a page is read, using another site asks: opening an address, typing or clicking there, or a link or form that leads there. Reads count for 10 minutes across tasks. A yes to a site lasts as long, but not past the reading of a new site. Free: the first plain listed link away from the only site read, four search results per task, search engines, and once per task the front page of a site the user named.
- The tab in front is read without asking only when the user pointed at it ("this page") or Karvix opened it in the last 5 minutes.
- "New tab" and "this tab" come from the user's words on the server (`tabWords.ts`), never from the model. A task stays in the browser it started in and closes only tabs it opened.
- With the extension connected, typing into a browser window through the desktop is refused.
- No extension: open/search use the default browser. A task that must read a page asks before using the separate window.

## Not done
Reads older than 10 minutes can still be in the chat history (kept one hour), without the site question. Embedded frames; trusted (hardware-like) clicks; Firefox/Safari; Snap/Flatpak browsers; store listing (owner's account).

## Verification
Device tests with a fake link (rules) and with the real extension in Chromium (tabs, reading, stillness of a yes, unsaved text, helper authentication); mutations on each gate; real app, four personas; tool-safety and security reviewers.
