# agent/src/main/tools/computerUse

**Purpose.** Shared screenshot and input simulation primitives for the desktop.

## Files

| File | Responsibility |
|---|---|
| `screenshotStep.ts` | Capture via Electron or the Wayland portal. Return JPEG data and the coordinate scale. |
| `inputSim.ts` and platform siblings | Dispatch simulated input on Linux and Windows. |

## How it fits

The screenshot tool, PC vision skills and legacy automation call `captureScreenshotDataUri`. See `docs/flows/computer-use-automation.md`.

## Invariants & gotchas

Check local screen permission before touching either capture backend and before releasing the result. A stale server request cannot grant permission. Callers must separately guard actions. Test with `node --test test/screenPrivacy.test.js` from agent after building main. The harness uses synthetic frames only.
