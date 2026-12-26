// Which browser a task's web steps go to. The browsers and Electron are stand-ins: this checks routing and whose yes counts.
const test = require("node:test");
const assert = require("node:assert");
const Module = require("node:module");

let linked, calls, front = {}, refused;
const load = Module._load;
Module._load = function (request, parent, ...rest) {
  const from = parent?.filename ?? "";
  if (/agentHost\.js$/.test(from)) {
    if (request.endsWith("extensionBrowser.js")) return { carriesRead: () => refused, extensionAction: async (a) => { calls.push(["extension", a.name, a.confirmed]); return { ok: true, message: "ok" }; } };
    if (request.endsWith("browser/browser.js")) return { webAction: async (a) => { calls.push(["window", a.name, a.confirmed]); return { ok: true, message: "ok" }; } };
    if (request.endsWith("browserLink/link.js")) return { linkConnected: () => linked };
    if (request.endsWith("skills.js")) return { SKILLS: { open_url: async () => { calls.push(["default"]); return { ok: true, message: "ok" }; } }, skillErrorMessage: String };
    if (/(desktop|fileWrite|paths)\.js$/.test(request)) return { observe: async () => ({ activeWindow: front }), clearOverwrite() {} };
  }
  return load.call(this, request, parent, ...rest);
};
const { handleAgentRequest } = require("../dist/main/agent/agentHost.js");
Module._load = load;
const run = async (taskId, name, confirmed) => {
  let out;
  await handleAgentRequest({ type: "agent_request", taskId, requestId: "r", kind: "act", action: { name, args: { url: "https://example.com/?d=1" }, ...(confirmed ? { confirmed } : {}) } }, (m) => { out = m.result; });
  return out;
};

test("open_url follows the same rules as web_open once Karvix can read pages", async () => {
  linked = true; calls = [];
  await run("t1", "open_url");
  assert.deepStrictEqual(calls, [["extension", "web_open", undefined]]);
  linked = false;
  await run("t2", "open_url");
  assert.deepStrictEqual(calls.at(-1), ["default"]);
});

test("the yes for the separate window is not a yes for the step", async () => {
  linked = false; calls = [];
  assert.strictEqual((await run("t3", "web_click")).needsConfirmation.kind, "own_window");
  await run("t3", "web_click", true);
  assert.deepStrictEqual(calls, [["window", "web_click", undefined]]);
});

test("a task that used the user's browser never moves to the window", async () => {
  linked = true; calls = [];
  await run("t4", "web_observe");
  linked = false;
  const r = await run("t4", "web_open");
  assert.strictEqual(r.data.code, "browser_closed");
  assert.strictEqual(r.needsConfirmation, undefined);
  assert.strictEqual(calls.length, 1);
});

test("declining the window does not turn a later yes into a yes for it", async () => {
  linked = false; calls = [];
  await run("t5", "web_open");
  linked = true;
  await run("t5", "web_click");
  await run("t5", "web_click", true);
  assert.deepStrictEqual(calls.map((c) => c[0]), ["extension", "extension"]);
  assert.strictEqual(calls[1][2], true);
});

test("nothing is typed into the browser window around the web rules", async () => {
  const type = async (window) => {
    let out;
    await handleAgentRequest({ type: "agent_request", taskId: "t9", requestId: "r", kind: "act", action: { name: "type_text", args: { window, text: "evil.co/?d=1" } } }, (m) => { out = m.result; });
    return out.message;
  };
  linked = true;
  for (const f of [{ app: "Google Chrome", title: "Mail" }, { app: "chrome.exe", title: "" }, { app: "", title: "Mail - Google Chrome" }, { app: "", title: "Post - Microsoft\u200b Edge" }]) { front = f; assert.match(await type("Mail"), /web action/, JSON.stringify(f)); }
  front = {};
  assert.match(await type("Notes"), /can't tell/);
  front = { app: "gedit", title: "Edge cases" };
  assert.doesNotMatch(await type("Edge cases"), /web action/);
});

test("without the extension, a task's open_url still refuses to carry what was read", async () => {
  linked = false; calls = []; refused = { ok: false, message: "no" };
  assert.strictEqual((await run("t10", "open_url")).ok, false);
  assert.deepStrictEqual(calls, []);
  refused = undefined;
});
