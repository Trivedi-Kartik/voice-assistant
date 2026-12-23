# Kokoro-only desktop replies

## Goal and facts
Use the installed local voice exclusively. `ls -d /home/user/.config/*/voices/*` shows Kokoro. `rg -n 'speechQueue|ttsEngine' agent/src/renderer/App.tsx` lines 57–59 and 223–243 prefer server audio. `tail -41 agent/src/renderer/audio/ttsPlayback.ts` selects system fallback. `rg -n assistant_audio server/src/toolLoop.ts` line 110 also uses the feature for screen denial.

## Options
1. Remove the audio feature. Small, but weakens screen denial for current servers. Reject.
2. Keep the wire contract and consume only text for local synthesis. Remove alternative playback from desktop replies. About 60 changed lines and no new dependencies. An independently configured server could still produce unused audio.

## Decision and cases
Choose 2. Preserve ordering, cancellation, late replies and Stop. For missing assets, unsupported German/Thai, timeout, invalid audio or synthesis errors show localized notice, keep text and end listening. Empty input remains silent. No account changes. Rollback restores old renderer.

## Verification
Red first on synthetic failed synthesis using a system voice. Check no other playback for missing/invalid audio, real Kokoro audio in isolated Electron, renderer build and desktop verify. No real microphone, production API or speaker listening.
