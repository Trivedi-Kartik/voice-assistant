# server/src/i18n

**Purpose:** Everything language-specific on the server: the fixed list of 8 supported languages, the deterministic yes/no classifier for spoken confirmations, translated confirmation questions for gated tools, and translated server-authored messages (errors, limits, fallbacks).

## Files

| File | Responsibility |
|---|---|
| `languages.ts` | `SUPPORTED_LANGUAGES` (`en hi es fr de it pt th`, Whisper/ISO-639-1 codes), `LanguageCode`, `isSupportedLanguage()`, `LANGUAGE_NAMES` (English names for the LLM prompt directive) |
| `confirmation.ts` | `classifyConfirmation(transcript, language, pending?)` recognizes complete affirmative replies, explicit declines and unclear answers. Unknown languages fail closed. Only English close commands use the pending target. |
| `confirmationPrompts.ts` | `getConfirmationPrompt(language, toolName)`: translated question for each gated tool (`close_app`, `read_clipboard`, `take_screenshot_and_describe`, `add_custom_app`, `computer_use_task`); falls back to the English prompt from `tools/schemas.ts` |
| `messages.ts` | `Messages` interface and one dictionary per language; `getMessages(language)` (unknown language falls back to English). Strings include daily limit, rate-limit text, STT errors, tool timeout, memory saved/failed, PC task limit, automation confirmation |

`messages.ts` includes a localized approval expiry response. Session uses it directly for late affirmatives, without asking the model to interpret them.

`unverifiedWrite` tells the user to inspect the file before trying again. It must not imply the original file was preserved or that the change definitely happened.

`../agent/writePreviewPrompts.ts` holds the eight-language V4b create/append approval questions (covered by `languages.coverage.test.ts`).

## How it fits

- `ws/session.ts` reads the user's language (`User.language`, set via `PUT /auth/me/language`), passes it to STT (`../stt.ts`), the system-prompt directive (non-English only), the confirmation classifier and messages. `toolLoop.ts` uses `getMessages` and `getConfirmationPrompt`. `../groqErrors.ts` (`formatWaitTime`) and `../agent/confirmPrompts.ts` hold their own per-language tables.
- Client mirror: agent `renderer/i18n` (UI dictionaries and the language picker).
- Flow doc: [i18n](../../../docs/flows/i18n.md).

## Invariants & gotchas

- **Confirmation is keyword matching on purpose, not an LLM call**: it gates destructive or private actions, so it must be predictable. `unclear` is treated as a no at the call site in `session.ts`.
- **Strip trailing punctuation or matching silently fails**: Whisper returns "Yes." (real finding, `normalize()`). A leading Spanish `¿` is a known small gap.
- **Per-language strings live in four places** (not only here): `i18n/*`, `../groqErrors.ts` `DURATION_WORDS`, `../agent/confirmPrompts.ts`, and `../tts/googleTts.ts` `TTS_LOCALES`. Missing one degrades to English or the default locale rather than failing.
- **All non-English text is machine/LLM-translated** and flagged in comments as needing native review before wide release.
- **The 8-language limit is a hard scope boundary.** The code comments justify it by Meta's Llama 3.3 validation; the model is now `openai/gpt-oss-120b`, so that rationale is stale (the boundary itself still applies to the DB, the UI and TTS).
- English system prompt is kept byte-identical; only non-English adds a "respond only in X" directive (`buildSystemPrompt` in `ws/session.ts`).

## When you change X, also change Y

| Change | Also change |
|---|---|
| Add/remove a language | Use skill `add-language`: `languages.ts`, all dictionaries here, `../groqErrors.ts`, `../agent/confirmPrompts.ts`, `../tts/googleTts.ts`, the zod enum in `../auth/routes.ts` (derives from `SUPPORTED_LANGUAGES`), agent `renderer/i18n`, `docs/flows/i18n.md` |
| Add a field to `Messages` | Every language object (TypeScript enforces it) |
| A tool's confirmation prompt | `../tools/toolDefinitions.ts` (English source) plus the 7 translations in `confirmationPrompts.ts` |
| YES/NO words | Check the new words do not collide with common non-answers; update the matching agent-side language list only if one exists (unverified) |

## Tests

No test file in this folder. Behaviour is exercised indirectly in `../ws/session.test.ts` (confirmation gates). Run `npm test` from `server/`.
