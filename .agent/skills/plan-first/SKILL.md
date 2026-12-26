---
name: plan-first
description: Plan before implementing anything that changes behaviour, a contract, data, security, or more than one file. Use at the start of every implementation task, before the first edit. Produces docs/plans/YYYY-MM-DD-<slug>.md with at least two options.
---

# Plan first

Do not edit code for a behaviour, contract, data, security or multi-file change until its plan file exists in `docs/plans/`. Use the template in `docs/plans/README.md`.

## Steps
1. **Restate the goal** in one or two sentences, and why it matters now.
2. **Check the facts in the code**, not in the docs. Record each check as `path:line` plus the command used. Mark unchecked things **unverified**. If a sub-agent or another doc reported the issue, check it yourself first.
3. **List every case**: the normal path, empty and malformed input, concurrency, old clients, other users or tenants, failure of each external call, and rollback.
4. **Write at least two options.** For each: what it does, what it costs (lines, migration, API calls, user-visible change), what it breaks, what it leaves undone. Pick the cheapest one that is correct, and say why the others lose. If the choice is a product decision, mark it as an open question instead of choosing.
5. **Write the verification before the change**: which tests come first, the layer of each test, what failure each shows before the fix, and the mutation check for safety code.
6. **Re-read the plan** and check it against the cases. Only then start the first edit.
7. If the plan turns out wrong mid-way, update the plan file first, then continue. Log the miss in `docs/improvement.md`.

Trivial edits (typos, a comment that is already true, a rename with no behaviour change) do not need a plan. Say in one line why none is needed.
