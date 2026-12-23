# Flow: PC agent task (pc_task)

`pc_task` runs a multi-step goal on the user's computer. The server owns the loop: each step, a planner call (one function call) picks one compact action, a deterministic gate (`safety.ts`) decides allow, confirm or block, and the desktop device executes it and reports back. The loop pauses for questions and for spoken yes/no answers, which resume on the next voice turn, and it ends on `done`, `fail`, budget exhaustion, cancel or disconnect. The device re-checks every risky action on its own side. Shown below is what the code does; items that were not verified are marked.

## Step loop and pauses

```mermaid
sequenceDiagram
  autonumber
  participant LLM as Main LLM (runToolLoop)
  participant SS as Session (startAgent, runTurn)
  participant RN as AgentRunner (server/src/agent/runner.ts)
  participant PL as Planner (Groq, or user BYOK provider)
  participant GT as Safety gate (safety.ts)
  participant DV as Device agentHost (agent/src/main/agent)
  actor U as User

  LLM->>SS: pc_task with goal (only if client sent pc_agent feature)
  SS->>SS: Goal 2 to 2000 chars, cancel previous task, select planner
  SS->>SS: checkAndConsumePcTask (default 5 per day, BYOK exempt)
  alt Cap reached
    SS-->>LLM: pc task limit message (no run)
  else Allowed
    SS->>RN: start (maxSteps 40, 10 min timeout)
    RN->>DV: agent_request observe (15 s timeout)
    DV-->>RN: observation (window, files note, platform)
    loop Each step until done, fail, budget, or cancel
      RN->>RN: Check cancelled, steps, elapsed time
      RN->>PL: one function call with compact action schemas
      PL-->>RN: action name and args, or prose (nudged once, then summary)
      alt done or fail
        RN-->>SS: outcome done or failed
      else ask_user
        RN-->>SS: outcome ask (question text)
        SS-->>U: spoken question, turn ends, runner stays alive
        U->>SS: next voice turn answers
        SS->>RN: resumeWithAnswer(transcript)
      else Concrete action
        RN->>GT: classify action (server gates, then safety)
        alt Block (typing into password or payment-named target)
          GT-->>RN: block, action refused, planner told
        else Confirm (delete, overwrite, risky click, risky shortcut, wifi or bluetooth off, lock)
          GT-->>RN: confirm, runner pauses before device
          RN-->>SS: outcome confirm (localized prompt)
          SS-->>U: spoken yes or no question
          U->>SS: next voice turn yes or no
          SS->>RN: resumeWithConfirmation(classify yes)
        else Allow
          GT-->>RN: allow
        end
        RN->>DV: agent_request act with action (90 s timeout)
        DV->>DV: Device re-check (terminals, system dialogs, secret fields, focus, risky shortcut)
        alt Device needs confirmation and action not yet confirmed
          DV-->>RN: needsConfirmation
          RN-->>SS: outcome confirm
        else Device result
          DV-->>RN: ActionResult ok or failure
          opt Action has expect
            RN->>DV: agent_request verify (15 s timeout)
            DV-->>RN: verify result (file exists, contains, window title)
          end
          RN->>RN: Count consecutive failures, keep recent observation only
        end
      end
    end
    RN-->>SS: outcome done, failed, or cancelled
    SS-->>LLM: summary (control chars stripped, 400 chars max) or speakAndPause
  end
  Note over RN: 4 consecutive failures end the task. Device silence on a request counts as a failed act
```

## Safety gate order (server side)

```mermaid
flowchart TD
  A["Planner action arrives"] --> B{"screen_click requested and VISION_CLICK_ENABLED off?"}
  B -- "Yes" --> X1["Refuse click, tell planner"]
  B -- "No" --> C{"Private data read this task (clipboard or file) and outbound action (web open, fill, press, click)?"}
  C -- "Yes, no yes from user yet" --> P1["Pause: one-time spoken yes"]
  C -- "No, or already approved" --> D{"Screen action and first use this task?"}
  D -- "Yes, no consent yet" --> P2["Pause: one-time consent (never approves a risky click)"]
  D -- "No, or consented" --> E["classifyAction (deterministic, never trusts model risk)"]
  E -- "block" --> X2["Refuse action (password or payment target typing)"]
  E -- "confirm" --> P3["Pause: spoken yes for this action, then confirmed flag set by runner only"]
  E -- "allow" --> G["Send to device"]
  P3 -- "yes" --> G
  P3 -- "no or unclear" --> X3["Action dropped, planner told it was declined"]
```

## Notes

- **Entry gating.** `pc_task` is offered only to clients whose `client_hello` includes `pc_agent`. Older clients keep `computer_use_task`. A model naming `pc_task` without the feature is refused (`server/src/toolLoop.ts`).
- **Budgets.** `AGENT_LIMITS`: 40 steps, 10 minutes, 4 consecutive failures, observation capped at 6000 chars. Device requests: observe 15 s, act 90 s, verify 15 s (`server/src/agent/wsDevice.ts`).
- **Planner choice.** The default is Groq with the user's or shared key. A user-chosen provider (openai, anthropic, google, openrouter, together, mistral, deepseek) is used only if set, and failures are reported, never silently retried on Groq. Fixed base URLs; no user-supplied URLs.
- **Cancel and disconnect.** `task_cancel` sets the runner's cancelled flag, which is checked each step. Socket close cancels the runner and aborts pending device requests. Whether an explicit cancel message is sent to the device was not verified in this pass.
- **Turn lock.** A running `pc_task` holds the per-user turn lock for its duration (budget 10 min). Unverified: lock behaviour when the task is paused across turns.
- **Vision clicking is off.** `VISION_CLICK_ENABLED` is off because it measured unreliable (`docs/PC_CONTROL_PLAN.md`).
- **Windows UI Automation is untested on real Windows** (`agent/src/main/agent/a11y/uia_helper.ps1`; CI smoke test `agent/test/uia-smoke.ps1`). Linux AT-SPI is the verified path in the repo docs.
- **Eval not run for this diagram.** The live planner eval (`agent/eval/run-eval.js`) spends the shared Groq quota and needs a human to run it. No eval result is claimed here.

## Source of truth

- `server/src/agent/runner.ts` (`AGENT_LIMITS`, loop, pause outcomes, failure counter, cancel)
- `server/src/agent/planner.ts`, `server/src/agent/actions.ts` (compact schemas, `toInternalAction`, `VISION_CLICK_ENABLED`)
- `server/src/agent/safety.ts` (`classifyAction`, block, confirm, allow)
- `server/src/agent/wsDevice.ts` (timeouts, zod validation of responses)
- `server/src/agent/providers.ts`, `server/src/agent/plannerSelection.ts` (provider allowlist, selection)
- `server/src/ws/session.ts` (`startAgent`, `agentOutcomeToResult`, pc_task resume branch in `runTurn`, `handleDisconnect`)
- `server/src/toolLoop.ts` (pc_agent gate, `speakAndPause` pause)
- `agent/src/main/agent/agentHost.ts` (request router, device re-checks)
- `agent/src/main/agent/guards.ts`, `agent/src/main/agent/skills.ts`, `agent/src/main/agent/desktop.ts`, `agent/src/main/agent/ui.ts`
- `docs/flows/pc-task-agent.md`, `docs/PC_CONTROL_PLAN.md`

Validation: read-only (sequenceDiagram and flowchart blocks checked by reading: `alt`/`else`/`opt`/`loop` closed, quoted labels). Not parser-validated in this pass.
