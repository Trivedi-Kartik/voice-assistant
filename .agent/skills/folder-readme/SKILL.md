---
name: folder-readme
description: Write or update the README.md inside a source folder (server/src/*, agent/src/main/*, renderer, shared, prisma). Use when adding a folder, adding or removing a file in a folder, changing a folder's responsibility or invariants, or when a folder README is missing or stale.
---

# Folder READMEs

Every source folder that has real logic gets a `README.md` so a developer or agent can understand it before editing. The folder README answers "what is here, who calls it, what must not break". The end-to-end sequence lives in `docs/flows/`, not here.

## Template (keep this order, skip empty sections)

```markdown
# <folder path>

**Purpose.** 1-3 sentences. What this folder owns and what it does not own.

## Files
| File | Responsibility |
|---|---|
| `thing.ts` | one line |

## How it fits
Who calls this folder, what it calls, and the flow doc that traces it: `docs/flows/<name>.md`.

## Invariants & gotchas
Security rules, "Real bug, caught by…" comments worth knowing, platform splits, things that fail silently.

## When you change X, also change Y
Hand-duplicated contracts (`agent/src/shared/toolContract.ts` ↔ `server/src/tools/toolNames.ts`, etc.), translations, tests, docs.

## Tests
Which `*.test.ts` cover this folder and how to run them.
```

## Rules
- Derive every claim from the code you just read. Mark anything you could not confirm as **unverified**.
- Link code as `path:line` only where you checked the line.
- Describe responsibilities, not history. History goes in `docs/CHANGELOG.md`.
- Do not copy whole docs from `docs/`. Link to them.
- Never write secrets, env values or connection strings. Env var names are fine.
- Keep it 25-120 lines. If it is longer, the folder is probably doing two jobs.

## When to update
- A file is added, removed or changes its responsibility → update the **Files** table in that folder's README.
- An invariant or contract changes → update **Invariants** and **When you change X**.
- The end-to-end sequence changes → update the matching `docs/flows/*.md` too.
- Create a README when a folder gains its first non-trivial file.
