# agent/src/renderer

**Purpose.** The React UI (Vite-built, runs in the sandboxed window). It records the mic, plays/speaks replies, shows state, and drives the session lifecycle. It has no Node access and no tokens: everything goes through `window.jarvis`.

## Files

`jarvis.d.ts` types the memory page and confirmation result. Saved preferences are fetched only on request.

`App.startListening()` stops Settings preview audio before starting microphone capture.

`jarvis.d.ts` exposes the typed daily usage read. Settings loads the counters on demand.

`theme.ts` applies the renderer profile’s Light, Dark or System choice before mount. It persists only the selection in `karvix.theme` and defaults to Light.

| Path | Responsibility |
|---|---|
| `index.html`, `main.tsx` | Mount point; `main.tsx` renders `<App />` and imports `styles.css`. CSP is set by main, not a `<meta>`. |
| `App.tsx` | Session state machine. `toggleMic()` (hotkey and mic button share it), `startListening()`, `endSession()`, continuous-conversation loop (re-listen after each reply), 30 s inactivity cutoff, wiring of every `window.jarvis` event, screen gating (loading -> consent -> login -> main). |
| `jarvis.d.ts` | TypeScript type of `window.jarvis` (`JarvisApi`). |
| `styles.css`, `voiceHome.css` | Base layout followed by the shared light theme, voice home, account screens, transcript and controls. Load in that order. |
| `audio/` | [Mic capture, silence detection, TTS](audio/README.md) |
| `components/` | [Screens and widgets](components/README.md) |
| `i18n/` | [Dictionaries and language list](i18n/README.md) |
| `state/` | [Zustand store](state/README.md) |

## How it fits

- Talks to main only via `../preload/index.ts` -> `../main/ipc/ipcHandlers.ts`. Imports `../shared/speechChunks.ts`.
- Built by `vite build` into `dist/renderer`; dev server is `http://localhost:5173` (fixed port).
- Flow docs: [voice-turn](../../../docs/flows/voice-turn.md), [tts](../../../docs/flows/tts.md), [i18n](../../../docs/flows/i18n.md), [desktop-startup-and-ipc](../../../docs/flows/desktop-startup-and-ipc.md).

## Invariants & gotchas

- Two layouts: the small window (default 480 x 760) and, from 900 x 571, the large one at the end of `voiceHome.css`. Check both with `node eval/screens.js <folder>`; `test/largeWindow.test.js` guards them.
- One control, one meaning: pressing hotkey/mic while a PC task or automation panel is up means Stop; in any other non-idle state it means "end the whole session". Refs (`sessionActive`, `sessionGeneration`, `automationActiveRef`) exist because the hotkey callback is registered once and would otherwise read stale state; a late TTS promise from an old session must not resume listening (`sessionGeneration` check).
- On `reconnecting`/`error` the session is ended, since no server reply can arrive. Errors also end the session.
- `endSession()` calls `cancelTask()` so the server stops an in-flight tool loop; a reply that arrives after Stop is shown but not spoken (`speechQueue.discard`).
- Logout (`onSessionChanged` with `loggedIn: false`) ends the session and clears the transcript, so the next user on a shared machine sees nothing.
- The mic is released when the session ends or after 30 s with no speech (keeps continuous mode from becoming always-on listening).
- The renderer never sees the access token; credentials go over IPC and main does the HTTPS call.
- Listeners are registered once in a mount-only effect (eslint-disable comment for exhaustive-deps; no ESLint is configured).

## When you change X, also change Y

- A new bridge call or event: `../preload/index.ts`, `../main/ipc/ipcHandlers.ts` (or `webContents.send`), `jarvis.d.ts`.
- User-facing text: all 8 dictionaries (see [i18n/README.md](i18n/README.md)); TypeScript fails on a missing key.
- Dev port: `../../vite.config.ts`, `../main/window.ts`, `../main/csp.ts`.

## Tests

No renderer tests. `npm run typecheck` in `agent/` covers it (`tsconfig.renderer.json`).
