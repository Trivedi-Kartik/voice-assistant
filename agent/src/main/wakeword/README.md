# agent/src/main/wakeword

**Purpose.** Placeholder for a future always-listening trigger. Not wired in.

## Files

| File | Responsibility |
|---|---|
| `wakeWordTriggerSource.ts` | `WakeWordTriggerSource implements TriggerSource`; `start()` throws "not implemented", `stop()` is a no-op. |

## How it fits

- Would be a second implementation of `../hotkey/triggerSource.ts`. Nothing imports this file.

## Invariants & gotchas

- Product decision: always-listening is a larger consent surface for a hosted multi-tenant product, so it is deferred. If built, the comment calls for a separate always-on, fully local mic path read in main (not the renderer's MediaRecorder stream). The renderer's continuous-session mode ends after 30 s of total silence specifically to avoid becoming always-on listening.
- The header comment points to `docs/ROADMAP.md`, which does not exist; the roadmap is `docs/IMPLEMENTATION_ROADMAP.md`.

## Tests

None.
