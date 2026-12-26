import { describe, it, expect } from "vitest";
import { SYSTEM_PROMPT } from "./session.js";

// Found 2026-12-12 by the live beta matrix (P7): the assistant said "I can send a WhatsApp message". There is no tool
// for sending messages, so the prompt must say so plainly.
describe("system prompt: what Karvix cannot do", () => {
  it("says it cannot send messages, calls or chat posts, and must not promise to", () => {
    expect(SYSTEM_PROMPT).toMatch(/cannot send messages or emails/);
    expect(SYSTEM_PROMPT).toMatch(/WhatsApp/);
    expect(SYSTEM_PROMPT).toMatch(/never say you will or can send it/);
  });
});
