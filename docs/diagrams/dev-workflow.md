# Development workflow

This is the flow we want every change in this repo to follow. Karvix is production software with real users, two independent npm packages (`server/`, `agent/`) and a hand-mirrored contract between them, so the order matters: read the docs first, decide which kind of change it is (tool, language, database, WebSocket message or plain code), write the failing test before the fix, verify, record evidence and only then review and commit. The diagram shows decision points; the named skills and agents do the detailed work.

```mermaid
flowchart TD
  S(["Start: a change is requested"]) --> R1["1. Read docs: AGENTS.md, docs/CODEBASE_MAP.md, docs/flows/*.md for the area, the folder README.md"]
  R1 --> R2["Check docs/CHANGELOG.md and 'Real bug' comments near the code you will touch"]
  R2 --> K{"2. What kind of change?"}
  K -- "New or changed tool, its args, risk or confirmation" --> SK1["Use skill add-tool (contracts, definition, 8-language prompts, agent impl, registry, capability, tests)"]
  K -- "New or changed language" --> SK2["Use skill add-language (server and agent touch points, dictionaries, yes or no words)"]
  K -- "Prisma schema or data model change" --> DB{"Is it a DB change (schema.prisma edited)?"}
  DB -- "Yes" --> SK3["Use skill db-migration. Never migrate dev or reset against server/.env. Throwaway pgvector container only. Production does not auto-migrate"]
  DB -- "No" --> PLAIN
  K -- "WebSocket message or protocol type" --> PRO["Change both protocol files and the zod schema together (see docs/flows/adding-things-checklist.md)"]
  K -- "Plain code, bug fix, UI, docs only" --> PLAIN["Proceed without a special skill"]
  SK1 --> T
  SK2 --> T
  SK3 --> T
  PRO --> T
  PLAIN --> T
  T["3. Write the failing test first, at the lowest layer that proves it (unit, then integration or protocol e2e if it crosses WS or desktop)"] --> T1{"Test fails for the right reason?"}
  T1 -- "No" --> T
  T1 -- "Yes" --> I["4. Implement the smallest change that makes it pass. Keep the hand-mirrored contracts in step"]
  I --> V["5. Run npm run verify in each package touched (server and agent). Typecheck plus tests"]
  V --> V1{"Green?"}
  V1 -- "No" --> I
  V1 -- "Yes" --> SAFE{"Safety code touched (tools, confirmations, identity, desktop OS access)?"}
  SAFE -- "Yes" --> MUT["Mutation check: break the guard in a scratch copy, confirm a test fails, restore, diff to prove exact restore"]
  MUT --> E
  SAFE -- "No" --> E
  E["6. Manual or e2e check where possible (real mic, real OS dialog, live Groq). Eval and voice e2e spend quota: a human runs them, record as manual"]
  E --> D["7. Update docs in the same change: log-change (CHANGELOG), folder-readme for changed folders, docs/flows, docs/diagrams for the depicted code"]
  D --> EV["8. Record evidence in docs/testing/EVIDENCE.md (newest first): date, change, exact command, result, what was NOT tested"]
  EV --> RV{"9. Review agents needed?"}
  RV -- "Tools, confirmations, identity, desktop execution" --> A1["tool-safety-reviewer"]
  RV -- "Tool names, protocol, languages" --> A2["contract-sync-checker"]
  RV -- "Prisma schema or migration.sql" --> A3["migration-reviewer"]
  RV -- "None of the above" --> C
  A1 --> FIX{"Findings?"}
  A2 --> FIX
  A3 --> FIX
  FIX -- "Yes" --> I
  FIX -- "No" --> C
  C["10. Commit with the correct author and no co-author trailer unless the user's own rules say otherwise. Push only when asked. Never force-push"] --> Z(["Done: report what ran, what passed, what was skipped"])
```

## Notes

- **Decision points that change the path:** database change (skill `db-migration`, the only path to production schema), tool (skill `add-tool`, safety review), language (skill `add-language`), WebSocket protocol (contract review).
- **Test layers.** `npm run verify` is defined in both `server/package.json` and `agent/package.json` (typecheck then tests). `server/src/ws/server.e2e.test.ts`, named in the testing skill, is not present in the repo as of this writing; a protocol e2e layer therefore does not exist yet. The desktop has `agent/test/` (node:test suites).
- **Hard rules.** Tests never read `.env` files, never call production Postgres, Redis or Groq, and never print secrets. Never weaken a failing test to get green.
- **Evidence log.** `docs/testing/EVIDENCE.md` and `docs/testing/README.md` exist. Step 8 appends to the log; it does not replace earlier entries.
- **Docs-only changes** skip steps 3 to 6 but still run step 7 and the link check by reading.
- **Scope of reviewers.** The review agents are read-only; a finding returns to step 4.
- **Not automated in this diagram.** Real mic capture, real OS dialogs and live Groq are manual checks (step 6), recorded as manual.

## Source of truth

- `AGENTS.md` (documentation map, safety reminders, skill and agent list)
- `docs/CODEBASE_MAP.md` (folder index, flow index, hand-duplicated contracts)
- `docs/flows/adding-things-checklist.md`
- `docs/CHANGELOG.md` (what is logged for a change)
- `docs/testing/README.md`, `docs/testing/EVIDENCE.md`
- `server/package.json` and `agent/package.json` (`verify` script)
- `agent/test/` (desktop tests)
- `.agent/skills/` (add-tool, add-language, db-migration, folder-readme, log-change, verify-integrations, release-desktop, testing-evidence) as linked from `.claude/skills`
- `.claude/agents/` (contract-sync-checker, tool-safety-reviewer, migration-reviewer)

Validation: read-only (flowchart block checked by reading: `flowchart` keyword, quoted labels, every decision node has labelled exits, no unclosed quotes). Not parser-validated in this pass.
