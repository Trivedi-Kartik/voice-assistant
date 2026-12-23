const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

test("Settings can distinguish unavailable storage from a verified denial", () => {
  function load(file, deps) {
    const exports = {};
    vm.runInNewContext(fs.readFileSync(require.resolve("../dist/main/" + file), "utf8"), {
      exports, require: id => deps[id] ?? {},
    });
    return exports;
  }
  let unavailable = true;
  const prefs = load("agent/pcAgentBetaStore.js", {
    "./pcAgentBeta.js": require("../dist/main/agent/pcAgentBeta.js"),
    "electron-store": class {
      get() {
        if (unavailable) throw Error("read failed");
        return true;
      }
    },
  });
  const handlers = {};
  load("ipc/ipcHandlers.js", {
    "../agent/pcAgentBetaStore.js": prefs,
    "../voice/stopKeywordModel.js": { prepareStopKeyword() {} },
    electron: { ipcMain: { handle(name, fn) { handlers[name] = fn; }, on() {} } },
  }).registerIpcHandlers({});
  assert.equal(prefs.isScreenPermissionOn(), false);
  assert.throws(handlers["screenPermission:get"], /read failed/);
  unavailable = false;
  assert.equal(handlers["screenPermission:get"](), true);
});
