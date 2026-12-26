import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import bcrypt from "bcryptjs";

// Route-level tests for POST /auth/signup and /auth/login with the real router, real bcrypt, real
// JWT and real refresh-token hashing. Only the database, Redis (rate limiter) and env are replaced.
// No network, Postgres or Redis is touched.

vi.mock("../env.js", () => ({
  env: {
    jwtSecret: "routes-test-jwt-secret",
    jwtAccessTtlSeconds: 900,
    refreshTokenTtlDays: 30,
    byokEncryptionKey: Buffer.alloc(32, 9).toString("base64"),
    groqApiKey: "unused",
    databaseUrl: "postgres://unused",
    redisUrl: "redis://unused",
    dailyTurnCap: 25,
    pcTaskDailyCap: 5,
  },
}));

vi.mock("../redis.js", () => ({
  redis: {
    set: vi.fn(async () => "OK"),
    incr: vi.fn(async () => 1), // never over the limit
    ttl: vi.fn(async () => 60),
    get: vi.fn(async () => null),
  },
}));

// The fake database. `devices` maps a device id to its owner; `users` is keyed by email.
const fakeDb = vi.hoisted(() => ({
  users: new Map<string, { id: string; email: string; passwordHash: string; language: string }>(),
  devices: new Map<string, { id: string; userId: string; capabilities: unknown }>(),
}));

vi.mock("../db.js", () => {
  const device = {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => fakeDb.devices.get(where.id) ?? null),
    // Scoped by owner, exactly as the production query in upsertDevice (id AND userId).
    updateMany: vi.fn(async ({ where, data }: { where: { id: string; userId: string }; data: { capabilities: unknown } }) => {
      const row = fakeDb.devices.get(where.id);
      if (!row || row.userId !== where.userId) return { count: 0 };
      row.capabilities = data.capabilities;
      return { count: 1 };
    }),
    create: vi.fn(async ({ data }: { data: { id: string; userId: string; capabilities: unknown } }) => {
      fakeDb.devices.set(data.id, { id: data.id, userId: data.userId, capabilities: data.capabilities });
      return data;
    }),
  };
  const user = {
    findUnique: vi.fn(async ({ where }: { where: { email: string } }) => fakeDb.users.get(where.email) ?? null),
    create: vi.fn(async ({ data }: { data: { email: string; passwordHash: string } }) => {
      const row = { id: `user-${fakeDb.users.size + 1}`, email: data.email, passwordHash: data.passwordHash, language: "en" };
      fakeDb.users.set(data.email, row);
      return row;
    }),
  };
  const refreshToken = { create: vi.fn(async () => ({ id: "rt-1" })) };
  return { db: { device, user, refreshToken, usageEvent: { findUnique: vi.fn() },
    memoryFact: { findMany: vi.fn(), deleteMany: vi.fn() }, task: { findMany: vi.fn() } } };
});

import { authRouter } from "./routes.js";
import { signAccessToken } from "./jwt.js";
import { db } from "../db.js";

const ALICE_DEVICE = "11111111-1111-4111-8111-111111111111";
const BOB_DEVICE = "22222222-2222-4222-8222-222222222222";

it("returns bounded Activity for the authenticated account without private step details", async () => {
  const url = base + "/auth/me/activity?userId=user-bob";
  const lookup = vi.mocked(db.task.findMany);
  const headers = { Authorization: "Bearer " + signAccessToken({ userId: "user-alice", deviceId: ALICE_DEVICE }) };
  expect((await fetch(url)).status).toBe(401);
  expect(lookup).not.toHaveBeenCalled();
  const startedAt = new Date("2026-12-20T10:00:00Z");
  const row = (id: string, status: string, steps: { toolName: string; resultOk: boolean | null }[]) =>
    ({ id, status, startedAt, goal: "PRIVATE", userId: "user-alice", steps });
  const ok = { toolName: "set_reminder", resultOk: true, resultMessage: "PRIVATE" };
  lookup.mockResolvedValueOnce([
    row("a", "completed", [ok]),
    row("b", "failed", [ok, { toolName: "open_app", resultOk: false }]),
    row("c", "paused", []),
    row("d", "cancelled", []),
    row("e", "completed", [{ toolName: "pc_task", resultOk: true }]),
    row("f", "completed", Array(13).fill(ok)),
    row("g", "completed", [{ toolName: "PRIVATE", resultOk: true }]),
    row("h", "completed", []),
  ] as never);
  const res = await fetch(url, { headers });
  expect(res.headers.get("cache-control")).toContain("no-store");
  const result = await res.json() as Array<{ outcome: string; actions: unknown[]; truncated: boolean }>;
  expect(result.map((item: { outcome: string }) => item.outcome)).toEqual([
    "completed", "partial", "blocked", "stopped", "unknown", "unknown", "unknown", "unknown",
  ]);
  expect(result[0]).toEqual({ id: "a", startedAt: startedAt.toISOString(), outcome: "completed",
    answered: false, actions: [{ name: "set_reminder", ok: true }], truncated: false });
  expect((result as unknown as { answered: boolean }[]).map((item) => item.answered)).toEqual([...Array(7).fill(false), true]);
  expect(result[4].actions).toEqual([{ name: "pc_task", ok: null }]);
  expect(result[5].truncated).toBe(true);
  expect(result[5].actions).toHaveLength(12);
  expect(JSON.stringify(result)).not.toContain("PRIVATE");
  expect(lookup).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "user-alice" }, take: 20 }));
  expect(lookup.mock.calls[0][0]?.select).not.toHaveProperty("goal");
  lookup.mockResolvedValueOnce([]);
  const bob = { Authorization: "Bearer " + signAccessToken({ userId: "user-bob", deviceId: BOB_DEVICE }) };
  expect(await (await fetch(base + "/auth/me/activity?userId=user-alice", { headers: bob })).json()).toEqual([]);
  expect(lookup.mock.lastCall?.[0]?.where).toEqual({ userId: "user-bob" });
});

