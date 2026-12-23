import { env } from "./env.js";
import { isGroqRateLimit } from "./groqErrors.js";

// The shared free-tier keys: GROQ_API_KEY and optional GROQ_API_KEY_2 and GROQ_API_KEY_3. When one runs out of daily quota, the
// next one is used. A user's own key (BYOK) is never in this pool, so it never fails over to the shared keys.
const EXHAUSTED_FOR_MS = 60 * 60 * 1000; // a daily quota does not come back sooner than this
const exhaustedUntil = new Map<string, number>();

function sharedPool(): string[] {
  return [env.groqApiKey, env.groqApiKey2, env.groqApiKey3].filter((k): k is string => typeof k === "string" && k.length > 0);
}

export function __resetExhausted(): void {
  exhaustedUntil.clear();
}

// Runs one Groq call with the given key. If the key is a shared key and it is rate-limited, the call is repeated
// with the next shared key that is not known to be exhausted. Other errors are thrown at once.
export async function withGroqKey<T>(apiKey: string, run: (key: string) => Promise<T>): Promise<T> {
  const pool = sharedPool();
  if (!pool.includes(apiKey)) return run(apiKey);

  const now = Date.now();
  const candidates = [apiKey, ...pool.filter((k) => k !== apiKey)].filter((k) => (exhaustedUntil.get(k) ?? 0) <= now);
  let lastErr: unknown;
  for (const key of candidates.length ? candidates : [apiKey]) {
    try {
      return await run(key);
    } catch (err) {
      if (!isGroqRateLimit(err)) throw err;
      exhaustedUntil.set(key, Date.now() + EXHAUSTED_FOR_MS);
      console.warn("[groq] shared key rate-limited; trying the next shared key");
      lastErr = err;
    }
  }
  throw lastErr;
}
