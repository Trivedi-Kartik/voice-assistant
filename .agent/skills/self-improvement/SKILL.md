---
name: self-improvement
description: Record and learn from your own mistakes in this repo. Use at the start of a task (read the log), and whenever a check fails, a claim turns out wrong, a review finds a defect your work let through, or the user corrects you.
---

# Self-improvement

`docs/improvement.md` is the record of where earlier work went wrong and the rule each mistake produced. Read it before starting a task in an area it covers.

## When to add an entry
- A test, grep, review agent or the user shows that something you said or did was wrong.
- You reported a result (tests pass, docs verified, bug fixed) and it later turned out false.
- You found a broken check or script (a test script that never ran, a mock that hid a case).
- You were corrected on how to work. Record the rule, not just the event.

## How to write it
Use the format at the top of `docs/improvement.md`: what happened (factual), how it was caught, the root cause, and the **concrete rule or check** that prevents a repeat, with the file where it now lives. A rule that only lives in the entry does not count; put it in a skill, a test, `AGENTS.md` or a script.

## Rules
- Prefer an executable check (a test, a script, a grep in `verify`) over a sentence asking people to remember.
- When you find an open defect you will not fix now, add it under "Open findings" with its source.
- Never blame another person or agent in an entry; state what you did and what you missed.
