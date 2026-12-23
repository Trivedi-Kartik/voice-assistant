import { describe, expect, it, vi } from "vitest";
import {
  addGroqSeconds,
  addGroqTokens,
  collectTurnUsage,
  markTurnComplete,
} from "./turnUsage.js";

describe("collectTurnUsage", () => {
  it("sums token counts, rounds each transcription duration up, and counts completion once", async () => {
    const report = vi.fn();

    await collectTurnUsage(async () => {
      addGroqTokens({ prompt_tokens: 4, completion_tokens: 2 });
      addGroqTokens({ prompt_tokens: 6, completion_tokens: 3 });
      addGroqSeconds(1.1);
      addGroqSeconds(0.2);
      markTurnComplete();
      markTurnComplete();
    }, report);

    expect(report).toHaveBeenCalledExactlyOnceWith({
      tokensIn: 10,
      tokensOut: 5,
      sttSeconds: 3,
      turnCount: 1,
    });
  });

  it("ignores invalid usage fields while retaining valid fields from the same response", async () => {
    const report = vi.fn();

    await collectTurnUsage(async () => {
      for (const invalid of [-1, Infinity, NaN, "3", null, undefined]) {
        addGroqTokens({ prompt_tokens: invalid, completion_tokens: invalid });
        addGroqSeconds(invalid);
      }
      addGroqTokens({ prompt_tokens: 0.5, completion_tokens: 2 });
      addGroqTokens({ prompt_tokens: 3, completion_tokens: 0.5 });
      addGroqTokens(null);
    }, report);

    expect(report).toHaveBeenCalledExactlyOnceWith({
      tokensIn: 3,
      tokensOut: 2,
      sttSeconds: 0,
      turnCount: 0,
    });
  });

  it("isolates usage from overlapping asynchronous turns", async () => {
    const reportFirst = vi.fn();
    const reportSecond = vi.fn();
    let releaseFirst!: () => void;
    const pauseFirst = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const first = collectTurnUsage(async () => {
      addGroqTokens({ prompt_tokens: 7 });
      await pauseFirst;
      addGroqSeconds(1.1);
      markTurnComplete();
    }, reportFirst);

    await collectTurnUsage(async () => {
      await Promise.resolve();
      addGroqTokens({ completion_tokens: 5 });
      addGroqSeconds(3);
    }, reportSecond);
    releaseFirst();
    await first;

    expect(reportFirst).toHaveBeenCalledExactlyOnceWith({
      tokensIn: 7,
      tokensOut: 0,
      sttSeconds: 2,
      turnCount: 1,
    });
    expect(reportSecond).toHaveBeenCalledExactlyOnceWith({
      tokensIn: 0,
      tokensOut: 5,
      sttSeconds: 3,
      turnCount: 0,
    });
  });

  it("reports partial usage and preserves the original work error", async () => {
    const report = vi.fn();
    const error = new Error("turn failed");

    await expect(collectTurnUsage(async () => {
      addGroqTokens({ prompt_tokens: 7, completion_tokens: 3 });
      addGroqSeconds(1.1);
      throw error;
    }, report)).rejects.toBe(error);

    expect(report).toHaveBeenCalledExactlyOnceWith({
      tokensIn: 7,
      tokensOut: 3,
      sttSeconds: 2,
      turnCount: 0,
    });
  });

  it("skips an all-zero delta when the turn was never marked complete", async () => {
    const report = vi.fn();

    await collectTurnUsage(async () => {
      addGroqTokens({ prompt_tokens: 0, completion_tokens: 0 });
      addGroqSeconds(0);
    }, report);

    expect(report).not.toHaveBeenCalled();
  });
});
