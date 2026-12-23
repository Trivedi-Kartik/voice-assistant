# Testing strategy and definition of done

For spoken approval errors, speaker separation, and the human pilot protocol see [Confirmation behavior](CONFIRMATIONS.md).

Every behaviour change in this repo must come with tests that would have failed before the change, and with recorded evidence that they ran. "It works on my machine" is not evidence. The evidence log is `docs/testing/EVIDENCE.md`.

## Layers

| Layer | What it proves | Where it lives | Command | Runs in CI | Status |
|---|---|---|---|---|---|
| Typecheck | Types agree across the code | `server/`, `agent/` | `npm run typecheck` | No (manual) | Automated |
| Unit (server) | Pure logic and module behaviour, with externals mocked | `server/src/**/*.test.ts` (vitest) | `npm test` in `server/` | No | Automated |
| Desktop tests | Device-side safety guards and dedicated-browser actions in Chrome | `agent/test/*.test.js` (node:test) | `npm test` in `agent/` | No | Automated |
| Protocol e2e (server) | A real WebSocket client drives the real server through auth, a voice turn, tool round trips and confirmations | `server/src/ws/server.e2e.test.ts` | `npm test` in `server/` | No | Automated, mocks only Groq, Postgres, Redis |
| Contract | Server and desktop agree on tool names, protocol types, languages | `contract-sync-checker` agent; boot assertions `assertSchemasMatchContract()` and `tools/index.ts` | agent review | No | Partly automated |
| Security review | Tool gates, confirmations, identity | `tool-safety-reviewer` agent | agent review | No | Manual trigger |
| Migration review | Prisma migrations are safe for production | `migration-reviewer` agent | agent review | No | Manual trigger |
| Real planner eval (desktop) | The `pc_task` planner completes real tasks in a sandbox home with the real Groq model | `agent/eval/run-eval.js` | see `AGENTS.md` | No | Manual; spends Groq quota |
| Voice pipeline e2e | Real audio through the real server | `agent/eval/e2e-voice.js` | needs a local server | No | Manual |
| Desktop UI e2e | Real Electron window, sign-up, Settings, audio capture and an observable Chrome page | `agent/eval/ui-local-fixture.sh` | See below | No | Local speech and model fixtures |
| Real Postgres/Redis integration | Migrations, signup, WebSocket tickets and voice turn with real local stores | `agent/eval/ui-local-fixture.sh` | See below | No | Disposable containers |
| Windows UI Automation | The UIA helper reads and presses real controls | `.github/workflows/windows-ui.yml` | CI | Yes | Smoke only; not verified on a real Windows desktop |

## Commands

```bash
cd server && npm run verify   # typecheck + all server unit and protocol e2e tests
cd agent  && npm run verify   # typecheck (main + renderer) + desktop node:test suite
```

Run `verify` in every package you touched. Record the result in the evidence log.

On Linux with a desktop session, Docker, Chrome, installed npm dependencies and the local Kokoro model, run from the repo root:

```bash
KOKORO_DIR=/path/to/kokoro-multi-lang-v1_0 bash agent/eval/ui-local-fixture.sh
```

The script starts disposable Postgres and Redis, a local Karvix backend bound with `BIND_HOST=127.0.0.1`, and a fixture speech/model endpoint. It checks Chromium's recorded WebM path and independently verifies that the page opens in a temporary Chrome profile. Run with `UI_BROWSER_NEGATIVE=1` to verify that a success reply without an observable browser action exits nonzero. The physical microphone, hosted Groq, Wayland approval and installed builds have separate live checks.

Set `UI_WORKFLOW_FIXTURE=1` to include local speech-output timing, reminder scheduling and firing, GNOME dark mode, notes append, checkout confirmation, synthetic CRM drafting and read-aloud interruption. The GNOME check needs `gsettings` and the `org.gnome.desktop.interface` schema. It uses an isolated keyfile backend. The runner checks desktop state, server-side counts from the loopback shop and CRM, and audio playback in the renderer. Add `UI_WORKFLOW_NEGATIVE=1` to return success text without issuing the reminder or notes tools and verify those two outcome checks fail.

Set `KARVIX_TEST_STOP_MODEL_DIR` to the extracted English GigaSpeech keyword model directory with its int8 encoder, decoder, joiner and tokens to exercise spoken Stop. The fixture stages those files in its isolated profile, disables automatic keyword model downloads, and injects a separate “Stop” utterance into the microphone stream while Kokoro is playing. Without the model directory the fixture exercises the on-screen Stop control.

Use `UI_LIVE_FRONTEND=1 KOKORO_DIR=/path/to/model bash agent/eval/ui-local-fixture.sh` for a visible Karvix window and a live MDN page opened in real Chrome. The test uses synthetic microphone and planner responses, keeps the windows open for 20 seconds after the browser check, and saves `ui-live-browser.png` in the printed artifact directory.

From `agent/`, run `npm run build:main` then `DOTENV_CONFIG_PATH=/dev/null node --test eval/live-browser.js` for the live dedicated-browser matrix. This opt-in test runs Chrome headlessly with a disposable profile, checks observed effects, and records specific challenges, site errors and consent overlays as blocked cases.

## Definition of done (for any implementation)

1. **Test first.** Write the test that describes the new behaviour (or that reproduces the bug) and watch it fail. Record that it failed. A test that never failed proves nothing.
2. **Right layer.** Pure logic gets a unit test. Anything that crosses the WebSocket or the desktop/server boundary also gets a protocol e2e test (server) or a desktop test (agent).
3. **Implement.** Keep changes to the contracts in `AGENTS.md` in step on both sides.
4. **Green.** `npm run verify` passes in each touched package, with the output summary copied into the evidence log.
5. **Mutation check** for safety-relevant code: deliberately break the guard and confirm a test fails. Restore the file and check it is byte-identical.
6. **Manual or e2e check** when a layer above cannot be automated (real microphone, real OS dialog, real Groq call). Write down exactly what was done and what was observed. Do not write "tested" for something you did not run.
7. **Review.** Run the matching review agent for the area (`tool-safety-reviewer`, `contract-sync-checker`, `migration-reviewer`).
8. **Docs.** Update the folder README, the flow doc and `docs/CHANGELOG.md` (see `log-change`).
9. **Evidence.** Append a row to `docs/testing/EVIDENCE.md`: date, commit or change, command, result, and what was NOT tested.

## Rules

- Never weaken or delete a failing test to make a change pass. Fix the code or record the test as wrong with the reason.
- Tests must not read `.env` files, must not hit production Postgres, Redis or Groq, and must not print secrets. Mock external boundaries.
- A test that needs real infrastructure belongs in a separate, explicitly named suite that is run on purpose, never in `npm test`.
- Report exact results. Say "142 passed" only if that is what the run printed.
