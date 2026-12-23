# Flow — desktop reply playback

## Current desktop behavior (2026-12-19)

1. The desktop sends `local_tts` and `assistant_audio` in each hello. Session.speak skips the speech service when local_tts is present. The latter flag, assistant_audio, preserves compatibility with screen-denial checks. Older servers may still send unused audio. The renderer ignores that audio and speaks text only during an active session.
2. The renderer splits the text into sentences. NaturalVoiceEngine calls voice.synthesize for local Kokoro and prepares one sentence ahead. SpeechQueue decodes WAV in Web Audio with no external media URL.
3. Stop invalidates pending synthesis and decoding and stops the current source. A late reply stays silent. Successful playback can resume listening in the same session.
4. Missing models, unsupported languages (de/th), worker failure or decode failure leave the text in chat, display an error and end listening. There is no system or cloud playback fallback.

See agent/test/localVoice.test.js and the isolated Electron fixture with UI_LOCAL_VOICE=1. The following historical notes document the optional server implementation and previous clients.

## Check the voice before a conversation

Settings → Voice reads the local worker state for the selected language. Home and Settings subscribe to changes and discard late replies from prior selections. Preview voice synthesizes a fixed phrase locally using the normal Kokoro playback engine. It sends no conversation turn and leaves the microphone closed. The preview stops when the user presses Stop preview, closes the panel, switches language or starts listening. Unsupported languages display a text-only notice.

## Historical three-tier client

Verified against code on 2026-12-12. Older docs describe only browser `SpeechSynthesis` plus Linux `spd-say`; there are now three tiers.

## Purpose
Speak each assistant reply aloud, always completing the whole reply even when a better voice is unavailable, and never leaving the session stuck if audio fails.

## Tiers (best first, chosen per chunk)
1. **Server neural voice** (optional): Google Cloud TTS Chirp 3 HD, MP3, streamed per sentence over the WS as `assistant_audio`. Only if `GOOGLE_TTS_API_KEY` is set and the client announced `assistant_audio`.
2. **Local neural voice** (desktop): Kokoro-82M via `sherpa-onnx-node` in an Electron utility process. Languages en, hi, es, fr, it, pt. No de/th voice.
3. **System voice**: browser `SpeechSynthesis` (Windows), or `spd-say` through the main process on Linux (Chromium has no Linux TTS backend).

## Actors / files
Server: `server/src/tts/{index,speechService,googleTts,sentences}.ts`, `ws/session.ts` (`speak`), `env.ts` (`googleTtsApiKey`, `ttsVoice`, `ttsMonthlyCharCap`). Agent main: `main/voice/{neuralVoice,neuralVoiceWorker,voiceModel}.ts`, `main/tts/nativeTts.ts`, `ipc/ipcHandlers.ts`. Renderer: `renderer/audio/{ttsPlayback,naturalVoice,speechQueue}.ts`, `shared/speechChunks.ts`, `App.tsx`.