it("saved memories are private, paginated and deletable only by their owner", async () => {
  const url = base + "/auth/me/memories";
  const id = "00000000-0000-4000-8000-000000000001";
  const list = vi.mocked(db.memoryFact.findMany);
  const remove = vi.mocked(db.memoryFact.deleteMany);
  const headers = { Authorization: "Bearer " + signAccessToken({userId:"user-alice", deviceId:ALICE_DEVICE}) };
  expect((await fetch(url)).status).toBe(401);
  expect((await fetch(url + "/" + id, {method:"DELETE"})).status).toBe(401);
  expect((await fetch(url + "?after=wrong", {headers})).status).toBe(400);
  expect((await fetch(url + "/wrong", {headers,method:"DELETE"})).status).toBe(400);
  expect(list).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();

  const rows = Array.from({length:21}, (_,i) => ({
    id: id.slice(0,-2) + String(i+1).padStart(2,"0"), factText:"Preference " + i, userId:"user-alice", sourceMessageId:"private",
  }));
  list.mockResolvedValueOnce(rows as never).mockResolvedValueOnce([]);
  const first = await fetch(url + "?userId=user-bob", {headers});
  expect(first.headers.get("cache-control")).toContain("no-store");
  expect(await first.json()).toEqual({items:rows.slice(0,20).map(({id,factText}) => ({id,factText})),next:rows[19].id});
  expect(list).toHaveBeenCalledWith({where:{userId:"user-alice"},select:{id:true,factText:true},take:21,orderBy:{id:"asc"}});
  expect(await (await fetch(url + "?after=" + id,{headers})).json()).toEqual({items:[], next:null});
  expect(list.mock.calls[1][0]?.where).toEqual({userId:"user-alice",id:{gt:id}});
  list.mockResolvedValueOnce([]);
  expect((await fetch(url + "?id=" + id, {headers})).status).toBe(200);
  expect(list.mock.calls[2][0]?.where).toEqual({userId:"user-alice",id});

  remove.mockResolvedValueOnce({count:0}).mockResolvedValueOnce({count:1});
  const forget = () => fetch(url + "/" + id + "?userId=user-bob", {headers,method:"DELETE"});
  expect((await forget()).status).toBe(404);
  expect((await forget()).status).toBe(204);
  expect(remove).toHaveBeenCalledWith({where:{id,userId:"user-alice"}});
});

it("daily usage requires authentication and selects only this user's UTC totals", async () => {
  const url = base + "/auth/me/usage?userId=user-bob";
  const lookup = vi.mocked(db.usageEvent.findUnique);
  lookup.mockReset();
  expect((await fetch(url)).status).toBe(401);
  expect(lookup).not.toHaveBeenCalled();
  const get = (userId: string, deviceId: string) => fetch(url, {
    headers: { Authorization: "Bearer " + signAccessToken({userId, deviceId}) },
  });
  const counts = {turnCount: 3, groqSttSeconds: 25, groqTokensIn: 1200, groqTokensOut: 80};
  lookup.mockResolvedValueOnce({...counts, userId:"user-alice", id:"internal"} as never).mockResolvedValueOnce(null);
  const day = new Date().toISOString().slice(0,10);
  const alice = await get("user-alice", ALICE_DEVICE);
  expect(alice.status).toBe(200);
  expect(alice.headers.get("cache-control")).toContain("no-store");
  expect(await alice.json()).toEqual({day, ...counts});
  const bob = await get("user-bob", BOB_DEVICE);
  expect(await bob.json()).toEqual({day, turnCount:0, groqSttSeconds:0, groqTokensIn:0, groqTokensOut:0});
  expect(lookup.mock.calls.map(([q]) => q.where.userId_day)).toEqual(
    ["user-alice","user-bob"].map(userId => ({userId,day:new Date(day)})));
});
const PASSWORD = "correct-horse-battery";

