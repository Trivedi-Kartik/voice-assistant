# agent/src/main/reminders

**Purpose.** Local `set_reminder` support: persist reminders and fire an OS notification when due.

## Files

| File | Responsibility |
|---|---|
| `reminderStore.ts` | `electron-store` (`reminders`). `addReminder` verifies exactly one matching pending row by new ID, text and due time on disk. `listPending` and `markFired` drive the scheduler. |
| `reminderScheduler.ts` | `startReminderScheduler()`: fires due reminders immediately on launch (catch-up), then every 20 s, via Electron `Notification`. |

## How it fits

- `../tools/setReminder.ts` writes; `../index.ts` starts the scheduler on `app.whenReady()`.
- Client-local only: no server involvement, no cross-device sync.

## Invariants & gotchas

- Relative delay only (`delayMinutes`, 1 to 10080), because nothing tells the model the user's timezone, so absolute times could fire at the wrong hour.
- Overdue reminders are processed on the next launch. Verification covers saving to the scheduler store. Notification delivery depends on the desktop environment.
- Fired reminders stay in the store with `firedAt` (never pruned, unverified whether this grows unbounded in practice).
- If `Notification.isSupported()` is false the reminder is still marked fired (silently dropped).

## When you change X, also change Y

- Reminder args: `../tools/setReminder.ts`, server tool schema and confirmation/help text (see `add-tool` skill).

## Tests

None.
