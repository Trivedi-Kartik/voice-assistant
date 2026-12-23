# Test what users mean when a risky action is waiting

## Goal
Find mistakes missed by deterministic happy paths. Separate user intent, speech recognition, confirmation classification, tool dispatch and real human feedback. Measure false approvals and missed approvals separately.

## Facts
- `cat server/src/i18n/confirmation.ts` matches positive phrases anywhere after punctuation normalization. The current suite has three examples of affirmative inputs, three declines and one hesitation.
- `rg -n classifyConfirmation server/src/ws/session.ts` lines 513, 538, 573 share this boundary for PC, tool and automation confirmations.
- `sed -n '373,412p' server/src/ws/server.e2e.test.ts` checks the real WebSocket path with simulated STT, model and device. `head -42 agent/eval/ui-local-fixture.sh` uses an HTTP provider fixture. Neither tests actual model judgment.
- `sed -n '59,75p' agent/eval/ui-e2e.js` uses the installed Kokoro model through sherpa-onnx-node. Only Kokoro is installed. The ASR experiment uses an isolated Whisper tiny.en model and synthetic voices. It is not a Groq or human evaluation.

## Options
1. Expand the negative keyword list. Cheap but misses questions, quotes, other languages, indirect statements and instructions with qualifiers.
2. Require a whole affirmative phrase and keep explicit refusals and supported short combinations. Add an independent transcript corpus, actual socket assertions and repeatable speech experiments. Choose this conservative policy. Some unrecognized affirmatives will cancel. No API, database or device permission changes.

## Cases
Novices asking for help, everyday approvals and cancellations, changed instructions, hesitant and mixed-language answers, quotes, leading or trailing noise, questions, speech speed, indirect and conditional consent, long text, unsupported locale, existing eight languages, action dispatch and a clean turn after refusal. Keep isolated devices, no production API keys or real risky actions. A human pilot must test microphones, interruptions and model decisions separately. Rollback returns the prior unsafe behavior, so avoid shipping it.

## Experiment adjustment
The 118 MB Whisper archive timed out. Use a smaller checksum-verified local Moonshine Tiny English model for independent recognition if available. Keep it separate from the production pipeline and report any timing or acquisition failure. The model change affects the experiment only.

## Speech and independent QA findings
The first full-answer rule still accepted two wrong Moonshine transcriptions of unrelated words as "yeah". The independent 16-case QA set also exposed six safe cancellations of user-intended approvals. Reject casual English single words, keep explicit whole phrases, and support an English close command only when the pending tool and target agree. Prefer missing an approval to assuming a different browser or accepting an unknown qualifier. Use fresh speaker IDs from the public TensorFlow mini Speech Commands sample for a held-out check. Do not tune to that second group. Record false positives and missed approvals. The experiment uses Moonshine offline, not production Groq Whisper.

## Verification
First run the benchmark against existing code, reproduce a false approval through the real session, then fix and rerun the same corpus. Compare recognition transcripts and final decisions for multiple speakers. Check dispatch, all package verify scripts, scratch mutation, safety review and evidence. Report untested conditions and remaining failures.
