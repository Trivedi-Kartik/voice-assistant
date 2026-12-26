# Flow: PC agent task (`pc_task`, "Karvix 2")

Session expires pending PC confirmations after 60 seconds, ends the panel, and drops the held step. Ordinary clarification questions do not use this approval timer.

Screen permission in Settings makes capture available. Every new PC task asks before its first screen action, even with that setting on.

Verified against code on 2026-12-12. Design intent is in `docs/PC_CONTROL_PLAN.md`; this file is what the code does.

## Purpose
Carry out a multi-step goal on the user's computer (files, apps, web, UI controls, settings) by looping planner -> deterministic safety gate -> device action -> verify, pausing across voice turns for questions and spoken confirmations.

## Actors / files
Server `server/src/agent/`: `runner.ts` (`AgentRunner`), `planner.ts` (`GroqPlanner`, system prompt), `actions.ts` (compact schemas, name mapping), `safety.ts` (gate), `confirmPrompts.ts` (8-language prompts), `wsDevice.ts` (device over WS), `providers.ts` + `plannerSelection.ts` (BYOK model), `types.ts`. Entry: `Session.startAgent` in `server/src/ws/session.ts:653`.
Device `agent/src/main/agent/`: `agentHost.ts` (request router + re-checks), `skills.ts` (home-only files, clipboard, settings), `paths.ts`, `guards.ts`, `desktop.ts` + `ui.ts` + `a11y/` (AT-SPI on Linux, UIA on Windows, portal for Wayland keys), `browser/browser.ts` (Playwright), `screen.ts` (vision look), `settings.ts`.

