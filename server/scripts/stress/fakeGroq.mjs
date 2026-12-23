// FAKE MODEL. A local HTTP server that answers like Groq (Whisper STT and chat completions) so the stress run
// measures OUR server under load, not Groq. Nothing here talks to the network.
//
// The stress client puts a marker in the audio bytes ("KVXMARK<json>KVXEND"); the fake STT returns the transcript in
// it. The fake chat model decides from the last user transcript:
//   mode "plain"   -> a short text reply
//   mode "tool"    -> open_url tool call, then a text reply after the tool result
//   mode "confirm" -> close_app tool call (a confirmation-gated tool), then text
//   mode "slow"    -> text reply after SLOW_MS (used to disconnect / kill mid-turn)
// Control: POST /__control {key1, key2: "ok" | "429long" | "429short" | "500", slowMs}; GET /__stats.
// Usage: node fakeGroq.mjs <port> <seed>
import http from "node:http";

const port = Number(process.argv[2]);
let seed = Number(process.argv[3] ?? 1) >>> 0;
const rand = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const between = (a, b) => a + Math.floor(rand() * (b - a));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const control = { key1: "ok", key2: "ok", slowMs: 8000, sttMin: 250, sttMax: 700, llmMin: 300, llmMax: 1200 };
const stats = { stt: 0, chat: 0, byKey: {}, byUser: {}, errorsSent: 0, toolCallsByName: {} };

function body(req) {
  return new Promise((resolve, reject) => {
    const parts = [];
    req.on("data", (c) => parts.push(c));
    req.on("end", () => resolve(Buffer.concat(parts)));
    req.on("error", reject);
  });
}

function keyBehaviour(req) {
  const auth = req.headers.authorization || "";
  const key = auth.replace(/^Bearer\s+/i, "");
  stats.byKey[key] = (stats.byKey[key] || 0) + 1;
  if (key === "fixture-key-1") return control.key1;
  if (key === "fixture-key-2") return control.key2;
  return "ok";
}

function sendJson(res, status, obj, headers = {}) {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(obj));
}

function failFor(res, behaviour) {
  if (behaviour === "ok") return false;
  stats.errorsSent++;
  if (behaviour === "429long") sendJson(res, 429, { error: { message: "Rate limit reached for model on tokens per day (TPD)", type: "tokens", code: "rate_limit_exceeded" } }, { "retry-after": "600" });
  else if (behaviour === "429short") sendJson(res, 429, { error: { message: "Rate limit reached (RPM)", type: "requests", code: "rate_limit_exceeded" } }, { "retry-after": "1" });
  else sendJson(res, 500, { error: { message: "fixture internal error" } });
  return true;
}

function parseMarker(buf) {
  const s = buf.toString("latin1");
  const a = s.indexOf("KVXMARK");
  const b = s.indexOf("KVXEND", a);
  if (a < 0 || b < 0) return null;
  try { return JSON.parse(s.slice(a + 7, b)); } catch { return null; }
}

function completion(message) {
  return {
    id: `chatcmpl-fixture-${Date.now()}`, object: "chat.completion", created: Math.floor(Date.now() / 1000), model: "openai/gpt-oss-120b",
    choices: [{ index: 0, message, finish_reason: message.tool_calls ? "tool_calls" : "stop" }],
    usage: { prompt_tokens: 120, completion_tokens: 20, total_tokens: 140 },
  };
}

let callSeq = 0;
const server = http.createServer(async (req, res) => {
  try {
    const raw = await body(req);
    if (req.url === "/__control" && req.method === "POST") {
      Object.assign(control, JSON.parse(raw.toString() || "{}"));
      return sendJson(res, 200, control);
    }
    if (req.url === "/__stats") return sendJson(res, 200, { ...stats, control });
    if (req.url === "/__reset") { stats.stt = 0; stats.chat = 0; stats.byKey = {}; stats.byUser = {}; stats.errorsSent = 0; stats.toolCallsByName = {}; return sendJson(res, 200, {}); }

    if (req.url?.endsWith("/audio/transcriptions")) {
      stats.stt++;
      const behaviour = keyBehaviour(req);
      await sleep(between(control.sttMin, control.sttMax));
      if (failFor(res, behaviour)) return;
      const m = parseMarker(raw);
      const text = m ? `${m.text}` : "";
      return sendJson(res, 200, { text, duration: 2.5, language: "english", segments: [{ no_speech_prob: m ? 0.01 : 0.99 }] });
    }

    if (req.url?.endsWith("/chat/completions")) {
      stats.chat++;
      const behaviour = keyBehaviour(req);
      const reqBody = JSON.parse(raw.toString());
      const msgs = reqBody.messages || [];
      const last = msgs.at(-1);
      const lastUser = [...msgs].reverse().find((m) => m.role === "user");
      const text = String(lastUser?.content ?? "");
      const user = /user (\S+)/.exec(text)?.[1] ?? "?";
      const mode = /mode (\w+)/.exec(text)?.[1] ?? "plain";
      if (last?.role === "user") stats.byUser[user] = (stats.byUser[user] || 0) + 1;
      await sleep(mode === "slow" && last?.role === "user" ? control.slowMs : between(control.llmMin, control.llmMax));
      if (failFor(res, behaviour)) return;
      if (last?.role === "tool") return sendJson(res, 200, completion({ role: "assistant", content: `Done for ${user}.` }));
      const tool = (name, args) => {
        stats.toolCallsByName[name] = (stats.toolCallsByName[name] || 0) + 1;
        return completion({ role: "assistant", content: null, tool_calls: [{ id: `call_${++callSeq}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] });
      };
      if (mode === "tool") return sendJson(res, 200, tool("open_url", { url: "https://example.com" }));
      if (mode === "confirm") return sendJson(res, 200, tool("close_app", { app: "Calculator" }));
      return sendJson(res, 200, completion({ role: "assistant", content: `Reply for ${user}, all good.` }));
    }
    sendJson(res, 404, { error: { message: `fixture: no route ${req.url}` } });
  } catch (err) {
    sendJson(res, 500, { error: { message: String(err) } });
  }
});
server.listen(port, "127.0.0.1", () => console.log(`[fakeGroq] FAKE MODEL listening on ${port}`));
