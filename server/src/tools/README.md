# server/src/tools

**Purpose:** The server's canonical tool registry: what the LLM may call, who executes each tool, and which ones need a spoken confirmation. `schemas.ts` derives the Groq function schemas and confirmation map from `toolDefinitions.ts`.

## Files

| File | Responsibility |
|---|---|
| `toolDefinitions.ts` | `TOOL_DEFINITIONS`: 12 entries with `id`, `description`, `inputSchema`, `kind` (`client` / `server` / `automation` / `agent`), `riskLevel` (`low` / `medium` / `high` / `critical`), `permissions` tags, optional `confirmationPrompt`, reserved `verify` (unused) |
| `schemas.ts` | Derived exports: `GROQ_TOOL_SCHEMAS` (kind `client`), `SERVER_TOOL_SCHEMAS` / `SERVER_TOOL_NAMES`, `AUTOMATION_TOOL_SCHEMAS`, `AGENT_TOOL_SCHEMAS` / `AGENT_TOOL_NAMES`, `PC_AGENT_FEATURE` (`"pc_agent"`), `CONFIRMATION_PROMPTS`, `toolSchemasForCapabilities()`. Runs `assertSchemasMatchContract()` at import time |
| `toolNames.ts` | `TOOL_NAMES`: the 9 client tool names, hand-duplicated from the agent contract |

Current tools: client `open_app`, `close_app`, `web_search`, `open_url`, `control_media`, `set_reminder`, `read_clipboard`, `take_screenshot_and_describe`, `add_custom_app`; server `remember_preference`; automation `computer_use_task` (risk `high`); agent `pc_task` (risk `low`, its own gates live in `../agent/safety.ts`).

## How it fits

- `../toolLoop.ts` builds the per-turn tool list: client tools filtered by the device's `Device.capabilities`, always `remember_preference`, plus `pc_task` for clients that announced `pc_agent` or `computer_use_task` for older ones. A call whose name is in `CONFIRMATION_PROMPTS` pauses the turn and speaks the prompt; the next voice turn resolves it (`ws/session.ts`).
- Execution: client tools run in the desktop app (`agent/src/main/tools/`, registry in `tools/index.ts`); server tools in `ws/session.ts` `handleServerTool`; `pc_task` and `computer_use_task` in `../agent/` and `../automation/`.
- Flow doc: [tool-execution-and-confirmation](../../../docs/flows/tool-execution-and-confirmation.md). Roadmap: Phase 2 in `../../../docs/IMPLEMENTATION_ROADMAP.md`.

## Invariants & gotchas

- **Names must match the agent exactly.** `assertSchemasMatchContract()` throws at server start if client schema names differ from `TOOL_NAMES`; the agent has its own boot assertion and registry check. The server never sees a raw command string, only these typed tools.
- **A tool is confirmation-gated iff it has a `confirmationPrompt`** (the test also requires every non-`low` tool to have one and every `low` tool not to). Today that is exactly 5: `close_app`, `read_clipboard`, `take_screenshot_and_describe`, `add_custom_app`, `computer_use_task`. The comment in `schemas.ts` says "iff riskLevel !== low" but the code keys on the prompt's presence.
- **Capabilities filter only client tools.** A device can only be offered tools it declared at login; `control_media` is Windows-only and absent from Linux capabilities.
- **Automation and agent tools are deliberately outside `TOOL_NAMES`** (they are not single round-trip registry tools), so they are exempt from the schema/contract symmetry check.
- `verify` is reserved for a later phase; a test asserts no tool implements it yet.
- Keep descriptions short: they are re-sent on every LLM call against a tight Groq token budget.

## When you change X, also change Y

Use skill `add-tool` for the full list. In short:

| Change | Also change |
|---|---|
| Add/rename a client tool | `toolNames.ts`, `../../../agent/src/shared/toolContract.ts`, a new file in `agent/src/main/tools/` + registry, `agent/src/main/deviceCapabilities.ts`, `toolDefinitions.test.ts` counts |
| Add/change a risk level or prompt | translated prompts in `../i18n/confirmationPrompts.ts` (7 languages), test expectations of exact prompt text |
| Tool args | the zod parse where it is handled (`ws/session.ts` for server tools) and the agent implementation |
| `pc_task` / agent actions | `../agent/actions.ts` (a separate, smaller schema list) |

## Tests

`toolDefinitions.test.ts` (12 unique ids, the 5 gated tools and their exact prompt text, kind split, derived exports match). `../toolLoop.test.ts` covers offering/gating behaviour. Run `npx vitest run src/tools` from `server/`.
