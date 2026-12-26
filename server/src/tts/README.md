# server/src/tts

**Purpose:** Optional natural server-side speech (Google Cloud TTS, Chirp 3 HD). Streams each assistant reply as ordered per-sentence `assistant_audio` messages; any chunk without audio is spoken by the client's local voice instead.

## Files

| File | Responsibility |
|---|---|
| `index.ts` | Process-wide `speech` instance (`SpeechService`) wired to `env` and a Redis monthly character counter (`tts:chars:YYYY-MM`, 40 day TTL) |
| `speechService.ts` | `SpeechService.stream()`: splits text, synthesizes with prefetch of 2 chunks, sends `assistant_audio` in order, marks the last chunk `final`. In-memory LRU cache (300 entries, text up to 200 chars). Enforces the monthly cap. `enabled` is true only if an API key (or injected synthesizer) exists |
| `googleTts.ts` | `synthesizeSpeech()`: REST call to Google with an API key, locale per language (`TTS_LOCALES`, pt is `pt-BR`), MP3, 8 s timeout, `TtsError` |
| `sentences.ts` | `splitIntoSpeechChunks()`: sentence split (includes the Hindi danda), merges fragments under 25 chars, cuts chunks over 300 chars (Thai: 120, length based) |

## How it fits

- `ws/session.ts` `speak()`: if the client announced `assistant_audio` in `client_hello` and `speech.enabled`, it sends `assistant_text` with `audioFollows` and calls `speech.stream(...)` (fire and forget). Otherwise the client speaks the text itself.
- Types `assistant_audio` / `assistant_text.audioFollows` are in `../protocol.ts`. Client playback is in the renderer (and `spd-say` through main on Linux).
- Flow doc: [tts](../../../docs/flows/tts.md).

## Invariants & gotchas

- **Never log or return the request URL**: it carries the API key. `TtsError` carries only the provider message.
- **Always degrade, never fail the reply.** Missing key, monthly cap reached, provider error or timeout all produce a chunk with `text` but no `data`; empty input sends one final empty chunk so the client never waits.
- **Monthly cap** (`TTS_MONTHLY_CHAR_CAP`, default 900000) is meant to stay inside Google's free 1M characters. The counter is only a Redis key; losing Redis resets it (and Redis down affects other features first).
- The cache is per process and keyed by voice, language and text; only short repeated phrases are cached.
- Because `stream()` is not awaited by `speak()`, errors are only logged (`[tts] stream failed`).

## When you change X, also change Y

- A new language: `TTS_LOCALES` here, and the other per-language tables (see [../i18n/README.md](../i18n/README.md)).
- `assistant_audio` message shape: `../protocol.ts`, `agent/src/shared/protocol.ts`, renderer playback queue.
- Voice/cap env vars: `../env.ts`, `../../render.yaml`, docs.

## Tests

`tts.test.ts`: chunking (merge, Hindi danda, Thai, empty), Google request shape and error without URL/key, and `SpeechService` ordering, text-only fallback, monthly cap, cache, empty text. Run `npx vitest run src/tts` from `server/`.
