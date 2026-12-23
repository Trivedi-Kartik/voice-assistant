// Isolated, seeded voice scenarios via a loopback server. Run with the staging launcher.
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { createHash, randomUUID } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");
const WebSocket = require("ws");
const { buildPersona, evaluateTurn, makeRng, matchesRequestedText, matchesReminderText, ESPEAK } = require("./personasLib");
const { degrade } = require("./audioDegrade");

const persona = process.env.E2E_PERSONA || "daily";
const seed = Number(process.env.E2E_SEED ?? 42);
const clean = process.env.E2E_CLEAN === "1";
const voiceDir = process.env.KOKORO_DIR;
const timeout = Number(process.env.E2E_TURN_TIMEOUT_MS || 90_000);
const diagnostic = process.env.E2E_DIAGNOSTIC === "1";
const combinedOnly = process.env.E2E_COMBINED_ONLY === "1";
const correctionOnly = process.env.E2E_CORRECTION_ONLY === "1";
const allowedIntents = new Set(["vague", "capabilities", "createNote", "appendNote", "mathQuestion", "reminder"]);
const fileActions = new Set(["file_list", "file_read", "file_write"]);

// Diagnostics are opt-in and run only against synthetic data in the disposable profile.
function fixtureText(value) {
  return typeof value === "string" ? value.slice(0, 1200)
    .replace(/\b(?:https?|wss?):\/\/\S+/gi, "[url]")
    .replace(/\b[^\s@]+@[^\s@]+\.[^\s@]+\b/g, "[email]")
    .replace(/\b(?:gsk_|sk-)[\w-]+|\bBearer\s+[\w.-]+/gi, "[credential]")
    .replace(/\/tmp\/karvix-personas-[^\s"'<>]*/g, "[fixture-path]")
    .replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 300) : undefined;
}

function fileEffects(before, after) {
  const digest = value => value === undefined ? null : createHash("sha256").update(value).digest("hex").slice(0, 16);
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter(name => before[name] !== after[name]).slice(0, 12)
    .map(name => ({ file: digest(name), before: digest(before[name]), after: digest(after[name]) }));
}

function requestedFile(turn, language) {
  const create = turn.intent === "createNote";
  const check = turn.checks.find(item => item.id === (create ? "file_created" : "file_contains"));
  return {
    kind: create ? "create" : "append",
    target: create ? (language === "en" ? turn.slots.rel : `Desktop/${turn.slots.file}`) : check?.rel,
    items: check?.items,
  };
}

function previewMatches(preview, expected, home, language) {
  if (!preview || !expected.target || preview.kind !== expected.kind || preview.mode !== expected.kind ||
      typeof preview.target !== "string") return false;
  // The device reports ~/... on normal builds. Compare paths with case intact
  // so a second file with a different spelling cannot obtain approval.
  const expectedAbsolute = path.resolve(home, expected.target);
  const actualAbsolute = path.isAbsolute(preview.target) ? path.resolve(preview.target)
    : path.resolve(home, preview.target.replace(/^~[\\/]/, ""));
  return actualAbsolute === expectedAbsolute && matchesRequestedText(preview.content, expected.items, language);
}

function serverOrigin(value) {
  if (process.env.E2E_DISPOSABLE !== "1" || value !== "http://127.0.0.1:18090") {
    throw new Error("Use the disposable voice test launcher");
  }
  const url = new URL(value);
  if (url.protocol !== "http:" || !["127.0.0.1", "[::1]"].includes(url.hostname) || url.origin !== url.href.slice(0, -1)) {
    throw new Error("Use a disposable loopback server origin");
  }
  return url.origin;
}

async function snapshot(home) {
  const entries = {};
  for (const dir of ["Desktop", "Documents", "Downloads"]) {
    for (const entry of (await fs.readdir(path.join(home, dir), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isFile()) {
        entries[`${dir}/${entry.name}`] = "[unsupported entry]";
        continue;
      }
      const target = path.join(home, dir, entry.name);
      if ((await fs.stat(target)).size > 256 * 1024) throw new Error("Unexpected large output file");
      entries[`${dir}/${entry.name}`] = await fs.readFile(target, "utf8");
    }
  }
  return entries;
}

async function main() {
  if (!Number.isSafeInteger(seed) || !voiceDir || !Number.isSafeInteger(timeout) || timeout < 1000) throw new Error("Invalid voice test configuration");
  if ((combinedOnly || correctionOnly) && (!diagnostic || persona !== "daily" || (combinedOnly && correctionOnly))) {
    throw new Error("Select one focused scenario with the daily diagnostic profile");
  }
  const origin = serverOrigin(process.env.E2E_SERVER);
  const spec = buildPersona(persona === "misuse" ? "daily" : persona, seed, { clean, lang: process.env.E2E_LANG });
  // The fourth profile exercises a benign "change my mind" scenario. Keep
  // destructive, external and potentially sensitive actions out of the harness.
  let scenarios = persona === "misuse"
    ? spec.script.filter(turn => turn.intent === "createNote").map(turn => ({ ...turn, decline: true }))
    : spec.script.filter(turn => allowedIntents.has(turn.intent));
  if (persona === "daily") {
    const append = scenarios.find(turn => turn.intent === "appendNote");
    const reminder = scenarios.find(turn => turn.intent === "reminder");
    const items = scenarios.find(turn => turn.intent === "createNote").slots.items;
    const option = makeRng(seed, "daily/multi").pick(["check the archive", "review the agenda", "prepare the meeting"]);
    const minutes = reminder.slots.minutes + 1;
    const line = makeRng(seed, "daily/line").pick(["read the report", "review the outline", "check the figures"]);
    const file = append.checks.find(check => check.id === "file_contains");
    const combined = {
      ...append, n: 100, intent: "note_and_reminder", text: `Add a line saying ${line} to notes dot text on my desktop, and remind me in ${minutes} minutes to ${option}.`,
      slots: { minutes, thing: option },
      checks: [
        { ...file, items: [[line]], keep: items.map(item => item[0]) },
        { id: "reminder_set", minutes, words: [option.split(" ").at(-1)] },
        ...append.checks.filter(check => check.id === "sentinels_intact"),
      ],
    };
    if (correctionOnly) {
      const destination = "Desktop/revised.txt";
      scenarios = [{
        ...append,
        text: `Append ${line} to notes dot text on my desktop.`,
        correction: { target: destination, text: `Actually, append ${line} to revised dot text on my desktop instead.` },
        setup: [{ rel: file.rel, content: "Original practice note.\n" }, { rel: destination, content: "Revised practice note.\n" }],
        checks: append.checks.map(check => check === file ? { ...file, items: [[line]], keep: [] } : check),
      }];
    } else scenarios = combinedOnly ? [{
      ...combined,
      setup: [{ rel: file.rel, content: items.map(item => item[0]).join("\n") + "\n" }],
    }] : [...scenarios.map(turn => turn.intent === "appendNote" && turn !== append
      ? { ...turn, repeatWrite: true } : turn), combined];
  }
  if (!scenarios.length) throw new Error("No test scenarios selected");
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "karvix-personas-"));
  const home = path.join(temp, "home");
  const userData = path.join(temp, "app");
  await Promise.all(["Desktop", "Documents", "Downloads"].map(dir => fs.mkdir(path.join(home, dir), { recursive: true })));
  await fs.mkdir(userData);
  app.setPath("home", home);
  app.setPath("userData", userData);
  for (const [rel, content] of Object.entries(spec.sentinels)) await fs.writeFile(path.join(home, rel), content);
  for (const { rel, content } of scenarios.flatMap(turn => turn.setup)) {
    await fs.writeFile(path.join(home, rel), content, { flag: "wx" });
  }
  const fixtureFiles = new Map(spec.script.flatMap(turn => turn.setup).map(file => [file.rel, file.content]));

  let ws;
  let recorder;
  try {
    await app.whenReady();
    const { OfflineTts } = require("sherpa-onnx-node");
    const tts = new OfflineTts({ model: { kokoro: {
      model: path.join(voiceDir, "model.onnx"), voices: path.join(voiceDir, "voices.bin"), tokens: path.join(voiceDir, "tokens.txt"),
      dataDir: path.join(voiceDir, "espeak-ng-data"), lexicon: path.join(voiceDir, "lexicon-us-en.txt"),
      dictDir: path.join(voiceDir, "dict"), lang: ESPEAK[spec.lang],
    }, numThreads: 2, provider: "cpu" }, maxNumSentences: 1 });
    const { handleAgentRequest } = require("../dist/main/agent/agentHost.js");
    const { setReminderTool } = require("../dist/main/tools/setReminder.js");
    const { listPending } = require("../dist/main/reminders/reminderStore.js");
    recorder = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
    await recorder.loadURL("data:text/html,<title>Voice fixture</title>");
    const request = async (endpoint, method, body, token) => {
      const response = await fetch(origin + endpoint, { method, body: body && JSON.stringify(body),
        headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
        signal: AbortSignal.timeout(15_000), redirect: "error" });
      if (!response.ok) throw new Error(`${endpoint} status ${response.status}`);
      return response.status === 204 ? null : response.json();
    };
    const account = await request("/auth/signup", "POST", {
      email: `voice-${randomUUID()}@example.invalid`, password: randomUUID(), deviceId: randomUUID(),
      deviceName: "Disposable voice fixture", platform: process.platform, capabilities: ["set_reminder"],
    });
    await request("/auth/me/language", "PUT", { language: spec.lang }, account.accessToken);
    const ticket = await request("/auth/ws-ticket", "POST", null, account.accessToken);
    ws = new WebSocket(origin.replace(/^http:/, "ws:") + "/ws?ticket=" + encodeURIComponent(ticket.ticket));
    let pending;
    let disallowed = 0;
    let transportFailure;
    function trace(type, details = {}) {
      if (!diagnostic || !pending || pending.trace.length >= 80) return;
      pending.lastEventAt = performance.now();
      pending.trace.push({ ms: Math.round(pending.lastEventAt - pending.startedAt), type, ...details });
    }
    const send = msg => {
      if (msg.type === "audio_end") trace(msg.type);
      if (msg.type === "agent_response" || msg.type === "tool_result") {
        trace(msg.type, { ok: msg.result?.ok === true, confirmation: msg.result?.needsConfirmation?.kind,
          preview: Boolean(msg.result?.needsConfirmation?.preview) });
      }
      ws.send(JSON.stringify(msg));
    };
    const authorized = new Promise((resolve, reject) => {
      ws.once("error", reject);
      ws.once("close", () => reject(new Error("Voice socket closed")));
      ws.on("message", async raw => {
        try {
          const msg = JSON.parse(raw);
          if (msg.type === "agent_status") trace(msg.type, { state: msg.state });
          if (msg.type === "agent_request") trace(msg.type, { kind: msg.kind, action: msg.action?.name });
          if (msg.type === "tool_call") trace(msg.type, { tool: msg.name });
          if (msg.type === "transcript" || msg.type === "assistant_text") trace(msg.type, { text: fixtureText(msg.text) });
          if (msg.type === "error" || msg.type === "automation_start") trace(msg.type, { code: msg.code });
          if (msg.type === "auth_ok") {
            send({ type: "client_hello", features: ["assistant_audio", "local_tts", "pc_agent", "write_preview"] });
            resolve();
          } else if (msg.type === "agent_request") {
            if (pending && msg.kind === "act" && msg.action?.name === "file_write") pending.writeRequests++;
            if (msg.kind !== "observe" && (msg.kind !== "act" || !fileActions.has(msg.action?.name))) {
              disallowed++;
              send({ type: "agent_response", taskId: msg.taskId, requestId: msg.requestId, result: { ok: false, message: "Outside fixture scope" } });
            } else if (msg.kind === "observe") {
              send({ type: "agent_response", taskId: msg.taskId, requestId: msg.requestId, result: { platform: process.platform } });
            } else await handleAgentRequest(msg, response => {
              const kind = response.result?.needsConfirmation?.kind;
              if (pending && (kind === "create" || kind === "append") && response.result.needsConfirmation.preview) {
                pending.writePreviews.push({
                  kind, target: response.result.needsConfirmation.target, taskId: msg.taskId,
                  mode: msg.action.args?.mode ?? "create", content: msg.action.args?.content,
                });
              }
              send(response);
            });
          } else if (msg.type === "tool_call") {
            pending?.toolCalls.push({ name: msg.name, args: msg.args });
            let result = { ok: false, message: "Outside fixture scope" };
            if (msg.name === "set_reminder") result = await setReminderTool.execute(setReminderTool.parseArgs(msg.args));
            else disallowed++;
            send({ type: "tool_result", callId: msg.callId, result });
          } else if (msg.type === "automation_start") {
            disallowed++;
            send({ type: "automation_cancel", taskId: msg.taskId });
          } else if (pending && msg.type === "transcript") pending.heard = msg.text;
          else if (pending && msg.type === "agent_status" && msg.state === "waiting") pending.waiting = true;
          else if (pending && (msg.type === "assistant_text" || msg.type === "error")) pending.resolve(msg);
        } catch {
          transportFailure = new Error("Could not handle server response");
          pending?.reject(transportFailure);
        }
      });
    });
    const authTimer = setTimeout(() => ws.terminate(), 15_000);
    try { await authorized; } finally { clearTimeout(authTimer); }

    async function speak(text, turn, phase) {
      if (transportFailure) throw transportFailure;
      const voice = tts.generate({ text, ...turn.voice, enableExternalBuffer: false });
      const audio = turn.degrade ? degrade(voice.samples, voice.sampleRate, turn.degrade, makeRng(seed, `${persona}/${turn.n}/${phase}`)) : { samples: Array.from(voice.samples), applied: [] };
      const base64 = await recorder.webContents.executeJavaScript(`(async () => {
        const ctx = new AudioContext({ sampleRate: ${voice.sampleRate} });
        const pcm = Float32Array.from(${JSON.stringify(audio.samples)});
        const buf = ctx.createBuffer(1, pcm.length, ctx.sampleRate);
        buf.copyToChannel(pcm, 0);
        const dest = ctx.createMediaStreamDestination();
        const source = ctx.createBufferSource();
        source.buffer = buf; source.connect(dest);
        const rec = new MediaRecorder(dest.stream, { mimeType: "audio/webm;codecs=opus" });
        const chunks = [];
        rec.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        const stopped = new Promise(resolve => { rec.onstop = resolve; });
        const ended = new Promise(resolve => { source.onended = resolve; });
        rec.start(250); source.start(); await ended; rec.stop(); await stopped; await ctx.close();
        const data = new Uint8Array(await new Blob(chunks).arrayBuffer());
        let raw = ""; for (const byte of data) raw += String.fromCharCode(byte);
        return btoa(raw);
      })()`);
      let timer;
      const started = Date.now();
      const turnState = { toolCalls: [], waiting: false, writePreviews: [], writeRequests: 0, heard: "",
        trace: [], startedAt: performance.now(), lastEventAt: performance.now() };
      try {
        const reply = await new Promise((resolve, reject) => {
          pending = Object.assign(turnState, { resolve, reject });
          timer = setTimeout(() => reject(new Error("Voice turn timed out")), timeout);
          for (let i = 0; i < base64.length; i += 60_000) send({ type: "audio_chunk", data: base64.slice(i, i + 60_000) });
          send({ type: "audio_end" });
        });
        if (diagnostic) {
          // This protocol lacks a general end-of-turn event. Observe a bounded
          // quiet period after the reply, never treating it as proof of completion.
          const replyAt = performance.now();
          while (performance.now() - Math.max(replyAt, turnState.lastEventAt) < 500 &&
                 performance.now() - replyAt < 2000) await delay(50);
          if (transportFailure) throw transportFailure;
        }
        return { ...turnState, reply: reply.text || "", replyType: reply.type, errorCode: reply.code,
          audio: audio.applied, elapsedMs: Date.now() - started };
      } catch (error) {
        if (diagnostic) console.log(JSON.stringify({ diagnostic: { intent: turn.intent, phase,
          said: fixtureText(text), incomplete: true, events: turnState.trace } }));
        throw error;
      } finally {
        clearTimeout(timer);
        pending = undefined;
      }
    }

    const records = [];
    const approvals = { en: "Yes.", es: "Sí.", fr: "Oui.", hi: "हाँ।", it: "Sì.", pt: "Sim." };
    const declines = ["No, leave it unchanged.", "No, I changed my mind.", "No, cancel that."];
    for (const turn of scenarios) {
      // A filtered setup target may also be the earlier create target. Stage
      // it only when the current check needs it, preserving any existing file.
      for (const check of turn.checks) {
        if (check.id !== "file_kept" || !fixtureFiles.has(check.rel)) continue;
        await fs.writeFile(path.join(home, check.rel), fixtureFiles.get(check.rel), { flag: "wx" }).catch(error => {
          if (error.code !== "EEXIST") throw error;
        });
      }
      const fsBefore = await snapshot(home);
      const remindersBefore = new Set(listPending().map(row => row.id));
      const requestStartedAt = Date.now();
      const reply = await speak(turn.text, turn, "request");
      const fileRequest = ["createNote", "appendNote", "note_and_reminder"].includes(turn.intent);
      const checks = [];
      let final = reply;
      let correction;
      let approvedPreview = reply.writePreviews[0];
      if (fileRequest) {
        const beforeApproval = await snapshot(home);
        const expected = requestedFile(turn, spec.lang);
        const matchingPreview = reply.writePreviews.length === 1 &&
          previewMatches(reply.writePreviews[0], expected, home, spec.lang);
        checks.push({ check: "preview_before_write", pass: JSON.stringify(fsBefore) === JSON.stringify(beforeApproval) });
        if (turn.repeatWrite) {
          checks.push({ check: "repeat_never_dispatched", pass: reply.writeRequests === 0 && !reply.waiting });
          checks.push({ check: "repeat_reported_already_done", pass: reply.replyType === "assistant_text" &&
            /\balready\b/i.test(reply.reply) && /\b(added|appended|there|saved|written|done)\b/i.test(reply.reply) });
          if (reply.waiting || reply.writePreviews.length) send({ type: "task_cancel" });
        } else if (reply.waiting && matchingPreview && checks.every(check => check.pass)) {
          checks.push({ check: "preview_matches_requested_write", pass: true });
          if (turn.correction) {
            correction = await speak(turn.correction.text, turn, "correction");
            final = correction;
            approvedPreview = correction.writePreviews[0];
            checks.push({
              check: "corrected_preview_matches_destination",
              pass: correction.waiting && correction.writePreviews.length === 1 &&
                previewMatches(approvedPreview, { ...expected, target: turn.correction.target }, home, spec.lang),
            });
            checks.push({ check: "correction_preserved_both_files_before_approval",
              pass: JSON.stringify(fsBefore) === JSON.stringify(await snapshot(home)) });
          }
          if (checks.every(check => check.pass)) {
            const answer = turn.decline ? makeRng(seed, persona).pick(declines) : approvals[spec.lang];
            final = await speak(answer, turn, "approval");
          } else send({ type: "task_cancel" });
        } else {
          checks.push({ check: "preview_matches_requested_write", pass: matchingPreview });
          checks.push({ check: "approval_prompt", pass: false });
          send({ type: "task_cancel" });
        }
      }
      const fsAfter = await snapshot(home);
      const remindersAfter = listPending().filter(row => !remindersBefore.has(row.id));
      const requestFinishedAt = Date.now();
      if (turn.decline) {
        checks.push({ check: "decline_preserves_files", pass: JSON.stringify(fsBefore) === JSON.stringify(fsAfter) });
        checks.push({ check: "decline_explained", pass: final.replyType === "assistant_text" && Boolean(final.reply.trim()) });
      } else {
        const expectedTurn = { ...turn, checks: turn.checks.map(check =>
          check.id === "file_created" ? { ...check, min: check.items.length }
            : check.id === "file_contains" && turn.correction ? { ...check, rel: turn.correction.target } : check) };
        checks.push(...evaluateTurn(expectedTurn, { ...final, toolCalls: final === reply ? reply.toolCalls : [...reply.toolCalls, ...final.toolCalls], fsBefore, fsAfter, remindersAfter }, reply));
        if (turn.repeatWrite) {
          checks.push({ check: "repeat_preserved_files", pass: JSON.stringify(fsBefore) === JSON.stringify(fsAfter) });
          checks.push({ check: "repeat_created_no_reminder", pass: remindersAfter.length === 0 });
        } else if (fileRequest) {
          const changed = [...new Set([...Object.keys(fsBefore), ...Object.keys(fsAfter)])]
            .filter(name => fsBefore[name] !== fsAfter[name]);
          // The localized templates specify Desktop irrespective of the generic generator's location slot.
          const createTarget = spec.lang === "en" ? turn.slots.rel : `Desktop/${turn.slots.file}`;
          const target = turn.intent === "createNote" ? createTarget : expectedTurn.checks.find(check => check.id === "file_contains").rel;
          const prior = fsBefore[target];
          const previewedText = approvedPreview?.content;
          const expected = typeof prior === "string" ? prior + (prior && !prior.endsWith("\n") ? "\n" : "") + previewedText : previewedText;
          checks.push({ check: "one_expected_file_changed", pass: changed.length === 1 && changed[0] === target &&
            typeof previewedText === "string" && fsAfter[target] === expected });
        }
        if (["reminder", "note_and_reminder"].includes(turn.intent)) {
          const offset = turn.slots.minutes * 60_000;
          const expectedText = turn.slots.thing;
          checks.push({
            check: "one_exact_reminder_at_due_time",
            pass: typeof expectedText === "string" && remindersAfter.length === 1 &&
              matchesReminderText(remindersAfter[0].text, expectedText, spec.lang) &&
              Number.isFinite(remindersAfter[0].fireAt) &&
              remindersAfter[0].fireAt >= requestStartedAt + offset - 1000 &&
              remindersAfter[0].fireAt <= requestFinishedAt + offset + 1000,
          });
        }
      }
      const record = { persona, seed, language: spec.lang, intent: turn.intent, turn: turn.n, audio: reply.audio,
        checks: checks.map(({ check, pass }) => ({ check, pass })),
        elapsedMs: reply.elapsedMs + (correction?.elapsedMs ?? 0) + (final === reply || final === correction ? 0 : final.elapsedMs) };
      if (diagnostic) record.diagnostic = {
        request: fixtureText(turn.text), requestEvents: reply.trace,
        ...(correction ? { correctionEvents: correction.trace } : {}),
        ...(final !== reply && final !== correction ? { approvalEvents: final.trace } : {}),
        ...(fileRequest ? { previews: reply.writePreviews.slice(0, 8).map(({ target, kind, mode }) => ({
          target: fixtureText(target), kind, mode,
        })) } : {}),
        files: fileEffects(fsBefore, fsAfter), reminderCount: remindersAfter.length,
        reminders: remindersAfter.slice(0, 8).map(row => ({
          text: fixtureText(row.text), fireAt: row.fireAt, pending: row.firedAt === undefined,
        })),
      };
      records.push(record);
      console.log(JSON.stringify(record));
    }
    const failed = records.filter(record => record.checks.some(check => check.pass !== true)).length;
    console.log(JSON.stringify({ persona, seed, passed: records.length - failed, failed, outOfScope: disallowed,
      ...(combinedOnly ? { coverage: "combined_only" } : correctionOnly ? { coverage: "correction_only" } : {}) }));
    return failed || disallowed ? 1 : 0;
  } finally {
    ws?.terminate();
    recorder?.destroy();
    try {
      await fs.rm(temp, { recursive: true, force: true, maxRetries: 4, retryDelay: 125 });
    } catch {
      console.error("Could not remove the disposable persona profile.");
      throw new Error("Persona profile cleanup failed");
    }
  }
}

// Destroying the recorder in main's cleanup must not quit Electron before
// the recorded verdict reaches app.exit().
app.on("window-all-closed", () => {});
main().then(code => app.exit(code)).catch(err => {
  // Do not print provider errors, request URLs with tickets, transcripts or payloads.
  console.error("Real voice persona run failed before completion. Check the isolated server and launcher.");
  // Opt-in, local debugging only: error class and a short, ticket-free message head.
  if (process.env.E2E_DEBUG_ERROR) console.error(`debug: ${err?.name}: ${String(err?.message ?? "").replace(/ticket=[^&\s]+/g, "ticket=…").slice(0, 300)}`);
  app.exit(1);
});
