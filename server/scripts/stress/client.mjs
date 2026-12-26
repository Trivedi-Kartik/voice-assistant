// A device as the desktop app drives it: HTTP sign-up/login/refresh, single-use WS ticket, real WebSocket, client_hello,
// audio_chunk frames + audio_end, tool_call -> tool_result. Audio bytes are synthetic (a WebM header plus filler and a
// marker the FAKE MODEL's STT reads back); the server path they travel is the real one.
import WebSocket from "ws";
import { randomUUID } from "node:crypto";

export function makeRng(seed) {
  let s = seed >>> 0;
  const next = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { next, int: (a, b) => a + Math.floor(next() * (b - a)), pick: (arr) => arr[Math.floor(next() * arr.length)], shuffle: (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; } };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WEBM_HEADER = Buffer.from("1a45dfa39f4286810142f7810142f2810442f381084282847765626d", "hex");

export function audioFor(text, rng) {
  const filler = (n) => Buffer.from(Array.from({ length: n }, () => rng.int(0, 256)));
  const mark = Buffer.from(`KVXMARK${JSON.stringify({ text })}KVXEND`, "latin1");
  return Buffer.concat([WEBM_HEADER, filler(rng.int(4000, 12000)), mark, filler(rng.int(2000, 6000))]);
}

let ipCounter = 1;
export class Device {
  constructor(server, { email, password = "stress-pass-1", ip, rng, capabilities = ["open_url", "web_search", "set_reminder", "close_app"] }) {
    this.server = server; this.email = email; this.password = password; this.rng = rng; this.capabilities = capabilities;
    this.ip = ip ?? `10.${(ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter++ & 255}`;
    this.deviceId = randomUUID();
    this.events = []; this.toolCalls = []; this.waiter = null; this.answerTools = true; this.onToolCall = null;
  }
  async http(method, url, body, token) {
    const res = await fetch(this.server + url, {
      method, signal: AbortSignal.timeout(20_000),
      headers: { "content-type": "application/json", "x-forwarded-for": this.ip, ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let json = null; try { json = await res.json(); } catch {}
    return { status: res.status, json };
  }
  creds() { return { email: this.email, password: this.password, deviceId: this.deviceId, deviceName: "stress", platform: "linux", capabilities: this.capabilities }; }
  async signup() { const r = await this.http("POST", "/auth/signup", this.creds()); if (r.status !== 201) throw new Error(`signup ${r.status} ${JSON.stringify(r.json)}`); this.tokens(r.json); return this; }
  async login() { const r = await this.http("POST", "/auth/login", this.creds()); if (r.status !== 200) throw new Error(`login ${r.status} ${JSON.stringify(r.json)}`); this.tokens(r.json); return this; }
  tokens(j) { this.access = j.accessToken; this.refreshTok = j.refreshToken; this.refreshes = (this.refreshes ?? -1) + 1; }
  async refresh() { const r = await this.http("POST", "/auth/refresh", { refreshToken: this.refreshTok }); if (r.status !== 200) throw new Error(`refresh ${r.status}`); this.tokens(r.json); }
  // Mirrors the app: ws-ticket with the access token, refresh once on 401.
  async ticket() {
    let r = await this.http("POST", "/auth/ws-ticket", null, this.access);
    if (r.status === 401) { this.expiredSeen = (this.expiredSeen ?? 0) + 1; await this.refresh(); r = await this.http("POST", "/auth/ws-ticket", null, this.access); }
    if (r.status !== 200) throw new Error(`ws-ticket ${r.status}`);
    return r.json.ticket;
  }
  async connect({ features = ["assistant_audio", "screen_ok"], timeoutMs = 15_000 } = {}) {
    const ticket = await this.ticket();
    const ws = new WebSocket(`${this.server.replace(/^http/, "ws")}/ws?ticket=${ticket}`);
    this.ws = ws;
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("auth_ok timeout")), timeoutMs);
      ws.on("message", (raw) => {
        const m = JSON.parse(raw.toString());
        if (m.type === "auth_ok") { clearTimeout(t); ws.send(JSON.stringify({ type: "client_hello", features })); resolve(); }
        this.onMessage(m);
      });
      ws.on("close", (code) => { clearTimeout(t); this.closedCode = code; this.waiter?.({ type: "closed", code }); reject(new Error(`closed ${code}`)); });
      ws.on("error", () => {});
    });
    await sleep(50);
    return this;
  }
  onMessage(m) {
    this.events.push({ at: Date.now(), ...m });
    if (m.type === "tool_call") {
      this.toolCalls.push(m);
      this.onToolCall?.(m);
      if (this.answerTools) setTimeout(() => this.send({ type: "tool_result", callId: m.callId, result: { ok: true, message: "done", data: m.name === "set_reminder" ? { reminderVerified: true } : undefined } }), this.rng.int(30, 150));
    }
    if (m.type === "assistant_text" || m.type === "error") this.waiter?.(m);
  }
  send(m) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); }
  // One voice turn. Resolves with the first assistant_text/error (or timeout/closed).
  async turn(text, { timeoutMs = 30_000, sendEnd = true } = {}) {
    const audio = audioFor(text, this.rng).toString("base64");
    const reply = new Promise((r) => (this.waiter = r));
    const chunk = 2732; // ~2 KB of opus per 250 ms frame, base64
    for (let i = 0; i < audio.length; i += chunk) this.send({ type: "audio_chunk", data: audio.slice(i, i + chunk) });
    const start = Date.now();
    if (sendEnd) this.send({ type: "audio_end" });
    const m = await Promise.race([reply, sleep(timeoutMs).then(() => ({ type: "timeout" }))]);
    this.waiter = null;
    return { ...m, ms: Date.now() - start };
  }
  close() { try { this.ws?.close(); } catch {} }
  kill() { try { this.ws?.terminate(); } catch {} }
}
