import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The real Groq SDK against a local server: what matters is how long a limited key holds up the user.
vi.mock("./env.js", () => ({ env: { groqApiKey: "k1", groqApiKey2: "k2", groqApiKey3: "k3" } }));
let server: Server;
let seen: string[] = [];
let answer: (key: string, n: number) => { status: number; retryAfter?: string } = () => ({ status: 200 });
beforeAll(async () => {
  server = createServer((req, res) => {
    req.resume();
    const key = String(req.headers.authorization).replace("Bearer ", "");
    seen.push(key);
    const a = answer(key, seen.length);
    res.writeHead(a.status, { "content-type": "application/json", ...(a.retryAfter && { "retry-after": a.retryAfter }) });
    res.end(JSON.stringify(a.status !== 200 ? { error: { message: "limited" } } : req.url?.includes("audio") ? { text: "hello there", duration: 1, segments: [] } : { choices: [{ message: { content: "ok" } }] }));
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  process.env.GROQ_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { delete process.env.GROQ_BASE_URL; server.close(); });
const { __resetExhausted } = await import("./groqPool.js");
beforeEach(() => { seen = []; __resetExhausted(); answer = () => ({ status: 200 }); });
const { runLlmStep } = await import("./llm.js");
const { transcribeAudio } = await import("./stt.js");
const ask = () => runLlmStep("k1", [{ role: "user", content: "hi" }], []);

describe("a limited shared key does not hold up the user", () => {
  it.each([["chat", ask], ["speech", () => transcribeAudio("k1", Buffer.from("x"), "en")]] as const)("%s switches key at once", async (_name, call) => {
    answer = (key) => (key === "k1" ? { status: 429, retryAfter: "3" } : { status: 200 });
    const t = Date.now();
    await call();
    expect(Date.now() - t).toBeLessThan(1500);
    expect(seen).toEqual(["k1", "k2"]);
  });

  it("uses a key again as soon as its short limit is over, not an hour later", async () => {
    answer = (key) => (key === "k1" ? { status: 429, retryAfter: "1" } : { status: 200 });
    await ask();
    answer = () => ({ status: 200 });
    await ask();
    expect(seen).toEqual(["k1", "k2", "k2"]); // still resting
    await new Promise((r) => setTimeout(r, 1100));
    await ask();
    expect(seen.at(-1)).toBe("k1");
  });

  it("with every key limited for long, fails quickly instead of waiting in silence", async () => {
    answer = () => ({ status: 429, retryAfter: "40" });
    const t = Date.now();
    await expect(ask()).rejects.toThrow();
    expect(Date.now() - t).toBeLessThan(1500);
    expect(seen).toEqual(["k1", "k2", "k3"]);
  });

  it("waits for a resting key that is nearly free instead of reporting the longer wait of the others", async () => {
    answer = (key) => (key === "k1" ? { status: 429, retryAfter: "1" } : { status: 200 });
    await ask();
    answer = (key) => (key === "k1" ? { status: 200 } : { status: 429, retryAfter: "40" });
    await expect(ask()).resolves.toBeTruthy();
    expect(seen).toEqual(["k1", "k2", "k2", "k3", "k1"]);
  });

  it("reports the shortest wait when every key is limited for long", async () => {
    answer = (key) => ({ status: 429, retryAfter: key === "k2" ? "20" : "40" });
    await expect(ask()).rejects.toMatchObject({ headers: { "retry-after": "20" } });
  });

  it("does not add up many short waits", async () => {
    answer = () => ({ status: 429, retryAfter: "4" });
    const t = Date.now();
    await expect(runLlmStep("own-key", [{ role: "user", content: "hi" }], [])).rejects.toThrow();
    expect(Date.now() - t).toBeLessThan(10_000);
    expect(seen).toEqual(["own-key", "own-key", "own-key"]);
  }, 15_000);

  it("tries once more after a fault at Groq", async () => {
    answer = (_key, n) => ({ status: n === 1 ? 503 : 200 });
    await ask();
    expect(seen).toEqual(["k1", "k1"]);
  });
});