## Sequence
1. Every spoken reply (LLM text, confirmation questions, errors from `speakAndEndTurn`) goes through `Session.speak` (`session.ts:303-312`). It sends `assistant_text{text}` first, and when `supportsServerAudio && speech.enabled` adds `audioFollows:true` and a fresh `replyId`, then streams audio without awaiting (`:304-311`).
2. `SpeechService.stream` (`tts/speechService.ts:37-59`): `splitIntoSpeechChunks` (sentence split, merge <25 chars, cut >300, `sentences.ts`), synthesize with prefetch 2 ahead, send `assistant_audio{replyId,seq,final,text,data?,mimeType}` in order. A chunk with no `data` means "speak `text` locally".
3. `audioFor` (`:62-84`): short-text LRU cache (300 entries, texts <=200 chars), monthly character counter in Redis `tts:chars:YYYY-MM` incremented before synthesis; over `TTS_MONTHLY_CHAR_CAP` (default 900,000) returns null (`tts/index.ts:5-18`). Google call has an 8 s timeout and the URL (which carries the key) is never logged (`googleTts.ts:33-52`). Locale map `TTS_LOCALES` (`googleTts.ts:7-16`).
4. Main forwards `assistant_text` and `assistant_audio` to the renderer (`main/index.ts:42-55`). Renderer `onAssistantText` (`App.tsx:227-256`): if the session was already ended, discard and show only; else `micState=speaking` and either `speechQueue.speak(text, lang, replyId)` (when `audioFollows`) or `ttsEngine.speak(text, lang)`.
5. `SpeechQueue` (`speechQueue.ts`): buffers chunks by `replyId:seq` (audio can arrive before `speak()` is called), plays decoded Web Audio gaplessly in order. Timeouts: 4 s for the first chunk, 8 s between chunks (`:11-12`); if nothing arrives the whole reply is spoken with the fallback engine, otherwise playback ends with what arrived. A chunk without data, or one that fails decode, uses the fallback (`:119-141`). `stop()` marks the reply stopped so late chunks are dropped (`:86-102`).
6. The fallback engine is `createTtsEngine()` = `NaturalVoiceEngine(systemEngine)` (`ttsPlayback.ts:61-63`). `NaturalVoiceEngine.speak` (`naturalVoice.ts:18-44`) splits text with the same chunker, asks main for each sentence via `window.jarvis.voice.synthesize` (one request ahead), and pushes results into its own `SpeechQueue` with 20 s timeouts; sentences main returns `null` for are spoken by the system engine.
7. Main `voice:synthesize` -> `neuralVoice.synthesize` (`neuralVoice.ts:82-97`): returns base64 WAV or `null` (no voice for language, worker not ready, 20 s timeout, text capped 1000 chars). IPC also rejects text over 2000 chars (`ipcHandlers.ts:115-118`).
8. Model lifecycle: `neuralVoice.start()` at app ready (`main/index.ts:110`) downloads the pinned 350 MB archive resumably into `<userData>/voices`, verifies size and sha256, extracts, then forks the worker (`voiceModel.ts:20-30,138-145`, `neuralVoice.ts:34-80`). The worker restarts up to 3 times after a crash, then the session stays on the system voice.
9. System engines: `BrowserSpeechSynthesisEngine` sets `utterance.lang` from `BCP47_LOCALE` and resolves on end or error (`ttsPlayback.ts:25-39`). On Linux `NativeSpeechDispatcherEngine` -> IPC `tts:speak` -> `speakNative` spawns `spd-say -l <code> -w -- <text>` with fixed argv and a validated language code (`nativeTts.ts:19-35`); `tts:stop` runs `spd-say -C`.
10. When playback resolves and the session is still the same generation, the app resumes listening (`App.tsx:243-255`; see `voice-turn.md`).
11. During an active English reply, the desktop can open a separate echo-cancelled capture for the local “Stop” keyword. It skips replies containing the word “stop” to limit pickup of its own playback. A match calls the existing conversation Stop. Capture has a two-minute ceiling and closes when the reply or session ends. The ordinary conversation recorder resumes only after normal playback completion.

## Message / data shapes
`assistant_text{text,audioFollows?,replyId?}`, `assistant_audio{replyId,seq,final,text,data?,mimeType?}`, `client_hello{features:["assistant_audio"]}`, `SpeechChunk` (`renderer/jarvis.d.ts:7-14`), IPC `voice:synthesize`, `tts:speak`, `tts:stop`.

The desktop-only IPC `voice:beginStop`, `voice:acceptStop`, and `voice:endStop` stays local. The keyword utility receives bounded PCM and publishes a Boolean match. Main reports an unavailable detector separately so the renderer releases capture. The utility retains one stream and one sample rate per reply. Microphone samples from this capture path are neither saved nor sent to the server.

## Failure modes
| Failure | Result |
|---|---|
| No `GOOGLE_TTS_API_KEY` | `speech.enabled` false, no `audioFollows`; client speaks locally |
| Google error / over monthly cap | chunk sent without `data`; client speaks that sentence locally |
| Kokoro not downloaded / crashed | `synthesize` returns null; system voice |
| `spd-say` missing on Linux | promise resolves on `error`; reply is shown but silent |
| User presses stop mid-reply | `SpeechQueue.stop`, `ttsEngine.stop`, `spd-say -C`; late chunks ignored |

## Invariants not to break
`speak()` promises must always resolve (the continuous loop waits on them). The user must hear the whole reply even if parts fall back. `spd-say` is spawned with `--` and fixed argv (text is model output). The server never logs the Google URL. Chunker logic is duplicated by hand: `server/src/tts/sentences.ts` and `agent/src/shared/speechChunks.ts`.

## Where to change what
New language: `TTS_LOCALES` (`googleTts.ts`), `BCP47_LOCALE` (`ttsPlayback.ts`), `VOICES` (`neuralVoice.ts:12-19`) if Kokoro supports it. Voice name: `TTS_VOICE` env (default `Aoede`). Quota: `TTS_MONTHLY_CHAR_CAP`. Timeouts: `speechQueue.ts:11-12`, `naturalVoice.ts:15`.

## Observations
`ttsPlayback.ts:2-4` and `naturalVoice.ts` header comments say "v1 ships browser SpeechSynthesis" / "(English)"; `VOICES` covers six languages. `docs/CURRENT_ARCHITECTURE.md` §3.1 predates both neural tiers.

## Tests
`server/src/tts/tts.test.ts` covers chunking, cache, cap, and fallback. `agent/test/spokenStop.test.js` covers recognition session boundaries and sample rate validation. The isolated Electron workflow in `docs/testing/README.md` drives Kokoro read-aloud and verifies local spoken interruption with injected audio. Check physical microphones and acoustic echo on installed builds.
