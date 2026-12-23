# agent/src/renderer/i18n

**Purpose.** UI translations for the eight supported languages (`en, hi, es, fr, de, it, pt, th`) and the hook that selects the active dictionary from store state.

## Files

`voiceLabels.ts` supplies the local voice states, button labels and fixed preview phrases. The current Kokoro model supports six of the eight UI languages.

| File | Responsibility |
|---|---|
| `languages.ts` | `SUPPORTED_LANGUAGES`, `LanguageCode`, `LANGUAGE_NATIVE_NAMES` (shown in the picker in each language's own script). Hand-copy of `server/src/i18n/languages.ts`. |
| `types.ts` | `Dictionary` interface: the canonical key shape (help groups, portal cards, orb labels, settings, errors...). |
| `index.ts` | `getDictionary(code)` (falls back to `en`) and `useDictionary()` (re-renders on language change). |
| `dictionaries/<lang>.ts` | One typed dictionary per language (`en` is the source copy). |
| `voiceCopy.ts` | VoiceHome examples, greeting and refresh label, signup subtitle, voice error, theme labels and Settings section picker prompt in all eight languages. |

## How it fits

- Components call `useDictionary()`. The active language is in `../state/store.ts`, hydrated from `jarvis.auth.getSession()` (server `User.language`) and updated after `jarvis.settings.setLanguage`.
- The server has its own per-language strings (confirmations, error messages, yes/no keyword lists) in `server/src/i18n/`; the language also drives STT/LLM/TTS behaviour server-side.
- Flow doc: [i18n](../../../../docs/flows/i18n.md).

## Invariants & gotchas

- Every dictionary is typed against `Dictionary`, so a missing key is a compile error (`npm run typecheck`), not a blank string. `en.ts` is the only file whose shape is authoritative, via `types.ts`.
- `HelpItem.confirms` mirrors the server's `CONFIRMATION_PROMPTS` and is not translated.
- `LANGUAGE_NATIVE_NAMES` is a `Record<LanguageCode, string>`, so adding a code to the list without a name also fails typecheck.
- Main-process strings (tray labels `Show/Log out/Quit`, reminder notification title `Reminder`, error messages from main) are hardcoded English and not part of these dictionaries.
- Natural voice covers only `en/hi/es/fr/it/pt`; `de` and `th` always use the system voice (`../../main/voice/neuralVoice.ts`).

## When you change X, also change Y

Use the `add-language` skill. Adding a language touches: `languages.ts` (here), `types.ts` only if keys change, `dictionaries/<new>.ts`, the `DICTIONARIES` map in `index.ts`, the BCP-47 map in `../audio/ttsPlayback.ts`, optionally `main/voice/neuralVoice.ts`, and on the server `i18n/languages.ts` plus messages, confirmation prompts and yes/no keywords.

## Tests

Typecheck only. Server has the i18n tests for its side.
