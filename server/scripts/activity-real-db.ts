// Real-database check for recent Activity. Run through scripts/activity-real-db.sh, which points
// DATABASE_URL at a disposable container. Never run this against a shared database.
import assert from "node:assert/strict";
import { db } from "../src/db.js";
import { listActivity } from "../src/tasks/activity.js";
import { findUncertainStep, findVerifiedStep } from "../src/tasks/stepLedger.js";

// This script creates and deletes users: refuse anything but the local disposable container.
const target = new URL(process.env.DATABASE_URL ?? "postgresql://missing");
assert.ok(["127.0.0.1", "localhost"].includes(target.hostname) && target.pathname === "/karvix_test",
  "activity-real-db only runs against a local karvix_test database");

async function account(name: string) {
  const user = await db.user.create({ data: { email: `${name}@fixture.test`, passwordHash: "x" } });
  const device = await db.device.create({ data: { userId: user.id, deviceName: name, platform: "linux" } });
  const conversation = await db.conversation.create({ data: { userId: user.id, deviceId: device.id } });
  return { user, device, conversation };
}

type Step = { kind: string; toolName: string | null; resultOk: boolean | null };
async function task(a: Awaited<ReturnType<typeof account>>, status: string, minute: number, steps: Step[]) {
  return db.task.create({ data: {
    userId: a.user.id, deviceId: a.device.id, conversationId: a.conversation.id, status,
    goal: "PRIVATE transcript", startedAt: new Date(Date.UTC(2026, 11, 20, 10, minute)),
    steps: { create: steps.map((s, i) => ({ stepIndex: i, resultMessage: "PRIVATE message", ...s })) },
  } });
}
const call = (toolName: string, resultOk: boolean | null): Step => ({ kind: "tool_call", toolName, resultOk });

async function verifyConcurrentActivity() {
  const accounts = await Promise.all(Array.from({ length: 8 }, (_, i) => account(`concurrent-${i}`)));
  const latencies: number[] = [];
  await Promise.all(accounts.map(async (fixture, index) => {
    const expectedIds: string[] = [];
    for (let i = 0; i < 24 + index; i++) {
      const resultOk = (i + index) % 3 !== 0;
      const row = await task(fixture, resultOk ? "completed" : "failed", i, [call("set_reminder", resultOk)]);
      expectedIds.unshift(row.id);
      const start = performance.now();
      const rows = await listActivity(fixture.user.id);
      latencies.push(performance.now() - start);
      assert.deepEqual(rows.map(item => item.id), expectedIds.slice(0, 20), "only this account's newest rows");
      assert.equal(rows[0].outcome, resultOk ? "completed" : "unknown");
      assert.deepEqual(rows[0].actions, [{ name: "set_reminder", ok: resultOk }]);
    }
  }));
  latencies.sort((a, b) => a - b);
  console.log(JSON.stringify({
    concurrentAccounts: accounts.length, reads: latencies.length, writes: latencies.length,
    readP95Ms: Math.round(latencies[Math.ceil(latencies.length * 0.95) - 1]),
  }));
}

