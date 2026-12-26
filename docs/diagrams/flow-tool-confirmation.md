# Flow: confirmation-gated tool (close_app)

A tool with a `confirmationPrompt` never runs in the turn where the model asks for it. The server answers the call with a placeholder, speaks a deterministic question and ends the turn. The next voice turn decides: a yes-keyword match mints a fresh tool call and dispatches it; anything else (no, unclear) is treated as a normal new utterance and nothing runs. `close_app` is the example: `riskLevel` medium, with a spoken prompt in all languages. The gate is server-side keyword matching, not an LLM judgement.

## Decision flowchart

```mermaid
flowchart TD
  A["Model returns tool_call for close_app"] --> B{"Tool has a confirmationPrompt?"}
  B -- "No (e.g. open_app)" --> C["Dispatch to device now (tool_call over WS)"]
  B -- "Yes (close_app)" --> D["Do not dispatch. Push placeholder tool message (waitingForConfirmation)"]
  D --> E["Store pendingConfirmation in Session (first gated call only)"]
  E --> F["Speak deterministic prompt for this language (no LLM call)"]
  F --> G["Loop returns paused. Turn ends. Session keeps pendingConfirmation in memory"]
  G --> H["Next voice turn: transcript arrives"]
  H --> I["pendingConfirmation is cleared, then classifyConfirmation runs"]
  I --> J{"Result of classifyConfirmation"}
  J -- "yes (exact or prefix keyword match)" --> K["Mint new assistant tool_calls and tool pair with fresh uuid"]
  K --> L["Dispatch close_app to device (or server tool or automation)"]
  L --> M["Push tool result, continue into memory and runToolLoop so model reports outcome"]
  J -- "no" --> N["Nothing runs. Transcript handled as a normal user utterance"]
  J -- "unclear" --> N
  G -. "Socket closes first" .-> O["pendingConfirmation lost (in-memory). Stale yes is just a new utterance"]
```

## Sequence: two voice turns

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant M as Desktop main (agent/src/main)
  participant S as Server Session
  participant L as Groq LLM (runToolLoop)
  participant D as Device close_app (agent/src/main/tools/closeApp)

  U->>S: Turn 1 audio: close Chrome (via main, audio_end)
  S->>L: Chat completion with tool schemas
  L-->>S: tool_call close_app args app Chrome
  S->>S: CONFIRMATION_PROMPTS has close_app, so no dispatch
  S->>S: Push tool message waitingForConfirmation, store pendingConfirmation
  S-->>M: assistant_text prompt, asking to confirm closing Chrome
  Note over S: Turn 1 ends with paused outcome (no LLM call for the question)
  U->>S: Turn 2 audio: yes
  S->>S: Clear pendingConfirmation, classify transcript yes
  S->>S: Mint new assistant tool_calls and tool pair with fresh uuid
  S-->>M: tool_call close_app (WS, 12 s server timer)
  M->>D: execute close_app (whitelisted app only)
  D-->>M: ToolResult ok or refusal message
  M-->>S: tool_result (WS)
  S->>S: Record ToolInvocation result, push tool message
  S->>L: runToolLoop continues so model can report the outcome
  L-->>S: final assistant text
  S-->>M: assistant_text outcome
  Note over S: A "no" in turn 2 would instead push the transcript as a normal user message and dispatch nothing
```

## Notes

- **Only the first gated call in a batch is resumable.** Later gated calls in the same batch are never run.
- **Placeholder, not a dangling call.** Each gated call is answered with a `tool` message, so the history stays valid for Groq.
- **Fresh call id on yes.** The confirmed call uses a new uuid, not the original id (a shipped bug, per the comment at `server/src/ws/session.ts`).
- **Classifier.** `classifyConfirmation` in `server/src/i18n/confirmation.ts` lowercases, strips trailing `.!?,`, and matches exact words or a leading word followed by a space. "no" is checked after "yes"; a phrase matching both is classified as yes. Unverified: the effect of that ordering on ambiguous phrases beyond the keyword lists.
- **Other gated flows.** The same pause mechanism is used by `pc_task` (`activeAgent.waiting`) and by the legacy `computer_use_task` step confirmation. Those are shown in `flow-pc-task.md` and `docs/flows/computer-use-automation.md`.
- **Unverified in this pass:** the exact `close_app` whitelist and the device-side refusal list (`agent/src/main/tools/closeApp*`), which were not read.

## Source of truth

- `server/src/tools/toolDefinitions.ts` (`close_app` definition, `riskLevel` medium, English `confirmationPrompt`)
- `server/src/i18n/confirmationPrompts.ts` (7 other languages)
- `server/src/toolLoop.ts` (placeholder, `pendingConfirmation`, `paused` outcome)
- `server/src/ws/session.ts` (`runTurn` pending-confirmation branch, `dispatchToolCall`, timeouts, `pendingConfirmation` reset on disconnect)
- `server/src/i18n/confirmation.ts` (`classifyConfirmation`, YES and NO word lists)
- `agent/src/main/tools/index.ts` (device dispatch and 10 s timeout)
- `agent/src/main/tools/` (`closeApp` implementation, not read in detail)

Validation: read-only (flowchart and sequenceDiagram blocks checked by reading: type keywords, quoted labels, balanced `alt`/`end` absence, one `Note` per path). Not parser-validated in this pass.
