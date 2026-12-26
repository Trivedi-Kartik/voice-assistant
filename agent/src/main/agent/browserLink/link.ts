// The app's end of the link to the Karvix browser extension: a socket only this user can open, and a token both ends must
// prove they know. Pure Node (no Electron) so the device tests run it directly.
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { EXTENSION_IDS } from "./extensionId.js";

export type LinkReply = { ok: boolean; code?: string } & Record<string, unknown>;
type Client = { socket: net.Socket; waiting: Map<number, (r: LinkReply) => void>; touched: number };

const REQUEST_TIMEOUT = 25_000;
const MAX_LINE = 4_000_000;
let server: net.Server | undefined;
let token = "";
let nextId = 1;
let order = 0;
const clients = new Set<Client>();

export const socketPath = (dir: string) =>
  process.platform === "win32" ? `\\\\.\\pipe\\karvix-${createHash("sha256").update(dir).digest("hex").slice(0, 24)}` : path.join(dir, "link.sock");
const proof = (who: string, nonce: string) => createHmac("sha256", token).update(`${who}:${nonce}`).digest("hex");

export function linkConnected(): boolean {
  return clients.size > 0;
}

export async function startLink(dir: string): Promise<void> {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (process.platform !== "win32") fs.chmodSync(dir, 0o700);
  token = randomBytes(32).toString("hex"); // new at every start
  const at = socketPath(dir);
  fs.writeFileSync(path.join(dir, "link.json"), JSON.stringify({ socket: at, token, ids: EXTENSION_IDS }), { mode: 0o600 });
  if (process.platform !== "win32") fs.rmSync(at, { force: true });
  server = net.createServer(accept);
  await new Promise<void>((resolve, reject) => server!.once("error", reject).listen(at, resolve));
}

export async function stopLink(): Promise<void> {
  for (const c of clients) c.socket.destroy();
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = undefined;
}

function accept(socket: net.Socket): void {
  const client: Client = { socket, waiting: new Map(), touched: 0 };
  const nonce = randomBytes(16).toString("hex");
  let stage: "hello" | "proof" | "linked" = "hello";
  let text = "";
  const late = setTimeout(() => stage !== "linked" && socket.destroy(), 5000);
  socket.setEncoding("utf8");
  socket.on("error", () => undefined);
  socket.on("close", () => {
    clearTimeout(late);
    clients.delete(client);
    for (const done of client.waiting.values()) done({ ok: false, code: "closed" });
  });
  socket.on("data", (d: string) => {
    text += d;
    if (text.length > (stage === "linked" ? MAX_LINE : 1000)) return void socket.destroy();
    for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n")) {
      let m: Record<string, unknown>;
      try {
        m = JSON.parse(text.slice(0, i)) as Record<string, unknown>;
      } catch {
        return void socket.destroy();
      }
      text = text.slice(i + 1);
      if (stage === "hello") {
        if (typeof m.nonce !== "string") return void socket.destroy();
        socket.write(JSON.stringify({ proof: proof("app", m.nonce), nonce }) + "\n");
        stage = "proof";
      } else if (stage === "proof") {
        const want = Buffer.from(proof("host", nonce));
        const got = Buffer.from(typeof m.proof === "string" ? m.proof : "");
        if (got.length !== want.length || !timingSafeEqual(got, want)) return void socket.destroy();
        stage = "linked";
        client.touched = ++order;
        clients.add(client);
      } else if (m.focus === true) client.touched = ++order;
      else if (typeof m.id === "number") {
        const done = client.waiting.get(m.id);
        client.waiting.delete(m.id);
        done?.({ ...m, ok: m.ok === true } as LinkReply);
      }
    }
  });
}

// A task stays with the browser it started in; a new one goes to the browser the user touched last.
export function currentClient(): object | undefined {
  return [...clients].sort((a, b) => b.touched - a.touched)[0];
}

export function ask(message: Record<string, unknown>, to: object | undefined = currentClient(), wait = REQUEST_TIMEOUT): Promise<LinkReply> {
  const client = to as Client | undefined;
  if (!client || !clients.has(client)) return Promise.resolve({ ok: false, code: "closed" });
  const id = nextId++;
  return new Promise((resolve) => {
    const timer = setTimeout(() => { client.waiting.delete(id); resolve({ ok: false, code: "timeout" }); }, wait);
    client.waiting.set(id, (r) => { clearTimeout(timer); resolve(r); });
    client.socket.write(JSON.stringify({ ...message, id }) + "\n");
  });
}
