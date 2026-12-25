const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { waitForServer } = require("../dist/main/auth/serverAwake.js");

async function server(t, answer) {
  let n = 0;
  const s = http.createServer((_q, r) => { const status = answer(++n); if (status) { r.statusCode = status; r.end("{}"); } });
  await new Promise(ok => s.listen(0, "127.0.0.1", ok));
  t.after(() => { s.closeAllConnections(); s.close(); });
  return { origin: `http://127.0.0.1:${s.address().port}`, asked: () => n };
}
const fast = { totalMs: 600, tryMs: 100, pauseMs: 20 };

test("sign-in waits for a sleeping server: errors first, then no answer, then awake", async t => {
  const s = await server(t, n => (n === 1 ? 503 : n === 2 ? 0 : 200));
  await waitForServer(s.origin, fast);
  assert.equal(s.asked(), 3);
});
test("a server that is awake, or too old to have the check, costs one request", async t => {
  for (const status of [200, 404]) {
    const s = await server(t, () => status);
    await waitForServer(s.origin, fast);
    assert.equal(s.asked(), 1);
  }
});
test("no server at all is reported as such, and in time", async () => {
  const began = Date.now();
  await assert.rejects(waitForServer("http://127.0.0.1:1", fast), /server_unreachable/);
  assert.ok(Date.now() - began < 1500);
});
test("a server that stays unwell does not block the sign-in", async t => {
  await waitForServer((await server(t, () => 503)).origin, fast);
});
