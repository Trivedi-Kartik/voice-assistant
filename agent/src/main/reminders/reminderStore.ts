import Store from "electron-store";
import { randomUUID } from "node:crypto";

export interface PersistedReminder {
  id: string;
  text: string;
  fireAt: number; // epoch ms
  firedAt?: number; // epoch ms — undefined means still pending
}

// Client-local only — see docs/ARCHITECTURE.md "set_reminder" for why: no
// server changes, no cross-device sync. A reminder whose time passes while the app is
// closed is kept and fires on the first scheduler check after launch (reminderScheduler.ts). Same storage pattern as consent.ts/deviceId.ts (one Store per
// concern).
const store = new Store<{ reminders: PersistedReminder[] }>({ name: "reminders" });

function all(): PersistedReminder[] {
  return store.get("reminders") ?? [];
}

export function addReminder(text: string, fireAt: number): boolean {
  const id = randomUUID();
  store.set("reminders", [...all(), { id, text, fireAt }]);
  // Use the same disk-backed getter as the scheduler, checking the new ID
  // even when a previous reminder already has identical text and time.
  const matches = all().filter(reminder => reminder.id === id);
  return matches.length === 1 && matches[0].text === text &&
    matches[0].fireAt === fireAt && matches[0].firedAt === undefined;
}

// Pending = not yet fired, regardless of whether fireAt is in the past
// (overdue ones are exactly what the startup catch-up check looks for).
export function listPending(): PersistedReminder[] {
  return all().filter((r) => r.firedAt === undefined);
}

export function markFired(id: string): void {
  store.set(
    "reminders",
    all().map((r) => (r.id === id ? { ...r, firedAt: Date.now() } : r))
  );
}
