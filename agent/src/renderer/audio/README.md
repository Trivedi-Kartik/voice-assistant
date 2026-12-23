# agent/src/renderer/audio

Normal utterance completion flushes audio before sending the end marker. Explicit session Stop discards pending microphone data, including conversions still in flight.

**Purpose.** Everything audio in the renderer: microphone capture to the server, end-of-speech detection, and playback of spoken replies (local Kokoro only).

## Files

| File | Responsibility |
|---|---|
| `micCapture.ts` | `MicCapture`: `getUserMedia` + `MediaRecorder` (`audio/webm;codecs=opus`, then `audio/webm`), 250 ms chunks base64-encoded and sent in order via `jarvis.audio.sendChunk`, then `sendEnd`. `isMicPermissionGranted()`. |
| `silenceDetector.ts` | RMS-based voice activity on the same `MediaStream`: poll 100 ms, threshold 0.02, armed after 400 ms of speech, stops after 1500 ms silence. |
| `ttsPlayback.ts` | Playback interface and local engine factory. |
| `naturalVoice.ts` | Synthesizes one sentence ahead. Missing speech rejects playback. |
| `speechQueue.ts` | Decodes WAV in memory, plays it and invalidates pending decoding on Stop. |
| `spokenStop.ts` | Runs echo-cancelled microphone capture during an eligible active reply. Sends small PCM frames to the desktop keyword recognizer and releases the stream on completion, cancellation, failure or timeout. |

## How it fits

- Used by `../App.tsx`. Audio out to main: `jarvis.audio.*`; speech in: `jarvis.voice.synthesize`, `jarvis.tts.*`, and `onAssistantAudio` chunks. Main side: `../../main/voice/`, `../../main/tts/`, `../../main/ipc/ipcHandlers.ts`. Splitting: `../../shared/speechChunks.ts`.
- Flow docs: [voice-turn](../../../../docs/flows/voice-turn.md), [tts](../../../../docs/flows/tts.md).

## Invariants & gotchas

- Real bug: chunk sending is chained (`sendChain`) so `audio_end` cannot overtake earlier chunks; unordered sends corrupted the WebM and gave intermittent Groq "could not process file" errors, worst on short clips.
- Real bug (A/B tested on real hardware, 2026-09-27): the MIME candidate order must stay opus-first; plain `audio/webm` first made every recording fail. Server hardcodes `utterance.webm`.
- `MicCapture.generation` guards the race where Stop is pressed while `getUserMedia` is still pending (otherwise the mic stays hot with the UI idle).
- `SilenceDetector` reuses `MicCapture`'s stream (never a second `getUserMedia`). A real bug note in the file explains why it must stop itself when it triggers the stop.
- `SpeechQueue` uses Web Audio decoding because the strict CSP does not allow `data:`/`blob:` media URLs. `speak()` must always resolve, or the continuous loop stalls.
- Kokoro covers en, hi, es, fr, it and pt. Other languages display text and end listening.
- Silence thresholds are starting points, not tuned on real rooms (per the file's own comment).

## When you change X, also change Y

- Voice availability follows the model table in main/voice/neuralVoice.ts.
- Recording format: server `stt.ts` filename/MIME handling.
- Sentence splitting: `../../shared/speechChunks.ts` and `server/src/tts/sentences.ts`.

## Tests

`test/localVoice.test.js` checks missing audio, decode failure, success and cancellation. `agent/eval/e2e-voice.js` re-records speech as webm/opus with `MediaRecorder` to mimic `micCapture.ts` output.
