// Local integration test. Build both packages first. No live model or desktop observation.
const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { WebSocket, WebSocketServer } = require("ws");

test("verified PC writes across a loopback socket and real filesystem", { timeout: 15000 }, async t => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), "karvix-write-"));
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  const electron = require.resolve("electron");
  require.cache[electron] = { id: electron, filename: electron, loaded: true, exports: { app: { getPath: () => home } } };
  const { handleAgentRequest } = require("../dist/main/agent/agentHost.js");
  const { AgentRunner } = await import("../../server/dist/agent/runner.js");
  const { WsAgentDevice } = await import("../../server/dist/agent/wsDevice.js");
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  t.after(() => { for (const peer of server.clients) peer.terminate(); server.close(); });
  await once(server, "listening");
  const connection = once(server, "connection");
  const client = new WebSocket("ws://127.0.0.1:" + server.address().port);
  t.after(() => client.terminate());
  const [peer] = await connection;
  const device = new WsAgentDevice("fixture", msg => peer.send(JSON.stringify(msg)));
  peer.on("message", raw => {
    const msg = JSON.parse(raw);
    assert.equal(msg.taskId, "fixture");
    device.handleResponse(msg.requestId, msg.result);
  });
  let scenario, writes, priorReceipt;
  client.on("message", async raw => {
    const msg = JSON.parse(raw);
    if (msg.kind === "observe") {
      client.send(JSON.stringify({ taskId: msg.taskId, requestId: msg.requestId, result: { platform: process.platform } }));
      return;
    }
    assert.equal(msg.action.name, "file_write");
    await handleAgentRequest(msg, reply => {
      if (reply.result.ok) {
        writes++;
        assert.deepEqual(reply.result.data, { writeVerified: true });
        assert.ok(!JSON.stringify(reply).includes("私のメモ"));
        if (scenario === "stale") {
          // A valid receipt from an earlier request must not rescue this missing proof.
          assert.notEqual(priorReceipt.requestId, reply.requestId);
          client.send(JSON.stringify(priorReceipt));
        }
        if (scenario === "legacy" || scenario === "stale") delete reply.result.data;
        else priorReceipt = reply;
        if (scenario === "lost") return device.abort();
      }
      client.send(JSON.stringify(reply));
    });
  });

  for (scenario of ["create", "append", "overwrite", "legacy", "stale", "lost", "replaced"]) {
    await t.test(scenario, async () => {
      const file = path.join(home, scenario + ".txt");
      const mode = scenario === "replaced" ? "overwrite" : ["create", "overwrite"].includes(scenario) ? scenario : "append";
      const content = "私のメモ ☕";
      const initial = content + "\n" + "a".repeat(256 * 1024);
      if (mode !== "create") await fs.writeFile(file, initial);
      writes = 0;
      let steps = 0;
      const planner = { async next() {
        const id = String(++steps);
        const action = steps === 1 ? { name: "file_write", args: { path: path.basename(file), content, mode } }
          : { name: "done", args: { summary: "Saved" } };
        return { kind: "action", action, toolCallId: id, assistant: { role: "assistant", content: "",
          tool_calls: [{ id, type: "function", function: { name: action.name, arguments: JSON.stringify(action.args) } }] } };
      } };
      const runner = new AgentRunner({ id: "fixture", goal: "save notes", language: "en", device, planner });
      let outcome = await runner.start();
      if (mode === "overwrite") {
        assert.equal(outcome.kind, "confirm");
        assert.equal(await fs.readFile(file, "utf8"), initial);
        if (scenario === "replaced") {
          await fs.rename(file, file + ".old");
          await fs.writeFile(file, "New work in another editor");
        }
        outcome = await runner.resumeWithConfirmation(true);
      }
      if (scenario === "replaced") {
        assert.equal(await fs.readFile(file, "utf8"), "New work in another editor");
        assert.equal(outcome.code, "unverified_write");
        assert.equal(writes, 0);
        return;
      }
      const uncertain = ["legacy", "stale", "lost"].includes(scenario);
      assert.equal(outcome.kind, uncertain ? "failed" : "done");
      if (uncertain) assert.equal(outcome.code, "unverified_write");
      assert.equal(steps, uncertain ? 1 : 2);
      assert.equal(writes, 1);
      assert.equal(await fs.readFile(file, "utf8"), mode === "append" ? initial + "\n" + content : content);
    });
  }
});
