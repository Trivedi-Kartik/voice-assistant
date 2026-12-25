import { env } from "./env.js";
import Groq from "groq-sdk";
import { getRetryAfterSeconds, isGroqRateLimit, sleep } from "./groqErrors.js";

// The shared free-tier keys: GROQ_API_KEY and optional GROQ_API_KEY_2 and GROQ_API_KEY_3. When one runs out of daily quota, the
// next one is used. A user's own key (BYOK) is never in this pool, so it never fails over to the shared keys.
// A key rests for as long as Groq says: seconds for a per-minute limit, longer for the daily one.
const UNKNOWN_REST_MS = 60 * 1000;
const MAX_REST_MS = 60 * 60 * 1000;
const MAX_WAIT_MS = 5 * 1000;
const exhaustedUntil = new Map<string, number>();

function sharedPool(): string[] {
  return [env.groqApiKey, env.groqApiKey2, env.groqApiKey3].filter((k): k is string => typeof k === "string" && k.length > 0);
}

export function __resetExhausted(): void {
  exhaustedUntil.clear();
}

// Runs one Groq call with the given key. If the key is a shared key and it is rate-limited, the call is repeated
// with the next shared key that is not resting. Other errors are thrown at once. `last` tells the call that no other key
// is left, so only then is waiting for this one worth it.
export async function withGroqKey<T>(apiKey: string, run: (key: string, last: boolean) => Promise<T>): Promise<T> {
  const pool = sharedPool();
  if (!pool.includes(apiKey)) return run(apiKey, true);

  const now = Date.now();
  const rest = (k: string) => exhaustedUntil.get(k) ?? 0;
  const all = [apiKey, ...pool.filter((k) => k !== apiKey)];
  const free = all.filter((k) => rest(k) <= now);
  // All resting: the one that is back first.
  const candidates = free.length ? free : [[...all].sort((a, b) => rest(a) - rest(b))[0]];
  for (const [i, key] of candidates.entries()) {
    try {
      return await run(key, i === candidates.length - 1);
    } catch (err) {
      if (!isGroqRateLimit(err)) throw err;
      const seconds = getRetryAfterSeconds(err);
      exhaustedUntil.set(key, Date.now() + Math.min(MAX_REST_MS, seconds === null ? UNKNOWN_REST_MS : Math.max(1, seconds) * 1000));
      console.warn(`[groq] shared key rate-limited for ${seconds ?? "?"}s${i < candidates.length - 1 ? "; trying the next shared key" : "; no other key is free"}`);
    }
  }
  // Every key is limited. One may be nearly free, also one that was resting before this call; if not, tell the shortest wait.
  const soonest = [...all].sort((a, b) => rest(a) - rest(b))[0];
  const wait = Math.max(0, rest(soonest) - Date.now());
  if (wait <= MAX_WAIT_MS && soonest !== candidates.at(-1)) {
    await sleep(wait);
    return run(soonest, false);
  }
  throw new Groq.RateLimitError(429, undefined, "every shared key is rate-limited", { "retry-after": String(Math.ceil(wait / 1000)) } as never);
}
