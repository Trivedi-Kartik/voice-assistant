# Local voice readiness and preview

## Goal
Give the user a way to check Kokoro and hear a short phrase before starting a conversation.

## Facts
- `cat agent/src/main/voice/neuralVoice.ts` lines 12–18 list the six supported languages. Lines 34–75 track readiness and retries. Worker init errors have no synthesis ID and were ignored.
- `tail -38 agent/src/main/voice/neuralVoiceWorker.ts` shows ready after engine creation and a separate error on init.
- `sed -n '105,138p' agent/src/main/index.ts` starts the model once. The renderer already has voice.synthesize, playback and Stop. `sed -n '147,166p' agent/eval/ui-e2e.js` instruments Web Audio in a disposable profile.

## Options
1. Poll readiness in the renderer and reuse a real voice turn to test it. Less code but repeated IPC and unnecessary microphone and cloud activity.
2. Request initial status and subscribe to lifecycle changes. A Settings preview uses an existing local playback engine and a fixed localized phrase. Roughly 150 lines plus tests. No model calls to cloud, schema or server changes.

## Decision and cases
Choose 2. Show preparing, ready, unsupported language or unavailable. Reflect model startup failure, automatic restarts and exhausted retries. Ignore stale responses on language switches. Keep text available. No preview during a conversation. Stop preview on demand, language change, panel close or conversation start, even with synthesis pending. No permissions, keys or paths in status. Revert desktop changes together for rollback.

## Verification
First fail an isolated worker lifecycle test and Chrome Settings test. Verify disallowed languages, worker failure and recovery, preview cancellation, no transcript or microphone effect, localized layouts, desktop verify, renderer build and isolated Linux Electron playback. Record limitations and evidence.
