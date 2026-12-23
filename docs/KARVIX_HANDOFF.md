# Karvix handoff for a fresh Codex thread

Continue V4 acceptance using the current workspace and the project rules in `AGENTS.md`. Start with this brief, then read only the relevant tracker and evidence sections. The repo is shared with Claude Code. Preserve existing changes.

## Where to resume

- V1 through V3 are locally complete. V4 is implemented and acceptance is open. V5 saves and reuses routines after V4 acceptance.
- The full hosted matrix after the append and preview fixes passed 14 of 24 at seeds 42 and 43. Both spoken declines passed. Daily seed 42 hit a case-only filename conflict and a hosted transcription timeout. Daily seed 43 heard the initial approval as `Yaso.`, leaving dependent note cases without an existing file.
- Chrome closure has real headless Chrome and WebSocket fixture coverage, including an approval that arrives after a newer browser task. The packaged Linux fixture passed 43 of 43. After the checkout tab closed, approval left the order count at zero, then approval on a fresh checkout placed one order. Recognizer and planner were scripted. The live voice path still needs an interruption trial.
- Focused hosted runs passed correction 1/1, Daily seed 42 5/5 and independently staged combined seed 43. Use the full matrix failures to investigate exact filename and approval recognition. Keep dependent cases distinct from independent failures. Human microphone and Windows acceptance remain open.
- The prior command inherited `KARVIX_TEST_GROQ_API_KEY` from the launch process. Keep credential values private, leave repository environment files unread, and use disposable databases.
- Do not present fixture passes as acceptance. Keep the user’s overall report and conditional download on hold until requested.

## Keep usage focused

Batch related reads and tests. Let a long run finish or check it when results can change the next decision. Delegate bounded, independent tasks when useful and collect a short verdict. Keep detailed output in local logs and write the result into the tracker and evidence. If conversation context becomes large again, make the next handoff from those records.

[Tracker](IMPLEMENTATION_TRACKER.md) · [Testing evidence](testing/EVIDENCE.md) · [Daily-use acceptance](testing/DAILY_USE.md)
