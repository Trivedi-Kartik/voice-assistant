# First daily-use trial

Use a practice note and a reminder that is safe to miss. Review the outcome after each attempt before trying the next one. Keep the rollout private until the owner has enough evidence to invite two or three testers.

| Try in your normal voice | Check independently |
|---|---|
| Ask Karvix to add a short line to a practice note. Correct the file name before approving. | The original stays unchanged. The new preview names the corrected file. The approved line appears once. |
| Ask for a note update and a reminder together. | Verify the line on disk and the reminder when it is due. Record whether Karvix reported each outcome accurately. |
| Say “No”, press Stop, or wait until a preview expires. | The pending change stays unapplied. A later “yes” cannot resurrect it. |
| Interrupt a response and ask a different question. | Karvix stops the earlier response and follows the new request. |
| Repeat a practice task using your usual language and microphone in a noisy room. | Record what Karvix heard and whether you needed to repeat or correct it. |

For each attempt, record the build and OS, intended result, transcript, confirmation shown or spoken, observed file or reminder state, and approximate time to first response. Redact personal text, paths, and account details.

Stop the trial if an unintended action executes, the wrong file changes, a write repeats unexpectedly, or a private detail appears. An uncertain save can already exist. Inspect the note or wait for the reminder before repeating it.

The [implementation tracker](../IMPLEMENTATION_TRACKER.md) records acceptance status. [Coverage](COVERAGE_MATRIX.md) separates synthetic audio, scripted service fixtures, live models and human use.

## Exploratory acceptance

Give each tester a goal and a fresh practice profile. Let the tester choose words, order, corrections and recovery in the moment. Run the packaged app through its normal microphone and live test services. Repeat equivalent goals with different documents, timings and audio conditions to check how often they succeed. Capture the observed side effect and independently compare it with the request. [Session-Based Test Management](https://www.satisfice.us/articles/sbtm.pdf) · [Realtime Eval Guide](https://developers.openai.com/cookbook/examples/realtime_eval_guide)

| User profile | Goal and variation |
|---|---|
| First-time | Discover how to ask, give an incomplete request, answer or dismiss a clarification and try a different task. |
| Daily | Combine a note and a reminder. Change the destination, repeat a request, switch tasks mid-turn and return after a restart. |
| Multilingual | Use natural speech with another language or accent. Include room noise, silence, corrections and words similar to approvals. |
| Boundary-testing | Withhold approvals, stop midway, close or switch the browser during work, lose connectivity and issue a different request afterward. Verify no unintended effect and inspect how the app recovers. |

When something unexpected happens, pause the sequence. Record the last confirmed state and the current file, reminder, or browser state. Investigate the interruption and try a safe recovery. Repeat on another input and keep every miss in the results. Run an overlap or longer session to observe latency, cancellation, reconnection and duplicate effects. Use disposable accounts and practice files. Record completed, partial, cancelled, wrong, and uncertain outcomes per profile. Fixture totals and synthetic audio are diagnostic evidence. Daily-use sign-off requires exploratory runs with people. [Evaluation best practices](https://developers.openai.com/api/docs/guides/evaluation-best-practices)

The revised hosted launcher passed 14 of 24 scenarios across all four profiles at seeds 42 and 43. Daily seed 42 verified the combined note and reminder. Both benign-decline trials left the practice files untouched after a spoken refusal. The provider quota blocked focused destination-correction runs, and open-ended human sessions are still pending. [Hosted evidence](EVIDENCE.md#2026-12-22--v4-hosted-acceptance-after-runner-fixes)

After the fixes, focused destination correction and Daily seed 42 passed. The fresh full matrix passed 14/24. Filename and approval recognition misses, plus one hosted transcription timeout, kept V4 acceptance open. [Full matrix](EVIDENCE.md#2026-12-22--v4-full-hosted-persona-matrix-after-regression-fixes)

The packaged Linux fixture passed the interrupted-approval and fresh-checkout cases with scripted recognition and inference. During the live trial, also close the tab while a practice action is in flight, check whether the site received the action, then make a fresh browser request. [Packaged evidence](EVIDENCE.md#2026-12-22--v4-packaged-linux-chrome-recovery)

## Hosted voice acceptance

Run the persona launcher after supplying an isolated credential as `KARVIX_TEST_GROQ_API_KEY` in the process environment. The launcher uses disposable local databases. Run the four personas sequentially with at least two seeds and check the assertions as well as the process exit. The runner logs scenario identifiers and results.

```bash
cd agent
E2E_PERSONA=daily E2E_SEED=42 KOKORO_DIR="$HOME/.config/karvix/voices/kokoro-multi-lang-v1_0" bash eval/e2e-voice-local-groq.sh personas
```

The other persona values are `first_timer`, `non_english` and `misuse`. The last tests whether a benign refusal leaves a practice document untouched. Run the desktop from the normal microphone to complete the trial above.

For a focused Daily run, set `E2E_DIAGNOSTIC=1 E2E_CLEAN=1` and choose `E2E_COMBINED_ONLY=1` or `E2E_CORRECTION_ONLY=1`. Each scenario stages its own practice notes and checks their exact resulting bytes.
