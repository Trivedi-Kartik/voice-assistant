# Verify and correct live browser action results

## Goal

Exercise public websites through Karvix's dedicated Chrome adapter. Make its success messages agree with the response and viewport that Chrome actually displays.

## Facts checked

- `sed -n '130,227p' agent/src/main/agent/browser/browser.ts` shows that open discards the navigation response and scroll compares positions before the page can react.
- `DOTENV_CONFIG_PATH=/dev/null node --test eval/live-browser.js` passed MDN title, URL, reading, scroll in both directions and Back. Amazon passed its first public search check and returned a 503 page on a second run. The Guardian's cross-origin consent iframe locked the body and returned the viewport to zero after Karvix reported movement.
- The same runs observed AP's browser challenge and Myntra's HTTP/2 protocol error. These are separate acceptance outcomes, not permission to defeat the sites' controls.

## Cases and options

- Successful response, redirect with final response, 404/503, navigation exception and later recovery. An HTTP error page remains observable for diagnosis.
- Stable down/up movement, already at either edge, short page, and an event that immediately restores the old position.
- Keep task and browser profile isolation. No protocol or tenant changes. Rollback returns to the previous reporting behavior.
- Option A is to verify HTTP status and the settled scroll position in the browser adapter. Option B is to add a verification step to the planner, which costs another request and would still let direct adapter clients see a false success.

## Decision and verification

Choose adapter verification. First reproduce in the loopback Chrome suite using a 503 page and a scroll handler that restores the viewport. Run agent verification, then repeat the public test matrix in disposable profiles. Public tests can verify page access and reversible browsing, with installed-app speech and login-dependent actions as separate checks.

The review caught that an unbounded wait on page animation frames can hang in a hidden tab. Use a short host-side delay and exercise the scroll regression with page animation frames disabled. The visible Electron fixture separately issues an MDN request through the frontend and observes a new Chrome window.
