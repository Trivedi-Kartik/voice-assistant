# server/src/vision

**Purpose:** Authenticated HTTP endpoints for screen understanding: describe a screenshot, or locate a UI target on it. They are separate from the WS tool protocol so screenshots are never stored.

## Files

| File | Responsibility |
|---|---|
| `routes.ts` | `visionRouter`: `POST /vision/describe` (`{ imageDataUri }` returns `{ description }`) and `POST /vision/locate` (`{ imageDataUri, target }` returns `{ location }` where location is normalized x/y or null). Mounted in `../index.ts` as `app.use("/vision", requireAuth, express.json({ limit: "25mb" }), visionRouter)` |

The model calls live in `../vision.ts` (`describeImage`, `locateOnScreen`); the automation loop's decision model is in `../automation/vision.ts`.

## How it fits

- Called by the desktop client through `agent/src/main/auth/authManager.ts` (the `take_screenshot_and_describe` tool and the PC agent screen look; exact callers outside authManager unverified). Uses `resolveGroqKey()` and `checkAndConsumeTurn()` (`../rateLimit.ts`), so each call counts against the user's daily turn cap unless they use BYOK.
- Flow docs: [pc-task-agent](../../../docs/flows/pc-task-agent.md), [rate-limits-and-byok](../../../docs/flows/rate-limits-and-byok.md).

## Invariants & gotchas

- **Screenshots must never be persisted.** This is why it is its own route: `ws/session.ts` `dispatchToolCall` writes every tool result to `tool_invocations`, and only the text description should enter that flow.
- **`requireAuth` runs before the 25 MB JSON parser** in `index.ts` so unauthenticated clients cannot make the server buffer big bodies. Keep that order. `/describe` only checks the `data:image/` prefix; `/locate` also caps the string at 12 MB and target length 2..200.
- **Rate gate is required.** Without `checkAndConsumeTurn` an authenticated client could burn the shared Groq key directly.
- Errors return 502 `vision_failed` (log shows the error only for `/locate`; `/describe` logs the full error object, which should not contain image data but verify before changing).
- `locate` returns `null` rather than a guess when unsure; vision clicking in the PC agent is off by default anyway (see [../agent/README.md](../agent/README.md)).

## When you change X, also change Y

- Request/response shape: the client caller in `agent/src/main/` (vision client) and the desktop tool that uses it.
- Body size limits: `../index.ts` (25 MB) and the client's screenshot downscaling.
- Model constant: `../vision.ts` and `../automation/vision.ts` together.

## Tests

No route tests. `../vision.test.ts` covers `parseLocation`. Run `npx vitest run src/vision.test.ts` from `server/`.
