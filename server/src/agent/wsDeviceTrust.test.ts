import { describe, it, expect } from "vitest";
import { WsAgentDevice } from "./wsDevice.js";
import type { ServerMessage } from "../protocol.js";

// Security review 2026-12-20: "alreadyDone" is a claim only the server-side step ledger may make. A device (a separate,
// user-controlled build) must not be able to mark its own writes as "already there".
describe("WsAgentDevice.act strips server-only claims from a device reply", () => {
  async function actWith(data: unknown) {
    const sent: ServerMessage[] = [];
    const dev = new WsAgentDevice("task-1", (m) => sent.push(m));
    const pending = dev.act({ name: "file_write", args: { path: "~/a.txt", content: "x", mode: "append" } });
    const req = sent.find((m) => m.type === "agent_request") as Extract<ServerMessage, { type: "agent_request" }>;
    dev.handleResponse(req.requestId, { ok: true, message: "done", data });
    return pending;
  }
  it("removes alreadyDone but keeps the device's own verified marker", async () => {
    const r = await actWith({ writeVerified: true, alreadyDone: true });
    expect(r.data).toEqual({ writeVerified: true });
  });
  it("leaves data without the field untouched, and non-object data alone", async () => {
    expect((await actWith({ writeVerified: true })).data).toEqual({ writeVerified: true });
    expect((await actWith("text")).data).toBe("text");
    expect((await actWith(undefined)).data).toBeUndefined();
  });
});
