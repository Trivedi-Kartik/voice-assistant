---
name: add-language
description: Add or change a supported UI/voice language across server/ and agent/. Use when asked to support a new language, to fix a translation, or to change a yes/no keyword list. The server coverage test is the verifier.
---

# Adding a language

A language is wired into more places than the language list. Missing one leaves a language that half-works (for example, spoken confirmations in English). The server test `server/src/i18n/languages.coverage.test.ts` fails when any server touch point is missing, so it is the check, not memory.

**Scope first.** Confirm with the user before adding a language. The current 8 (`en hi es fr de it pt th`) are the ones we accept for tool-calling quality. A new language is a quality risk, not just a translation task. Machine-translated strings need native review before release; say so in the changelog.

## Server touch points (all verified by grep for the Thai code `th`)
1. `server/src/i18n/languages.ts` — `SUPPORTED_LANGUAGES`, `LANGUAGE_NAMES` (English name for the LLM prompt).
2. `server/src/i18n/messages.ts` — every field of `Messages` (compile error if one is missing), and `getMessages` branch.
3. `server/src/i18n/confirmation.ts` — `YES_WORDS` and `NO_WORDS` (exported; the test classifies the first word of each list).
4. `server/src/i18n/confirmationPrompts.ts` — a prompt for every gated tool (currently `close_app`, `read_clipboard`, `take_screenshot_and_describe`, `add_custom_app`, `computer_use_task`). The prompt must differ from English; the test enforces it.
5. `server/src/agent/confirmPrompts.ts` — a `confirmPrompt` branch for each of the 9 `ConfirmKind` values (used by `pc_task` gates).
6. `server/src/groqErrors.ts` — `formatWaitTime` duration words for the rate-limit message.
7. `server/src/tts/googleTts.ts` — `TTS_LOCALES` entry (BCP-47, e.g. `th-TH`).
8. `server/src/tts/sentences.ts` — speech chunking rules if the language needs them (sentence punctuation, word boundaries).

## Desktop touch points (not covered by the server test; check by hand and by `npm run typecheck`)
9. `agent/src/renderer/i18n/languages.ts` — `SUPPORTED_LANGUAGES` and native names (shown in the picker).
10. `agent/src/renderer/i18n/dictionaries/<code>.ts` — new file typed against `Dictionary` in `types.ts`; register it in `i18n/index.ts`. The exhaustive type makes a missing key a compile error.
11. `agent/src/shared/speechChunks.ts` — hand copy of `server/src/tts/sentences.ts`. Keep the two identical in behaviour.
12. `agent/src/renderer/audio/ttsPlayback.ts` — `BCP47_LOCALE` entry.
13. `agent/src/main/voice/neuralVoice.ts` and `voiceModel.ts` — only if a local neural voice exists for this language; otherwise the system voice is used (verify the fallback).
14. `agent/src/main/tts/nativeTts.ts` — Linux speech-dispatcher language handling.

## Verify (in this order)
```bash
cd server && npm run verify                  # coverage test + the whole server suite
cd agent && npm run typecheck                # Dictionary type and renderer types
grep -rln '"th"\|th:\|th-TH' server/src agent/src | grep -v test   # compare with the new code's hits
```
Then run the `contract-sync-checker` agent (it compares the language list on both sides) and finish with `log-change`. Record the run in `docs/testing/EVIDENCE.md`.

## Mutation check
Remove one new entry in a scratch copy (for example its `TTS_LOCALES` line) and confirm the coverage test fails. Restore and `diff` to prove it is identical.
