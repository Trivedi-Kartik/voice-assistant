# Spoken Stop during a reply

## Goal

Let a user end playback by saying “Stop” during an active English voice session. Reuse the desktop Stop action and process the keyword locally.

## Facts checked

- `rg -n 'stop|start|recogniz|keyword' agent/src/renderer/App.tsx agent/src/renderer/audio agent/src/main/wakeword` shows that App starts ordinary recording only before the request and after playback. The wake-word trigger is a placeholder.
- `rg -n 'KeywordSpotter|keywordsFile' agent/node_modules/sherpa-onnx-node` shows the installed native addon already exposes streaming keyword recognition. The published English GigaSpeech Zipformer archive contains int8 models and tokens. The upstream download had SHA-256 `f170013b4716e41b62b9bfd809687c207cef798ef9bc6534d524e17af9b6561a`.
- `cat agent/src/main/voice/voiceModel.ts` shows the installer already has resumable download and hash verification primitives. The same ordinary Stop handler already releases mic and audio resources.

## Cases

- Capture only during an active reply with a ready recognizer, with echo cancellation requested. Route microphone PCM only to local recognition. Keep the ordinary conversation recorder off until the reply ends.
- A recognized keyword ends the conversation immediately. No match lets playback finish and ordinary continuous listening resume. A reply that contains the keyword disables interruption for that reply to avoid self-triggering.
- A new reply, manual stop, unmount or capture failure releases tracks and recognition state. Results from an earlier reply cannot stop a later one. An unavailable model, failed install or denied device leaves playback and manual Stop usable.
- Reject malformed local IPC frames and stale session IDs. Bound sample rate, frame size and the renderer's in-flight request count. No server changes, account data or cross-device state. Rollback removes the local listener and retains the prior Stop path.

## Options

- Use the existing Sherpa keyword runtime with pinned English model assets. This adds a one-time model download and local inference during playback, without a new network audio path.
- Send captured snippets to the existing STT provider. This would stream additional microphone data during playback, consume quota, and depend on round-trip latency. Browser speech recognition also has provider and platform dependencies.

## Decision

Use local English keyword detection. Reuse the main-process voice download utilities and keep the IPC surface limited to one active detector and small audio frames. Leave other app languages on the existing mic button and hotkey.

The native library can exit its process on invalid cached assets or a sample-rate change inside a stream. After the safety review, keep recognition in an Electron utility process, as with natural voice, and latch the stream's first sample rate. A rate-change test must fail against the unrestricted decoder. A worker exit or timeout returns unavailable and closes the capture. Retire the worker after a timeout.

## Verification

- First add a desktop regression for detector generation, stale events and malformed PCM. Run a native-model check against synthetic spoken Stop and unrelated speech with the downloaded model. Run the Linux Electron read-aloud fixture with a separate injected microphone utterance during real playback.
- Run agent `npm run verify` with dotenv disabled. Scratch-mutate a lifecycle or validation check. Record physical microphone, room echo, installed builds and Windows as separate verification.