let server: http.Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use("/auth", express.json(), authRouter);
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(async () => {
  fakeDb.users.clear();
  fakeDb.devices.clear();
  vi.mocked(db.refreshToken.create).mockClear();
  vi.mocked(db.user.create).mockClear();
  vi.mocked(db.device.updateMany).mockClear();
  // alice registered first and owns ALICE_DEVICE; bob has his own account and device.
  fakeDb.users.set("alice@example.com", {
    id: "user-alice", email: "alice@example.com", passwordHash: await bcrypt.hash(PASSWORD, 4), language: "en",
  });
  fakeDb.users.set("bob@example.com", {
    id: "user-bob", email: "bob@example.com", passwordHash: await bcrypt.hash(PASSWORD, 4), language: "en",
  });
  fakeDb.devices.set(ALICE_DEVICE, { id: ALICE_DEVICE, userId: "user-alice", capabilities: ["open_app"] });
  fakeDb.devices.set(BOB_DEVICE, { id: BOB_DEVICE, userId: "user-bob", capabilities: ["web_search"] });
});

async function post(path: string, body: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

const creds = (email: string, deviceId: string, capabilities: string[] = ["open_app"]) => ({
  email,
  password: PASSWORD,
  deviceId,
  deviceName: "test laptop",
  platform: "linux",
  capabilities,
});

describe("POST /auth/login device ownership", () => {
  it("refuses a device id that belongs to another account: 409, no tokens, and the foreign row is untouched", async () => {
    // bob presents alice's device id with his own correct password.
    const res = await post("/auth/login", creds("bob@example.com", ALICE_DEVICE, ["web_search", "close_app"]));

    expect(res.status).toBe(409);
    expect(res.json).toEqual({ error: "device_belongs_to_another_account" });
    expect(res.json).not.toHaveProperty("accessToken");
    expect(db.refreshToken.create).not.toHaveBeenCalled();
    // The row keeps alice's owner and capabilities: bob's request must not rewrite them.
    expect(fakeDb.devices.get(ALICE_DEVICE)).toEqual({ id: ALICE_DEVICE, userId: "user-alice", capabilities: ["open_app"] });
  });

  it("logs in on the user's own device and refreshes its capabilities", async () => {
    const res = await post("/auth/login", creds("alice@example.com", ALICE_DEVICE, ["open_app", "open_url"]));

    expect(res.status).toBe(200);
    expect(typeof res.json.accessToken).toBe("string");
    expect(typeof res.json.refreshToken).toBe("string");
    expect(fakeDb.devices.get(ALICE_DEVICE)?.capabilities).toEqual(["open_app", "open_url"]);
    expect(fakeDb.devices.get(ALICE_DEVICE)?.userId).toBe("user-alice");
  });

  it("does not check the device when the password is wrong (no device oracle before authentication)", async () => {
    const res = await post("/auth/login", { ...creds("bob@example.com", ALICE_DEVICE), password: "wrong-password-1" });

    expect(res.status).toBe(401);
    expect(res.json).toEqual({ error: "invalid_credentials" });
    expect(db.device.updateMany).not.toHaveBeenCalled();
  });

  it("creates a brand-new device for the user", async () => {
    const fresh = "33333333-3333-4333-8333-333333333333";
    const res = await post("/auth/login", creds("bob@example.com", fresh));

    expect(res.status).toBe(200);
    expect(fakeDb.devices.get(fresh)?.userId).toBe("user-bob");
  });
});

describe("POST /auth/signup device ownership", () => {
  it("refuses a signup that names an existing device, and creates no account", async () => {
    const res = await post("/auth/signup", creds("mallory@example.com", ALICE_DEVICE));

    expect(res.status).toBe(409);
    expect(res.json).toEqual({ error: "device_belongs_to_another_account" });
    expect(db.user.create).not.toHaveBeenCalled();
    expect(fakeDb.users.has("mallory@example.com")).toBe(false);
    expect(fakeDb.devices.get(ALICE_DEVICE)?.userId).toBe("user-alice");
  });

  it("signs up a new user on a new device", async () => {
    const fresh = "44444444-4444-4444-8444-444444444444";
    const res = await post("/auth/signup", creds("carol@example.com", fresh));

    expect(res.status).toBe(201);
    expect(fakeDb.devices.get(fresh)?.userId).toBe("user-3");
  });
});