## Sequence
1. The main LLM calls `pc_task{goal}`. It is only offered to clients whose `client_hello` includes `pc_agent` (`toolLoop.ts:101-105`); any other client naming it gets a refusal (`:153-156`). Handled as a server-side tool (`toolLoop.ts:157`, `session.ts:694`).
2. `startAgent` (`session.ts:653-673`): goal zod 2-2000 chars; cancels any previous task; `selectPlanner` (own provider model, else Groq with user's or shared key, `plannerSelection.ts:17-32`); `checkAndConsumePcTask` (default 5/day, BYOK exempt) -> `pcTaskLimitReached` message; builds `WsAgentDevice`, `AgentRunner`; `runner.start()`.
3. `start()` sends an `agent_status{started}` and an `observe` request, then seeds `messages` = system prompt + `Goal` + formatted observation (`runner.ts:117-126`).
4. `loop()` (`runner.ts:190`): checks cancel, `maxSteps 40`, `timeoutMs 10 min` (`:12-19`), then `planner.next(messages)` -> one function call. Prose is nudged once then accepted as a summary; empty reply = failure (`:207-220`).
5. Compact planner call mapped to an internal action by `toInternalAction` (`actions.ts:102-122`): `file`/`clipboard`/`web`/`screen` + `op` -> `file_read`, `web_click`, ...; `system` -> `system_setting`. Unknown names are answered with an error (`runner.ts:226-229`).
6. Meta actions: `done`/`fail` end; `ask_user` stores `pending{ask}` and returns `{kind:"ask"}` (`:231-237`).
7. Server-side gates, in order (`:239-266`): `screen_click` refused while `VISION_CLICK_ENABLED` is off (`actions.ts:22`); after private data was read (`clipboard_read`/`file_read`) any outbound action (`web_open`, `open_url`, `web_fill`, `web_press`, `web_click`) needs a one-time yes (`:245-250`); first `screen_*` use needs a one-time consent yes that does not approve a risky click (`:251-256`); then `classifyAction` (`safety.ts:32`): block (typing into password/payment-named targets), confirm (`clipboard_read`, `file_delete`, risky click label, risky hotkey, wifi/bluetooth off, `lock_screen`), else allow. `action.confirmed` short-circuits to allow, and only the runner sets it after a yes.
8. `execute` (`runner.ts:275`): `device.act(action)` -> `agent_request{kind:"act"}`; if the device answers `needsConfirmation` (delete, overwrite, click, screen, clipboard, shortcut) the runner pauses with a localized prompt (`:285-291`); if `action.expect` is set it then calls `device.verify` (`:293-296`). A failed check is reported to the planner as a failure. Newest observation replaces older ones to save tokens (`:305`). 4 consecutive failures end the task (`:318`).
9. Pause path: runner returns `ask`/`confirm`; `Session.agentOutcomeToResult` wraps it as `{ok:true, data:{speakAndPause}}` (`session.ts:677-681`); `runToolLoop` speaks it verbatim and returns `paused` (`toolLoop.ts:165-170`). The runner stays alive in `Session.activeAgent`.
10. Next voice turn: `runTurn` sees `activeAgent.waiting` (`session.ts:449`) and resumes: confirm -> `resumeWithConfirmation(classifyConfirmation(...) === "yes")` (unclear counts as no), ask -> `resumeWithAnswer(transcript)`. A fresh assistant/tool pair for `pc_task` is minted in history (`:456-462`). If it pauses again, the turn ends; unverified writes get a deterministic failure message. Other completed tasks continue to the model.
11. Progress: `onStatus` -> `agent_status` -> main `handleAgentStatus` (`agentHost.ts:106-136`) -> reuses the automation panel IPC (`conversation:automationStart|Step|Stop`). `waiting` hides the panel so the hotkey means "answer", not "stop".
12. End: `done`/`failed`/`cancelled` clear `activeAgent`; summaries are control-char-stripped and cut to 400 chars before re-entering the main context (`session.ts:686-689`).

## Device side (`agentHost.handleAgentRequest`, `agentHost.ts:96-104`)
- `observe` -> `desktop.observe` (platform, windows, home folders note). `act` -> `act()` (`:27-69`). `verify` -> file exists / contains / window title (`:71-94`).
- `act()` re-checks regardless of the server: refuse typing into secret-named fields; `type_text`/`hotkey` require a `window` arg; fail closed if the active window can't be read; refuse terminals (`guards.ts:6-11`) and system permission/password dialogs (`:31-36`); risky shortcut without `confirmed` returns `needsConfirmation` (`:53-58`).
- Skills (`skills.ts:28`): all paths via `resolveUserPath` (home only, no dotfiles, no AppData/Startup, symlinks resolved, `paths.ts:14-37`); no executable/script file types created or opened (`guards.ts:80-89`); `overwrite`, `file_delete` (to Trash), `clipboard_read`, disruptive `system_setting` demand `confirmed`.
- UI actions: click by element id/name from the last snapshot; risky label -> confirmation (`ui.ts:137-146`); keyboard typing requires exactly one active window matching the intended title (`ui.ts:227-241`).
- Web, extension connected: the user's own browser and sign-ins (`browser/extensionBrowser.ts`, `browserLink/`, `src/extension/`). Karvix reuses its own tab, `this_tab`/`new_tab` on request. After a page has been read, another site needs a yes before it is typed into or opened with data in its address.
- Web, no extension: asks once per task, then a dedicated Chrome/Edge/Brave profile under `<userData>/browser-profile` (`browser/browser.ts:49-50`), http(s) only (`guards.ts:66-75`), secret fields never filled, risky labels confirmed.
- Dedicated-browser open reports an HTTP 4xx or 5xx outcome as a failure and still returns the page observation. Scroll checks the resulting viewport after a bounded settle interval. Back verifies a changed history entry. Everyday Chrome shortcuts report key delivery and still need live verification of the resulting page state.
- Conversation Stop prevents new scripted browser work or a late scripted reply. Cancelling a paused PC task clears its pending confirmation, so a later yes cannot resume it. Only the voice turn holding the per-user lock owns the turn's timer and cancellation flag.
- Screen look needs `args.consented` set by the server (`screen.ts:22-23`); screenshots go to a third-party vision model.

## Message / data shapes
`agent_request{taskId,requestId,kind,action?,expect?}`, `agent_response{taskId,requestId,result}`, `agent_status{state,goal?,text?,ok?}`, `agent_cancel`; `AgentAction`, `ActionResult{ok,message,data?,needsConfirmation?,observation?}`, `Observation`, `Expectation`, `AgentOutcome` (`done|failed|ask|confirm|cancelled`). Timeouts per request: observe 15 s, act 90 s, verify 15 s (`wsDevice.ts:10`); responses zod-validated (`:12-30`).

## BYOK planner providers
The fixed providers are `openai anthropic google openrouter together mistral deepseek groq`. Both adapters reject redirects. Settings loads the list and current model via GET and saves via PUT at `/auth/me/planner-model`. The server encrypts the key and returns only metadata. Changing providers clears unsaved credentials. A saved selection uses that provider for beta PC planning only. Provider errors do not trigger a switch. Transcription and general chat still use Groq and retain their separate quota. Reset clears the PC selection and restores default planning.

## Verified file changes

The desktop keeps readback bytes local. It compares the exact bytes starting at the prior end for append, including any inserted newline, or from offset zero for create and replacement. It checks final size, identity and timestamps. A single positive flag travels on the existing action reply. The server matches task and request IDs. An old desktop may already have made a change before returning a reply without this flag. Update the desktop first and check the file before retrying.

A successful readback is evidence about that write at check time. It does not prove crash durability, completion of an entire goal or the absence of edits made later. The check does not roll back partial writes. Run `agent/eval/verified-write.js` with both packages built and a fixture environment as recorded in the evidence log.

### Write preview (V4b, client feature `write_preview`)

Announced by the desktop with the PC agent beta. When present, the server marks `file_write` requests `writePreview: true`; the device answers a create/append with `needsConfirmation` kind `create`/`append` plus `preview {bytes, excerpt, existingBytes?}` (excerpt redacted and capped on the device). The runner pauses with a server-authored question in the user's language (`server/src/agent/writePreviewPrompts.ts`: target, size, excerpt re-capped to 160 characters, withheld if it looks like a secret). Only an exact yes resumes (the V4a decline path is unchanged); the confirmed call repeats the same task, path, content and mode, and the device writes only if its snapshot still holds. The excerpt is not kept in runner state or shown to the planner; it exists only in the spoken question (which is stored like any assistant reply). Without the feature, or against an older server, create/append behave as before (`unverified_write` on a challenge).

For supported standalone English append requests to desktop `.txt` files, the transcript constrains the planner to append and file inspection. A recognized destination-only correction during the first live append preview ends the original task. The server carries the original bytes into a fresh task for the corrected filename and requires another device preview and a later exact yes. The restarted task uses the existing write ledger and requires PC and write-preview capabilities.

## Failure modes
If act or optional verify rejects, the runner ends the task and asks the user to check the result before repeating it. A cancellation wins over that failure. Explicit negative replies for file writes end the task. Other ordinary failures can still go to the planner. Socket closure cancels and aborts pending requests. Groq rejects a malformed generation -> `recoverRejectedGeneration` treats a summary-bearing JSON as `done` (`planner.ts:80-107`). Free Groq key caps (8K tokens/min, ~200K/day) throttle long tasks: keep action schemas small.

Browser actions stay on the tab selected for the current task. If that tab closes during an action or while the user is deciding on approval, the desktop reports `browser_closed`. The server stops the task and asks the user to check the outcome. A new browser task can select or open a tab.

## Invariants not to break
Never type into terminals or permission/password dialogs; never type passwords/payment data; keystrokes only when exactly one window has the keyboard and it is the intended one; risky clicks/deletes/overwrites need a spoken yes (server gate + device re-check); page/screen/file text is untrusted; the model's own risk judgement is never trusted; vision click stays off until measured reliable; screenshots never captured with secrets visible during tests.

## Where to change what
New action: `actions.ts` (schema + `AGENT_ACTION_NAMES` + mapping), `runner.ts` `describe`, `safety.ts` if risky, `agent/src/main/agent/skills.ts` or `agentHost.ts`/`desktop.ts`, device re-check, tests. Budgets: `AGENT_LIMITS` (`runner.ts:12`). Cap: `PC_TASK_DAILY_CAP`.

## Tests
`server/src/agent/agent.test.ts` (runner, gate, planner recovery, consent, exfiltration), `providers.test.ts`, `plannerSelection.test.ts`, `pcTaskCap.test.ts`, `toolLoop.test.ts`. Device: `agent/test/guards.test.js`, `browser.test.js` (mock shop), `uia-smoke.ps1` (CI, Windows UIA helper is otherwise untested). Eval: `agent/eval/` (spends Groq quota).

## Capabilities and eval (moved from AGENTS.md)

- **Capabilities (one planner, one function call per step):** `file` (home-only), `open_app`/`open_url`, `clipboard`, `system` (volume/brightness/dark mode/Wi-Fi/Bluetooth/lock), `web` (Playwright on a dedicated Chrome profile, `agent/src/main/agent/browser/`), UI actions via accessibility (`click`/`set_text`/`close_window`/`focus_window`; Linux AT-SPI + Windows UIA), `type_text`/`hotkey` (X11 xdotool, Wayland RemoteDesktop portal in `a11y/portal*.{ts,py}`, Windows SendKeys), `screen look` (vision, consent once per task). Vision *clicking* is OFF (`VISION_CLICK_ENABLED`): measured unreliable. Users may pick their own model in Settings (`server/src/agent/providers.ts`, allowlisted hosts, no automatic fallback).
- **Server** `server/src/agent/`: `actions.ts` (keep schemas small: every planner call re-sends them; the shared free Groq key is ~8K tokens/min, ~200K/day), `planner.ts`, `runner.ts`, `safety.ts` (deterministic gate), `wsDevice.ts`. `pc_task` is offered only to clients whose `client_hello` includes `pc_agent`; others keep `computer_use_task`. Daily cap `PC_TASK_DAILY_CAP` (BYOK exempt).
- **Desktop** `agent/src/main/agent/`: `agentHost.ts`, `skills.ts`, `desktop.ts`, `ui.ts` + `a11y/` (`atspi_helper.py` is copied to `dist/` by `scripts/copy-assets.js`), `guards.ts`. `a11y/uia_helper.ps1` is UNTESTED on real Windows (CI smoke test `agent/test/uia-smoke.ps1`).
- **Eval** (real planner and skills in a sandbox home inside Electron; spends the Groq key from `server/.env`, about 60-100K of the ~200K/day tokens, so don't run it twice a day on the production key):
  ```bash
  cd agent && npm run build && (cd ../server && npm run build)
  node_modules/electron/dist/electron --no-sandbox eval/run-eval.js [taskId ...]
  EVAL_MODEL=openai/gpt-oss-20b node_modules/electron/dist/electron --no-sandbox eval/run-eval.js   # separate quota
  ```
  `--trace` prints each step, `--ui` runs the real-GUI tasks on your screen. Tasks: `agent/eval/tasks.js`; results: `agent/eval/last-results.json` (gitignored). `agent/eval/e2e-voice.js` is the real voice-pipeline test (needs a local server).