async function main() {
  const alice = await account("alice");
  const bob = await account("bob");
  await task(alice, "completed", 1, [call("set_reminder", true)]);
  await task(alice, "failed", 2, [call("set_reminder", true), call("open_app", false)]);
  await task(alice, "paused", 3, [{ kind: "confirmation_gate", toolName: "close_app", resultOk: null }]);
  await task(alice, "cancelled", 4, []);
  await task(alice, "completed", 5, [call("pc_task", true)]);
  await task(alice, "completed", 6, [call("set_reminder", true), { kind: "assistant_text", toolName: null, resultOk: null }]);
  await task(alice, "completed", 8, [{ kind: "assistant_text", toolName: null, resultOk: true }]);
  await task(bob, "completed", 7, [call("open_url", true)]);
  for (let i = 0; i < 25; i++) await task(bob, "completed", 20 + i, [call("open_app", true)]);

  const a = await listActivity(alice.user.id);
  assert.deepEqual(a.map(x => x.outcome), ["unknown", "completed", "unknown", "stopped", "blocked", "partial", "completed"]);
  assert.deepEqual(a.map(x => x.answered), [true, false, false, false, false, false, false], "only the plain answer is answered");
  assert.equal(a.length, 7, "alice sees only her own seven tasks");
  assert.deepEqual(a[2].actions, [{ name: "pc_task", ok: null }], "wrapper success is not proof");
  assert.deepEqual(a[4].actions, [], "confirmation gate rows are not actions");
  assert.deepEqual(a[1].actions, [{ name: "set_reminder", ok: true }], "assistant_text rows are not actions");
  assert.equal(JSON.stringify(a).includes("PRIVATE"), false, "no transcript or message text");
  assert.equal(JSON.stringify(a).includes(bob.user.id), false, "no other tenant ids");

  const b = await listActivity(bob.user.id);
  assert.equal(b.length, 20, "bounded to the 20 most recent");
  assert.ok(b.every(x => x.actions.every(y => y.name === "open_app")), "bob sees none of alice's work, and 'open_url' (his oldest) is cut off");
  assert.ok(b[0].startedAt > b[19].startedAt, "newest first");

  // V4c-2 step ledger against real Postgres: tenant scope, conversation scope, verified vs uncertain, 1-hour window.
  const key = "file:append:~/a.txt:abc123";
  const ledgerTask = await db.task.create({ data: { userId: alice.user.id, deviceId: alice.device.id, conversationId: alice.conversation.id, status: "completed", goal: "PRIVATE ledger" } });
  const step = (stepIndex: number, stepKey: string, stepVerified: boolean, createdAt?: Date) =>
    db.taskStep.create({ data: { taskId: ledgerTask.id, stepIndex, kind: "workflow_step", toolName: "file_write", resultOk: stepVerified, stepKey, stepVerified, ...(createdAt && { createdAt }) } });
  await step(1000, key, true);
  await step(1001, "file:append:~/b.txt:uncertain", false);
  await step(1002, "file:append:~/old.txt:aged", true, new Date(Date.now() - 2 * 3600_000));
  assert.equal(await findVerifiedStep(alice.user.id, alice.conversation.id, key), true, "owner and conversation match");
  assert.equal(await findVerifiedStep(bob.user.id, alice.conversation.id, key), false, "another user never matches, even with her conversation id");
  assert.equal(await findVerifiedStep(bob.user.id, bob.conversation.id, key), false, "another user's own conversation never matches");
  assert.equal(await findVerifiedStep(alice.user.id, bob.conversation.id, key), false, "same user, other conversation never matches");
  assert.equal(await findVerifiedStep(alice.user.id, alice.conversation.id, "file:append:~/b.txt:uncertain"), false, "an uncertain step is never 'verified'");
  assert.equal(await findUncertainStep(alice.user.id, alice.conversation.id, "file:append:~/b.txt:uncertain"), true);
  assert.equal(await findVerifiedStep(alice.user.id, alice.conversation.id, "file:append:~/old.txt:aged"), false, "outside the 1-hour window");
  const afterLedger = await listActivity(alice.user.id);
  assert.equal(JSON.stringify(afterLedger).includes("PRIVATE ledger"), false);
  assert.ok(afterLedger.every(x => x.actions.every(y => y.name !== "file_write")), "ledger rows are not shown as Activity actions");

  // A deleted account leaves nothing behind for anyone else.
  await db.user.delete({ where: { id: alice.user.id } });
  assert.deepEqual(await listActivity(alice.user.id), []);
  if (process.env.ACTIVITY_CONCURRENT === "1") await verifyConcurrentActivity();
  console.log("activity + step ledger real-db: ok");
}
main().then(() => db.$disconnect(), async e => { console.error(e); await db.$disconnect(); process.exit(1); });
