# Browsing: slow pages and embedded frames

Tier 3 (device-side safety). Part of "improve browsing, fix bugs, go live" (owner, 24 December 2026). The paperwork plan is on hold.

## Facts (measured on real sites with the built `browser.js`, headless Chrome)
- YouTube results: first look had 4 elements and 0 text characters; 4 s later 63 and 12,415. `takeSnapshot` waits only for `domcontentloaded` and 1.5 s of network idle.
- `collectPage` runs on the main frame only. A W3Schools form inside a frame (two fields, Submit) was not listed.
- Also seen, not handled here: Google showed a CAPTCHA to the headless test browser (not checked in a visible window); `web_search` only opens a tab and reads nothing.

## Cases
Slow render; a page that is really tiny; frame with ordinary controls; cross-origin frame; nested, hidden or tiny frame; CAPTCHA frame; payment frame whose fields have vague names; focus inside a frame when Enter is pressed; frame removed or navigated between listing and click; main page already at the 70-element limit.

## Options
- **A. Longer fixed wait, main frame only.** Small, but slows every action and leaves frames invisible.
- **B (chosen). Wait only while a freshly navigated page looks empty (at most 4 s), and list visible child frames** with ids `f<frame>w<n>`.
- Screen vision instead: measured unreliable for clicking.

## Safety rules for frames (final, after three reviews)

Nothing is typed into a frame and no key is pressed there. Every frame click needs a yes, and uses the node taken at listing time. Frame controls are addressed by id only. Hidden, tiny, offscreen, transparent and CAPTCHA frames are skipped; each frame gets 2 s.

## Added during review

Only navigation keys, Enter, Space, Delete and Backspace are pressed. A yes must match the same node with the same text. Enter in a posted form asks. Open-only search/URL replies are fixed text. Robot checks are reported, never solved.

## Verification
New cases in `agent/test/browser.test.js`, red first: late content; click and fill in a frame; payment frame refuses typing and asks before its button; CAPTCHA frame absent; Enter still asks. Mutations: drop the payment rule, keep frame focus. Then re-run the real sites and the tool-safety reviewer.

## Same tab, and reading what was opened (added 24 December 2026)

**Superseded** by `2026-12-24-chrome-extension.md`: pages open in the user's own browser.

**Report (owner):** Karvix says "I can't read the page from here" and opens a new tab every time.

**Cause:** `openUrl.ts` and `webSearch.ts` hand the address to the default browser (`shell.openExternal`), which always adds a tab Karvix cannot see. Only `pc_task` uses the window Karvix controls.

**Options**
- A. Do not offer `web_search`/`open_url` when `pc_task` is offered. The model cannot choose wrongly, but the shared key allows 5 PC tasks per user per day (`PC_TASK_DAILY_CAP`), so "open YouTube" would use them up.
- **B (chosen).** With the PC agent on, the two tools open the page in Karvix's window, same tab, without a PC task. The server tells the model it has not seen the page and must call `pc_task` if anything beyond opening was asked. `where` = `same_tab` (default), `new_tab`, `own_browser`.

**Cost:** the Karvix window has its own profile, so the user signs in to a site there once. "In my own browser" keeps the old path.

**Cases:** PC agent off (old path); no Chrome (fall back to default browser); non-http address refused; slow site; open while a yes is pending on the same tab (old element ids must die); user switched tabs by hand; old client with new server (`where` is ignored); new client with old server (no `where`, same tab). Search uses DuckDuckGo in this window because Google showed it a robot check.
