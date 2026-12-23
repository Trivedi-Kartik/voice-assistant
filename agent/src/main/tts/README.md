# agent/src/main/tts

**Purpose.** Linux system-voice fallback: Chromium on Linux has no Web Speech backend (`speechSynthesis.speak()` is silent), so speech goes through `spd-say` from the main process.

## Files

| File | Responsibility |
|---|---|
| `nativeTts.ts` | `speakNative(text, language)` spawns `spd-say -l <lang> -w -- <text>` (resolves on exit/error); `stopNative()` runs `spd-say -C`. |

## How it fits

- Exposed through IPC `tts:speak` / `tts:stop` (`../ipc/ipcHandlers.ts`), bridged as `window.jarvis.tts`. The renderer's `NativeSpeechDispatcherEngine` (`../../renderer/audio/ttsPlayback.ts`) uses it only when `window.jarvis.platform === "linux"`. Natural-voice synthesis is separate: `../voice/`.
- Flow doc: [tts](../../../../docs/flows/tts.md).

## Invariants & gotchas

- Text is model output and the language arrives over IPC: argv is fixed (no shell), the language must match `^[a-z]{2,3}$` (else `en`), and `--` precedes the text so a reply starting with `-` is not parsed as an option (it used to be silently unspoken).
- Needs `speech-dispatcher` (and espeak-ng) installed; if missing, `spawn` errors and the promise just resolves (silent).
- Only one process tracked; calling `speakNative` twice overwrites `current`.
- Windows/macOS never call this; they use the browser engine.

## When you change X, also change Y

- Language set: the renderer BCP-47 table in `ttsPlayback.ts` and `server/src/i18n/languages.ts` (see `add-language` skill).

## Tests

None.
