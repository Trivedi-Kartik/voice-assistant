import { z } from "zod";

const item = z.object({
  id: z.string().uuid(),
  startedAt: z.string().datetime(),
  outcome: z.enum(["completed", "partial", "blocked", "stopped", "unknown"]),
  answered: z.boolean().optional(), // only words were needed; absent from older servers
  actions: z.array(z.object({
    name: z.string().regex(/^[a-z_]{1,40}$/),
    ok: z.boolean().nullable(),
  })).max(12),
  truncated: z.boolean(),
});

export type ActivityItem = z.infer<typeof item>;
const activity = z.array(item).max(20);
export function parseActivity(value: unknown): ActivityItem[] {
  return activity.parse(value);
}
