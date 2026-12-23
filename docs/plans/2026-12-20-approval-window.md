# Plan: Expiring spoken approvals (2026-12-20)

## Goal
Prevent an unrelated later yes from authorizing an abandoned action. This takes the expiry item from the desktop roadmap's safeguards phase after the Stop findings.

## Facts checked
`sed -n '500,599p;647,665p' server/src/ws/session.ts` shows three reply paths and one shared prompt output. `sed -n '114,146p' server/src/agent/runner.ts` shows a PC confirmation resumes directly. `sed -n '257,267p' server/src/ws/session.ts` shows resume can change conversation. None of these checks the age or original language of an approval.

## Cases
Normal approval, exact cutoff, delayed recognition, retry after silence, changed conversation or language, independent connections, Stop, disconnect, PC screen consent versus a free-form question, legacy risky steps, double yes, late model response, and slow saves. Preserve old clients. No new wire fields. Never replay expired actions through the model.

## Options
1. Check at the next turn only. About 35 lines and no new calls. Leaves paused screen panels open indefinitely.
2. Schedule expiry when the prompt is delivered and check elapsed time again at decision time. About 80 lines plus localized text, no migration or provider calls. Requires cleanup on every exit.

## Decision
Choose 2. Start with a 60 second window as a provisional usability choice. Close an idle task silently. Explain a late affirmative reply locally and allow unrelated new instructions. Do not time out ordinary questions. The deadline governs acceptance, not completion of an already approved action. Rollback restores unlimited waits.

## Changes
Session owns one approval per socket and tracks time and context. Release pending runners on expiry. Reuse existing end events and eight message dictionaries.

## Verification
First fail session tests for expired automation and PC consent, late yes, context change and slow recognition. Check fresh approval, unrelated requests and ordinary questions. Run socket tests, server verify and a scratch deadline mutation. Review the safety boundary. Live voice timing remains unverified.

## Review refinement
Resume can race a model response before a prompt exists. Cancel the old turn when changing conversations and ensure the old response cannot install a gate. Retain only the old language and a bounded close-app label for one stale answer so a targeted yes is also intercepted. Reproduce both failures before editing.
