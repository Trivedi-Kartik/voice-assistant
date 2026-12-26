# agent/src/extension

**Purpose.** The Karvix extension for the user's own Chrome, Edge or Brave. It opens, lists and operates tabs when the Karvix app on the same computer asks, so the user's existing sign-ins are used. It holds no policy: every safety decision is in `../main/agent/browser/extensionBrowser.ts`.

| File | Responsibility |
|---|---|
| `manifest.json` | Manifest V3. `key` fixes the extension id that `../main/agent/browserLink/extensionId.ts` allows. |
| `background.ts` | Connects to the app through native messaging; chooses the tab (`this_tab`, `new_tab`, or Karvix's own reused tab); waits for a page to settle. |
| `pageStep.ts` | Runs inside the page: inspect one node, then act only if the same node still reads the same. Self-contained (Chrome serializes it). |

Built by `tsconfig.extension.json` into `dist/extension`; `collectPage` is shared with the Playwright route.

## Invariants & gotchas
- A tab holding text the user typed is never loaded over.
- Page clicks are script clicks, so a link meant for a new tab is opened by the extension; sites that demand a real mouse click may ignore them. Embedded frames are not listed.
- Chrome's own pages and the extension store cannot be read.
- Changing `key` changes the id and breaks the link. A Web Store id must be added to `EXTENSION_IDS`.
- Test: `agent/test/extensionBrowser.test.js` (needs Playwright's Chromium; skipped without it).
