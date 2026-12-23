---
name: testing-evidence
description: Prove a change works before saying it is done. Use at the end of every feature, bug fix, refactor or safety change, and whenever asked to test, verify, or show evidence. Covers which test layer to write, the verify commands, mutation checks, and the evidence log.
---

# Testing and evidence

Never say something is implemented, fixed or working until this checklist is done. The full standard is `docs/testing/README.md`; this is the working checklist.

1. **Write the failing test first.** Put it at the lowest layer that proves the behaviour. Crossing the WebSocket or desktop boundary also needs the protocol e2e test (`server/src/ws/server.e2e.test.ts`) or a desktop test (`agent/test/`). Run it and confirm it fails for the right reason.
2. **Implement** the smallest change that makes it pass.
3. **Run `npm run verify`** in every package you touched (`server/`, `agent/`). Copy the summary lines.
4. **Mutation-check safety code.** Break the guard on purpose in a scratch copy, confirm a test fails, restore, and `diff` to prove the restore is exact. Never leave a deliberate bug in the tree.
5. **Manual checks** for anything that cannot be automated (real mic, real OS dialog, real Groq). Say exactly what you did and saw. Do not claim a test you did not run.
6. **Run the matching review agent**: `tool-safety-reviewer` (tools, confirmations, identity, anything that runs on the desktop), `contract-sync-checker` (tool names, protocol, languages), `migration-reviewer` (Prisma schema changes).
7. **Append to `docs/testing/EVIDENCE.md`** (newest first): date, change, exact command, result, and what was NOT tested.
8. **Report honestly.** Say how many tests ran and passed, which layers were skipped, and why. "Typecheck passes" is not "the feature works".

## Hard rules
- Tests never read `.env`, never call production Postgres, Redis or Groq, never print secrets.
- Never weaken or delete a failing test to get green. Fix the code, or record the test as wrong with the reason.
- The desktop eval (`agent/eval/run-eval.js`) and voice e2e spend real quota and need a human to run them. Record them as manual, never as automated.
