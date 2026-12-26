# agent/src/main/voice

**Purpose.** Local natural-voice TTS: Kokoro-82M v1.0 run through `sherpa-onnx-node` in a separate utility process. Returns a WAV for a sentence, or `null`, in which case the renderer shows text only.

## Files

`NeuralVoice.status(language)` reports preparing, ready, unsupported or unavailable. Worker initialization errors have no request ID. Treat them as setup failures. Worker exit clears readiness immediately and triggers at most three restarts in a row; a spoken sentence resets the count.

| File | Responsibility |
|---|---|
| `neuralVoice.ts` | `neuralVoice` singleton: `start()` (download model in background, then spawn worker), `synthesize(text, language)` -> base64 WAV or `null`; language -> espeak code + Kokoro speaker id table; restarts the worker up to 3 times in a row; tries a sentence again after a crash or engine error; 40 s per-request limit, after which the worker is restarted so it cannot block later sentences; retries a failed download after 1, 5, 15 and then every 30 minutes; text capped at 1000 chars. |
| `voiceModel.ts` | `ensureModel()` / `isModelInstalled()` / `modelPaths()`: resumable, hash-pinned (sha256 + byte size) download of `kokoro-multi-lang-v1_0` from the sherpa-onnx GitHub release into `userData/voices/`, extracted with `tar`; `.complete` marker. |
| `stopKeyword.ts` | Validates local PCM, binds frames to one recognition session and sample rate, and configures the English Sherpa keyword spotter. |
| `stopKeywordModel.ts`, `stopKeywordWorker.ts` | Install the hash-pinned English keyword model, run native recognition in an Electron utility process, and manage one active reply and one in-flight frame. A failed download or a stopped worker is tried again with the same pauses. |
| `neuralVoiceWorker.ts` | Utility-process worker: loads `OfflineTts` for one language at a time (`init` / `synth` messages), returns WAV. |

## How it fits

- `../index.ts` calls `neuralVoice.start()` at launch; `../ipc/ipcHandlers.ts` handles `voice:synthesize` (rejects non-string or >2000-char text). Renderer: `renderer/audio/naturalVoice.ts` (`NaturalVoiceEngine`) calls `window.jarvis.voice.synthesize` per sentence.
- Flow doc: [tts](../../../../docs/flows/tts.md). Server-side audio (`assistant_audio`) is a separate path handled by `renderer/audio/speechQueue.ts`.

## Invariants & gotchas

- Languages with a voice: `en`, `hi`, `es`, `fr`, `it`, `pt`. `de` and `th` have none and use text only.
- Codes `en-gb` and `fr-fr` crash the engine; they are never used. `sherpa-onnx-node` is pinned at 1.13.x because sherpa 2.x dropped espeak and silently skips words missing from the lexicon. Full-precision (350 MB) beats int8 on the measured 2-core CPU.
- Synthesis runs in a utility process to keep the window, IPC and hotkey responsive. Once restart attempts are exhausted, the session uses text replies.
- The worker uses `enableExternalBuffer: false` (Electron's V8 memory cage rejects external N-API buffers).
- `app.asar` cannot hold the native libs: `electron-builder.yml` `asarUnpack` for `sherpa-onnx-*`.
- On first launch, model setup runs in the background. Home and Settings show preparation status. Replies remain text only until ready.

## When you change X, also change Y

- Supported languages or speaker ids: `VOICES` in `neuralVoice.ts` (and the app's language list; see `add-language` skill).
- Model version: `KOKORO` constants (url/bytes/sha256) in `voiceModel.ts`; `eval/e2e-voice.js` uses its own `KOKORO_DIR`.

## Tests

Use the isolated Electron fixture with UI_LOCAL_VOICE=1 to check actual Web Audio playback. `agent/eval/e2e-voice.js` uses Kokoro (via sherpa directly) to generate test speech.
