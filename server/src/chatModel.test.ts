import { describe, it, expect, vi, afterEach } from "vitest";

// Groq's free daily token limit belongs to the organization, so a second key from the same account does not help. A manual
// override lets a different model (with its own daily quota) be used for testing; the default never changes by itself.
describe("chat model setting", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

  it("defaults to gpt-oss-120b", async () => {
    vi.stubEnv("GROQ_CHAT_MODEL", "");
    vi.resetModules();
    const { DEFAULT_CHAT_MODEL } = await import("./llm.js");
    expect(DEFAULT_CHAT_MODEL).toBe("openai/gpt-oss-120b");
  });

  it("uses GROQ_CHAT_MODEL when it is set explicitly", async () => {
    vi.stubEnv("GROQ_CHAT_MODEL", "openai/gpt-oss-20b");
    vi.resetModules();
    const { DEFAULT_CHAT_MODEL } = await import("./llm.js");
    expect(DEFAULT_CHAT_MODEL).toBe("openai/gpt-oss-20b");
  });
});
