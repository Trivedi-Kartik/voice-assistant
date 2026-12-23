const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

// No native modules or real capture paths are allowed in this harness.
function load(file, deps, platform = "win32") {
  const exports = {};
  const filename = require.resolve("../dist/main/" + file);
  vm.runInNewContext(fs.readFileSync(filename, "utf8"), {
    exports, process: { platform, env: { XDG_SESSION_TYPE: "wayland" } },
    require(id) {
      assert.ok(Object.hasOwn(deps, id), id);
      return deps[id];
    },
  }, { filename });
  return exports;
}

function fixture(platform) {
  const state = { grant: false, shots: 0, actions: 0, messages: [] };
  const prefs = load("agent/pcAgentBetaStore.js", {
    "./pcAgentBeta.js": require("../dist/main/agent/pcAgentBeta.js"),
    "electron-store": class {
      get() {
        if (state.unreadable) throw new Error("unreadable");
        return state.grant;
      }
    },
  });
  function capture() {
    state.shots++;
    if (state.revoke) state.grant = false;
  }
  const image = { isEmpty: () => false, getSize: () => ({ width: 10 }), toJPEG: () => Buffer.from("fake") };
  const screenshots = load("tools/computerUse/screenshotStep.js", {
    "../../agent/pcAgentBetaStore.js": prefs,
    "../../agent/a11y/portal.js": { portalScreenshot: async () => { capture(); return { ok: true, jpeg: image.toJPEG() }; } },
    electron: {
      screen: { getPrimaryDisplay: () => ({ id: 1 }) },
      desktopCapturer: { getSources: async () => { capture(); return [{ thumbnail: image }]; } },
      nativeImage: { createFromBuffer: () => image },
    },
  }, platform);
  const runner = load("automation/automationRunner.js", {
    "../agent/pcAgentBetaStore.js": prefs,
    "../tools/computerUse/screenshotStep.js": screenshots,
    "../tools/computerUse/inputSim.js": { performAction: async () => { state.actions++; return { ok: true }; } },
  });
  const send = (type) => runner.handleAutomationServerMessage(
    { type, taskId: "a", action: {} }, msg => state.messages.push(msg.type), { webContents: { send() {} } });
  return { state, send, capture: screenshots.captureScreenshotDataUri, prefs };
}

test("unreadable preference never grants screen access", () => {
  const { state, prefs } = fixture();
  state.unreadable = true;
  assert.equal(prefs.isScreenPermissionOn(), false);
});

for (const platform of ["linux", "win32"]) {
  test(platform + " revocation during vision lookup prevents clicks", async () => {
    const { state, prefs, capture } = fixture(platform);
    state.grant = true;
    const click = async () => { state.actions++; return { ok: true }; };
    const { screenClick } = load("agent/screen.js", {
      electron: { screen: { getPrimaryDisplay: () => ({ size: { width: 50, height: 50 }, scaleFactor: 1 }) } },
      "./pcAgentBetaStore.js": prefs,
      "./guards.js": { isRiskyWebLabel: () => false },
      "../tools/computerUse/screenshotStep.js": { captureScreenshotDataUri: capture },
      "../tools/computerUse/inputSim.js": { performAction: click },
      "./a11y/portal.js": { portalClickAt: click },
      "../auth/authManager.js": { authManager: { locateOnScreen: async () => {
        state.grant = false;
        return { x: 0.5, y: 0.5 };
      } } },
    }, platform);
    const result = await screenClick("Home", true, true);
    assert.equal(state.grant, false);
    assert.equal(state.actions, 0);
    assert.equal(result.ok, false);
  });

  test(platform + " checks permission before capture and before returning pixels", async () => {
    const { state, capture } = fixture(platform);
    await assert.rejects(capture(), /screen_permission_denied/);
    assert.equal(state.shots, 0);
    state.grant = true;
    assert.match((await capture()).dataUri, /^data:image/);
    state.revoke = true;
    await assert.rejects(capture(), /screen_permission_denied/);
    assert.equal(state.shots, 2);
  });
}

test("revoked screen access cancels pending automation before input", async () => {
  const { state, send } = fixture();
  state.grant = true;
  await send("automation_start");
  state.grant = false;
  await send("automation_action");
  assert.equal(state.actions, 0);
  assert.equal(state.shots, 1);
  assert.deepEqual(state.messages, ["automation_observation", "automation_cancel"]);
});

for (const revoke of [false, true]) {
  test("a late frame cannot outlive Stop, revoke=" + revoke, async () => {
    const { state, send } = fixture();
    state.grant = true;
    state.revoke = revoke;
    const pending = send("automation_start");
    await send("automation_stop");
    await pending;
    assert.deepEqual(state.messages, []);
  });
}
