# Plans

Start with the [implementation tracker](../IMPLEMENTATION_TRACKER.md) for current status and the [desktop assistant plan](2026-12-19-karvix-desktop-assistant.md) for product direction.

Every implementation starts with a plan file in this folder, written before any code is changed. One file per task: `docs/plans/YYYY-MM-DD-<slug>.md`.

## Why
A first idea is often the one that fits the code least. A plan forces three things: every case is listed before the code is touched, at least two real alternatives are compared, and the verification is decided up front.

## Template (keep the headings)

```markdown
# Plan: <task>  (YYYY-MM-DD)

## Goal
One or two sentences: what changes for the user or the system, and why now.

## Facts checked
What was read in the code (file:line), with the command or grep used. Mark anything not checked as **unverified**.

## Cases
Every case the change must handle, including failure, concurrency, old clients, empty input, and other tenants. One line each.

## Options (at least 2, usually 3)
For each option: what it does, what it costs (lines, risk, migration, cost in API calls), what it breaks, and what it leaves undone.

## Decision
The option chosen, why it beats the others, and what is deliberately NOT done (and why).

## Changes
Files and what changes in each. Contract changes listed on both sides (server ↔ agent).

## Verification
- Tests written first (name, layer, the failure they show before the change)
- Commands to run (`npm run verify` per package)
- Mutation check for safety code
- Manual checks, and what would count as evidence

## Risks and open questions
Anything that needs a human decision (mark those explicitly; do not guess them).
```

## Rules
- A plan must list at least two options. If only one is possible, say why in "Options".
- Re-read the plan before finishing; tick each Change and Verification item, and note what was not done.
- If the plan turns out wrong during implementation, update the plan file first, then continue. Log the miss in `docs/improvement.md`.
- Trivial one-line edits (typo, comment) do not need a plan; anything that changes behaviour, a contract, data, or security does.
