const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const id = "00000000-0000-4000-8000-000000000001";
function fixture() {
  const handlers = {}, calls = [], dialogs = [];
  const state = { choice:0, id };
  const win = {webContents:{mainFrame:{}}};
  function load(file, deps) {
    const exports = {};
    vm.runInNewContext(fs.readFileSync(require.resolve("../dist/main/" + file), "utf8"), {
      exports, process:{env:{SERVER_HTTP_URL:"http://127.0.0.1:1"}}, AbortSignal,
      require: name => deps[name] ?? {},
      fetch: async (url, options) => {
        calls.push([url, options.method || "GET"]);
        if (url.endsWith("/auth/me/activity")) {
          return {ok:true, json:async () => {
            if (state.activityRead) await state.activityRead;
            return state.activityPayload ?? [];
          }};
        }
        return {ok:true,status:options.method === "DELETE" ? 204 : 200,
          json:async () => ({items:[{id:state.id,factText:"Tea"}],next:null})};
      },
    });
    return exports;
  }
  const {authManager} = load("auth/authManager.js", {
    "../../shared/memories.js":require("../dist/shared/memories.js"),
    "../../shared/activity.js":require("../dist/shared/activity.js"),
  });
  authManager.session = {accessToken:"fixture",language:"en"};
  load("ipc/ipcHandlers.js", {
    "../auth/authManager.js":{authManager},
    "../../shared/memoryLabels.js":{memoryLabels:()=>({title:"Saved memories",cancel:"Cancel",confirm:"Forget permanently",warning:"Forget?"})},
    "../voice/stopKeywordModel.js":{prepareStopKeyword(){}},
    electron:{ipcMain:{handle(name, fn){handlers[name]=fn;},on(){}},dialog:{
      async showMessageBox(parent, opts){
        assert.equal(parent,win);
        dialogs.push(opts);
        if (state.switchAccount) authManager.session = {accessToken:"other"};
        return {response:state.choice};
      },
    }},
  }).registerIpcHandlers({win});
  const forget = (key = id, senderFrame=win.webContents.mainFrame) =>
    handlers["auth:forgetMemory"]({senderFrame},key);
  const activity = (event = { sender: win.webContents, senderFrame: win.webContents.mainFrame }) =>
    handlers["auth:getActivity"](event);
  return {forget,state,calls,dialogs,activity,authManager,win};
}

test("Activity is scoped to the active window and account even while a reply is loading", async () => {
  const { activity, authManager, calls, state, win } = fixture();
  assert.throws(() => activity({ sender: {}, senderFrame: win.webContents.mainFrame }));
  assert.throws(() => activity({ sender: win.webContents, senderFrame: {} }));
  assert.equal(calls.length, 0);
  let complete;
  state.activityRead = new Promise(resolve => { complete = resolve; });
  const pending = activity();
  authManager.session = { accessToken: "second", language: "en" };
  complete();
  await assert.rejects(pending, /session_changed/);
  state.activityPayload = [{ id, startedAt: "2026-12-20T00:00:00.000Z", outcome: "completed",
    actions: [{ name: "open_app", ok: true, text: "PRIVATE" }], goal: "PRIVATE", truncated: false }];
  assert.doesNotMatch(JSON.stringify(await activity()), /PRIVATE/);
  const good = state.activityPayload[0];
  state.activityPayload = Array(21).fill(good);
  await assert.rejects(activity());
  for (const bad of [
    { ...good, outcome: "succeeded" },
    { ...good, id: "not-a-uuid" },
    { ...good, startedAt: "yesterday" },
    { ...good, actions: [{ name: "Open App; rm", ok: true }] },
    { ...good, actions: [{ name: "open_app", ok: "yes" }] },
    { ...good, actions: Array(13).fill({ name: "open_app", ok: true }) },
    { ...good, truncated: undefined },
  ]) {
    state.activityPayload = [bad];
    await assert.rejects(activity(), undefined, JSON.stringify(bad).slice(0, 60));
  }
  state.activityPayload = { not: "a list" };
  await assert.rejects(activity());
  assert.ok(calls.every(call => call[0].endsWith("/auth/me/activity")));
});

test("direct bridge invocation must obtain fresh native consent for the exact preference", async () => {
  const {forget,state,calls,dialogs} = fixture();
  assert.equal(await forget(), false);
  assert.equal(dialogs.length,1);
  assert.equal(dialogs[0].defaultId,0);
  assert.equal(dialogs[0].cancelId,0);
  assert.match(dialogs[0].detail,/Tea/);
  assert.equal(calls.length,1);
  assert.ok(calls[0][0].endsWith("?id="+id));
  state.choice=1;
  const approved = forget();
  await assert.rejects(forget());
  assert.equal(await approved,true);
  assert.deepEqual(calls.map(c=>c[1]), ["GET","GET","DELETE"]);
  assert.ok(calls.at(-1)[0].endsWith("/"+id));
});

test("malformed IDs, wrong frames, foreign rows and session changes cannot delete", async () => {
  const {forget,state,calls,dialogs} = fixture();
  state.choice=1;
  await assert.rejects(forget("../account"));
  await assert.rejects(forget(id,{}));
  assert.equal(calls.length,0);
  state.id="00000000-0000-4000-8000-000000000002";
  await assert.rejects(forget());
  assert.equal(dialogs.length,0);
  state.id=id;
  state.switchAccount=true;
  await assert.rejects(forget());
  assert.deepEqual(calls.map(c=>c[1]),["GET","GET"]);
});
