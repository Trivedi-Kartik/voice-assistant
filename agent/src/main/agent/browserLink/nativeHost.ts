// Started by Chrome, not by Karvix: copies messages between the extension (stdin/stdout) and the running app (local
// socket). Must stay a single self-contained file: it is copied next to its settings and run with plain Node.
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const { socket, token, ids } = JSON.parse(fs.readFileSync(path.join(__dirname, "link.json"), "utf8")) as { socket: string; token: string; ids: string[] };
const quit = () => process.exit(0);
// Chrome passes the calling extension's address; it also enforces the list in the host manifest.
if (!process.argv.some((a) => ids.some((id) => a === `chrome-extension://${id}/`))) quit();

const proof = (who: string, nonce: string) => createHmac("sha256", token).update(`${who}:${nonce}`).digest("hex");
const same = (a: unknown, b: string) => typeof a === "string" && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const toChrome = (text: string) => {
  const body = Buffer.from(text, "utf8");
  if (body.length > 1_000_000) return; // Chrome's own limit
  const head = Buffer.alloc(4);
  head.writeUInt32LE(body.length);
  process.stdout.write(Buffer.concat([head, body]));
};

const app = net.connect(socket);
const nonce = randomBytes(16).toString("hex");
let linked = false;
app.on("error", quit).on("close", quit);
app.on("connect", () => app.write(JSON.stringify({ nonce }) + "\n"));
let text = "";
app.setEncoding("utf8").on("data", (d: string) => {
  text += d;
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n")) {
    const line = text.slice(0, i);
    text = text.slice(i + 1);
    if (linked) toChrome(line);
    else {
      // Both sides prove they know the token before anything is passed on.
      const hello = JSON.parse(line) as { proof?: unknown; nonce?: unknown };
      if (!same(hello.proof, proof("app", nonce)) || typeof hello.nonce !== "string") return quit();
      linked = true;
      app.write(JSON.stringify({ proof: proof("host", hello.nonce) }) + "\n");
      toChrome(JSON.stringify({ linked: true }));
    }
  }
});

let bytes = Buffer.alloc(0);
process.stdin.on("end", quit).on("data", (d: Buffer) => {
  bytes = Buffer.concat([bytes, d]);
  while (bytes.length >= 4) {
    const size = bytes.readUInt32LE(0);
    if (size > 4_000_000) return quit();
    if (bytes.length < 4 + size) return;
    const message = JSON.stringify(JSON.parse(bytes.subarray(4, 4 + size).toString("utf8"))); // one line
    bytes = bytes.subarray(4 + size);
    if (linked) app.write(message + "\n");
  }
});
