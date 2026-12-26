import { describe, it, expect, vi, beforeEach } from "vitest";

// Three shared Groq keys (GROQ_API_KEY, _2, _3). When one is out of daily quota the next one is used.
vi.mock("./env.js", () => ({ env: { groqApiKey: "shared-1", groqApiKey2: "shared-2", groqApiKey3: "shared-3" } }));
const { withGroqKey, __resetExhausted } = await import("./groqPool.js");

import Groq from "groq-sdk";
// The real SDK class, so the pool's rate-limit check is tested against what Groq actually throws.
const rateLimit = () => new Groq.RateLimitError(429, undefined, "429 rate limit", { "retry-after": "3600" } as never);

describe("withGroqKey (shared key pool)", () => {
  beforeEach(() => __resetExhausted());

  it("uses the second shared key when the first is rate-limited", async () => {
    const seen: string[] = [];
    const out = await withGroqKey("shared-1", async (key) => {
      seen.push(key);
      if (key === "shared-1") throw rateLimit();
      return "ok";
    });
    expect(out).toBe("ok");
    expect(seen).toEqual(["shared-1", "shared-2"]);
  });

  it("reaches the third shared key when the first two are rate-limited", async () => {
    const seen: string[] = [];
    const out = await withGroqKey("shared-1", async (key) => {
      seen.push(key);
      if (key !== "shared-3") throw rateLimit();
      return "ok";
    });
    expect(out).toBe("ok");
    expect(seen).toEqual(["shared-1", "shared-2", "shared-3"]);
  });

  it("treats the third shared key as shared: a call starting on it fails over to the others", async () => {
    const seen: string[] = [];
    await withGroqKey("shared-3", async (key) => { seen.push(key); if (key === "shared-3") throw rateLimit(); return "ok"; });
    expect(seen).toEqual(["shared-3", "shared-1"]);
  });

  it("does not fail over a user's own key (BYOK keys are not in the pool)", async () => {
    const run = vi.fn(async () => { throw rateLimit(); });
    await expect(withGroqKey("users-own-key", run)).rejects.toThrow("429");
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith("users-own-key", true);
  });

  it("does not fail over on errors that are not rate limits", async () => {
    const run = vi.fn(async () => { throw new Error("bad audio"); });
    await expect(withGroqKey("shared-1", run)).rejects.toThrow("bad audio");
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("skips a key that is known to be exhausted on the next call", async () => {
    await withGroqKey("shared-1", async (k) => { if (k === "shared-1") throw rateLimit(); return "ok"; });
    const seen: string[] = [];
    await withGroqKey("shared-1", async (k) => { seen.push(k); return "ok"; });
    expect(seen).toEqual(["shared-2"]);
  });

  it("gives up with the last rate-limit error when both shared keys are exhausted", async () => {
    await expect(withGroqKey("shared-1", async () => { throw rateLimit(); })).rejects.toThrow("429");
  });
});
