# Diagrams

Mermaid diagrams of the Karvix system, its data model, its key flows and the development workflow. Each diagram is derived from the code and schema, not from design intent. Where something could not be confirmed in code, the diagram says so in its notes as "unverified".

## Index

| File | Shows |
|---|---|
| [system-design.md](system-design.md) | Clients, server, external services and the trust boundaries |
| [er-diagram.md](er-diagram.md) | Every Prisma model, its key fields, relations and indexes |
| [flow-voice-turn.md](flow-voice-turn.md) | One voice turn from microphone to spoken reply |
| [flow-tool-confirmation.md](flow-tool-confirmation.md) | A confirmation-gated tool (`close_app`) across two voice turns |
| [flow-auth.md](flow-auth.md) | Signup, login, refresh rotation, reuse detection, WS ticket and session binding |
| [flow-pc-task.md](flow-pc-task.md) | The `pc_task` planner, safety gate, device loop and pauses |
| [dev-workflow.md](dev-workflow.md) | The development flow developers should follow in this repo |
| [code-architecture.md](code-architecture.md) | Folder-level import dependencies in `server/src` and `agent/src/main` |

## How to view

- **GitHub:** the ```` ```mermaid ```` blocks render automatically in the web view of any `.md` file.
- **VS Code:** install the "Markdown Preview Mermaid Support" extension, then open the preview (Ctrl+Shift+V).
- **Other:** paste a single diagram block into the [Mermaid Live Editor](https://mermaid.live).

## Rule: keep diagrams in step with the code

When the code a diagram depicts changes, update the diagram in the same change. Examples:

- A new Prisma model, relation or index: update `er-diagram.md`.
- A new WS message, or a change to the turn pipeline: update `flow-voice-turn.md`.
- A change to tool confirmation, risk or the yes/no gate: update `flow-tool-confirmation.md`.
- A change to refresh rotation, tickets or session binding: update `flow-auth.md`.
- A change to the PC agent planner, gate, budgets or device requests: update `flow-pc-task.md`.
- A new package-level import or a moved folder: update `code-architecture.md`.
- A new trust boundary or external service: update `system-design.md`.
- A change to the required workflow or its gates: update `dev-workflow.md`.

Each diagram file ends with a "Source of truth" list. If you change a file on that list, check the diagram against it. The `log-change` skill covers the wider docs update.

## Validation

Mermaid syntax is checked by reading (balanced brackets and quotes, valid diagram type keyword). Where a parser was run offline, the validation note in each file's "Source of truth" section records it.
