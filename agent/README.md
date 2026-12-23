# agent/

**Purpose.** The Karvix desktop client: an Electron app (React/Vite renderer, Node main process) that records the user's voice, streams it to the hosted server over WebSocket, and executes the tool calls and PC-agent requests the server sends back on the real OS. It is an independent npm package (`karvix`, no workspace link to `server/`).

## Files

| Path | Responsibility |
|---|---|
| `package.json` | Scripts, deps. `main` is `dist/main/index.js`. |
| `electron-builder.yml` | Packaging (appId `co.dyrect.karvix`): NSIS (Windows), AppImage (Linux), GitHub publish target, `asarUnpack` for sherpa-onnx, `extraResources` for the tray icon. |
| `tsconfig.json`, `tsconfig.main.json`, `tsconfig.renderer.json` | Main (emits `dist/main`, `dist/preload`, `dist/shared`) and renderer (typecheck only; Vite builds it) configs. |
| `vite.config.ts` | Renderer build: root `src/renderer`, dev port `5173` with `strictPort` (must match `src/main/window.ts`), output `dist/renderer`. |
| `scripts/copy-assets.js` | Copies `atspi_helper.py`, `portal_helper.py`, `uia_helper.ps1` from `src/main/agent/a11y/` into `dist/` (tsc only emits `.js`). Run by `build:main`. |
| `eval/` | Dev-only PC-agent eval, real-voice test, and isolated Electron voice workflow fixture (`ui-local-fixture.sh`, `ui-e2e.js`, and `mockCrm.js`). `last-results.json` is gitignored. |
| `test/` | `node:test` suite: `guards.test.js`, `browser.test.js` (+ `mockShop.js`), and `uia-smoke.ps1` (manual, Windows only). |
| `.env.example` | Dev-only `SERVER_WS_URL` / `SERVER_HTTP_URL`. A real `.env` exists locally; never read or commit it. |
| `src/` | main / preload / renderer / shared, see each folder's README. |

## Commands

Use Node 24 and install with `npm ci`. Electron 45 downloads its binary on first use. Run `node_modules/.bin/install-electron` on Linux to fetch it explicitly before offline testing. Keep the Electron version in the manifest and lockfile aligned. Test native speech and the clipboard paths when upgrading.

```bash
npm run dev          # concurrently: vite (:5173) + tsc -w (main) + electron (waits for :5173 and dist/main/index.js)
npm run typecheck    # tsc --noEmit for main AND renderer configs
npm run build        # vite build (renderer) + tsc main + copy-assets -> dist/
npm start            # electron . (needs a prior build)
npm run package      # build + electron-builder -> release/
npm test             # build:main, then node --test test/
```

## How it fits

- Talks to `server/` over HTTPS (`/auth/*`, `/vision/*`) and one WebSocket (`/ws`). Defaults point at the production Render URL (`src/main/auth/authManager.ts`, `src/main/ws/connection.ts`); `.env` only overrides in dev because it is never bundled (`files:` only lists `dist/**/*` and `package.json`).
- Flow docs: [desktop-startup-and-ipc](../docs/flows/desktop-startup-and-ipc.md), [voice-turn](../docs/flows/voice-turn.md), [tool-execution-and-confirmation](../docs/flows/tool-execution-and-confirmation.md), [auth-and-sessions](../docs/flows/auth-and-sessions.md), [pc-task-agent](../docs/flows/pc-task-agent.md). Also see [../docs/SETUP.md](../docs/SETUP.md) and [../docs/PC_CONTROL_PLAN.md](../docs/PC_CONTROL_PLAN.md).

## Invariants & gotchas

- **Packaging bugs are documented inline in `electron-builder.yml`** ("Real bug, caught by..."): the wrong `allowToChangeInstallationDirectory` key blocked packaging on both platforms; `build/icon.png` must be copied with the explicit `from/to` form so it lands at `resources/icon.png` (the tray looks there).
- `sherpa-onnx-node` is a native addon that `dlopen`s sibling `.so`/`.dll` files, so `asarUnpack: **/node_modules/sherpa-onnx-*/**` is required. `sherpa-onnx-node` is pinned to 1.13.8 on purpose (see `src/main/voice/voiceModel.ts` comment about sherpa 2.x dropping espeak).
- Helper scripts (`*.py`, `*.ps1`) are not TypeScript: if you add one, add it to `scripts/copy-assets.js` or it will be missing from `dist/` and the packaged app.
- `npm test` only runs `build:main`, so the renderer is not type-checked by it; run `npm run typecheck` too.
- `eval/run-eval.js` reads the Groq key from `../server/.env` and needs `../server/dist` built; a full run costs a large part of the free daily Groq quota (see root `CLAUDE.md`). The `--ui` tasks open real windows on your screen.
- `eval/e2e-voice.js` needs a local server and the Kokoro model (`KOKORO_DIR`), creates a throwaway `@example.invalid` user.
- No linter is configured; the `eslint-disable` comments in source are inert.
- `build.win` NSIS and the Windows UIA helper are untested on real Windows (see `src/main/agent/a11y/README.md`).

## When you change X, also change Y

- A `window.jarvis` capability: `src/preload/index.ts` + `src/main/ipc/ipcHandlers.ts` + `src/renderer/jarvis.d.ts`.
- A tool: see the `add-tool` skill (contracts on both sides, registry, capabilities, confirmation prompts in 7 languages).
- A bundled runtime asset: `scripts/copy-assets.js` and possibly `electron-builder.yml` (`extraResources` / `asarUnpack`).
- The dev port: `vite.config.ts` and `src/main/window.ts`, and `src/main/csp.ts` (dev policy names `localhost:5173`).

## Tests

`npm test` runs `test/guards.test.js` (pure safety guards, no Electron) and `test/browser.test.js` (needs a system Chrome/Edge/Chromium; runs headless against a local mock shop with a throwaway profile). `test/uia-smoke.ps1` is run by hand on Windows (`powershell -ExecutionPolicy Bypass -File agent/test/uia-smoke.ps1`). Eval and e2e scripts under `eval/` are manual and run inside Electron: `node_modules/electron/dist/electron --no-sandbox eval/run-eval.js [taskId ...] [--trace] [--ui] [--web]`.
