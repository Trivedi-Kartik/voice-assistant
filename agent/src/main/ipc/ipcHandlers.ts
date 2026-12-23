import { ipcMain, shell, dialog, type BrowserWindow } from "electron";
import { memoryLabels } from "../../shared/memoryLabels.js";
import { authManager, SERVER_HTTP_URL } from "../auth/authManager.js";
import type { Connection } from "../ws/connection.js";
import { hasConsented, recordConsent } from "../consent.js";
import { listCustomApps, removeCustomApp } from "../customApps/customAppStore.js";
import { speakNative, stopNative } from "../tts/nativeTts.js";
import { neuralVoice } from "../voice/neuralVoice.js";
import { prepareStopKeyword, stopKeyword } from "../voice/stopKeywordModel.js";
import { requestCancelActiveAutomation } from "../automation/automationRunner.js";
import { cancelActiveAgentTask } from "../agent/agentHost.js";
import { clientFeatures } from "../agent/pcAgentBeta.js";
import { chromeControlEnabled, enableChromeControl, disableChromeControl } from "../agent/chromeSession.js";
import { requestInputPermission } from "../agent/a11y/portal.js";
import { isPcAgentBetaOn, setPcAgentBeta, isScreenPermissionOn, readScreenPermission, setScreenPermission } from "../agent/pcAgentBetaStore.js";

export interface IpcContext {
  win: BrowserWindow;
  connection: Connection;
  onLoggedIn: () => Promise<void>;
  onLoggedOut: () => void;
  onConversationActiveChanged: (active: boolean) => void;
}

// Every ipcMain.handle/on registration lives in this one file — easy to audit the
// full renderer-facing surface area in one place, matching preload/index.ts's
// allowlist one-to-one.
export function registerIpcHandlers(ctx: IpcContext): void {
  ipcMain.handle("consent:hasConsented", () => hasConsented());
  ipcMain.handle("consent:record", () => recordConsent());

  ipcMain.handle("auth:getMemories", (_e, after: unknown) => authManager.getMemories(after));
  ipcMain.handle("auth:getActivity", event => {
    if (event.sender !== ctx.win.webContents || !event.senderFrame || event.senderFrame !== ctx.win.webContents.mainFrame) {
      throw new Error("invalid_request");
    }
    return authManager.getActivity();
  });
  let confirmingMemory = false;
  ipcMain.handle("auth:forgetMemory", async (event, id: unknown) => {
    if (confirmingMemory || event.senderFrame !== ctx.win.webContents.mainFrame) throw new Error("invalid_request");
    confirmingMemory = true;
    try {
      return await authManager.forgetMemory(id, async text => {
        const t = memoryLabels(authManager.getLanguage());
        const result = await dialog.showMessageBox(ctx.win, {
          type: "warning", title: t.title, message: t.warning,
          detail: text, buttons: [t.cancel, t.confirm], defaultId: 0, cancelId: 0,
        });
        return result.response === 1;
      });
    } finally {
      confirmingMemory = false;
    }
  });
  ipcMain.handle("auth:getUsage", () => authManager.getUsage());
  ipcMain.handle("auth:getSession", () => ({
    loggedIn: authManager.isLoggedIn(),
    language: authManager.getLanguage(),
  }));

  ipcMain.handle("auth:signup", async (_e, { email, password }: { email: string; password: string }) => {
    await authManager.signup(email, password);
    await ctx.onLoggedIn();
    return { loggedIn: true };
  });

  ipcMain.handle("auth:login", async (_e, { email, password }: { email: string; password: string }) => {
    await authManager.login(email, password);
    await ctx.onLoggedIn();
    return { loggedIn: true };
  });

  ipcMain.handle("auth:logout", async () => {
    ctx.connection.disconnect();
    await authManager.logout();
    ctx.onLoggedOut();
  });

  ipcMain.handle("pcAgent:get", () => isPcAgentBetaOn());
  ipcMain.handle("pcAgent:set", (_e, on: unknown) => {
    if (typeof on !== "boolean") throw new Error("invalid_request");
    setPcAgentBeta(on);
    // Re-announce the features now; the server replaces them on every client_hello, so no reconnect is needed.
    ctx.connection.send({ type: "client_hello", features: clientFeatures(on, isScreenPermissionOn()) });
    return on;
  });
  ipcMain.handle("chromeControl:get", () => chromeControlEnabled());
  ipcMain.handle("chromeControl:set", async (_e, on: unknown) => {
    if (typeof on !== "boolean") throw new Error("invalid_request");
    const r = on ? await enableChromeControl() : await disableChromeControl();
    return { ok: r.ok, message: r.message, enabled: await chromeControlEnabled() };
  });
  ipcMain.handle("inputPermission:request", () => requestInputPermission());

  ipcMain.handle("screenPermission:get", () => readScreenPermission());
  ipcMain.handle("screenPermission:set", (_e, on: unknown) => {
    if (typeof on !== "boolean") throw new Error("invalid_request");
    setScreenPermission(on);
    ctx.connection.send({ type: "client_hello", features: clientFeatures(isPcAgentBetaOn(), on) });
    return on;
  });

  ipcMain.handle("planner:get", () => authManager.getPlannerModel());
  ipcMain.handle("planner:set", async (_e, provider: unknown, model: unknown, apiKey: unknown) => {
    if (typeof provider !== "string" || typeof model !== "string" || typeof apiKey !== "string") throw new Error("invalid_request");
    await authManager.setPlannerModel(provider, model, apiKey);
  });
  ipcMain.handle("planner:clear", () => authManager.clearPlannerModel());

  ipcMain.handle("auth:setGroqKey", async (_e, apiKey: string) => {
    await authManager.setGroqKey(apiKey);
  });

  ipcMain.handle("settings:setLanguage", async (_e, language: string) => {
    await authManager.setLanguage(language);
  });

  ipcMain.on("audio:chunk", (_e, base64: string) => {
    ctx.connection.send({ type: "audio_chunk", data: base64 });
  });

  ipcMain.on("audio:end", () => {
    ctx.connection.send({ type: "audio_end" });
  });

  ipcMain.on("connection:retryNow", () => {
    ctx.connection.retryNow();
  });

  // Renderer is the source of truth for whether it's currently recording/
  // processing a turn (via hotkey or the mic button) — main just needs to know
  // so it doesn't auto-install an update mid-conversation. See updater/autoUpdate.ts.
  ipcMain.on("conversation:setActive", (_e, active: boolean) => {
    ctx.onConversationActiveChanged(active);
  });

  ipcMain.on("conversation:cancelAutomation", () => {
    // The same panel/hotkey stops either a Karvix 2 PC task or an old-style automation.
    if (!cancelActiveAgentTask((m) => ctx.connection.send(m), ctx.win)) requestCancelActiveAutomation((m) => ctx.connection.send(m), ctx.win);
  });

  // Phase 1 slice 4 (server/src/toolLoop.ts's cooperative cancellation) —
  // tells the server to stop the in-flight turn's tool loop, not automation-
  // specific. Safe to send even when nothing is running server-side.
  ipcMain.on("conversation:cancelTask", () => {
    ctx.connection.send({ type: "task_cancel" });
  });

  ipcMain.on("shell:openMicSettings", () => {
    shell.openExternal("ms-settings:privacy-microphone");
  });

  ipcMain.on("shell:openPrivacyPolicy", () => {
    shell.openExternal(`${SERVER_HTTP_URL}/privacy`);
  });

  // Viewing/removing custom apps (added via the add_custom_app tool, see
  // tools/addCustomApp.ts) is a plain Settings action, not voice-driven —
  // lower stakes than adding one, no need for a confirmation round-trip.
  ipcMain.handle("customApps:list", () => listCustomApps());
  ipcMain.handle("customApps:remove", (_e, name: string) => removeCustomApp(name));

  // Linux-only native TTS fallback — see tts/nativeTts.ts for why. No-op to
  // register on other platforms; renderer only calls these when
  // window.jarvis.platform === "linux".
  ipcMain.handle("tts:speak", (_e, text: string, language: string) => speakNative(text, language));

  // Natural local voice. Returns base64 WAV, or null => renderer uses the system voice.
  ipcMain.handle("voice:status", (_e, language: unknown) =>
    typeof language === "string" ? neuralVoice.status(language) : "unsupported");
  ipcMain.handle("voice:synthesize", (_e, text: unknown, language: unknown) => {
    if (typeof text !== "string" || typeof language !== "string" || text.length > 2000) return null;
    return neuralVoice.synthesize(text, language);
  });
  ipcMain.handle("voice:beginStop", (event) => event.senderFrame === ctx.win.webContents.mainFrame ? stopKeyword.begin() : null);
  ipcMain.handle("voice:acceptStop", (event, id: unknown, samples: unknown, rate: unknown) =>
    event.senderFrame === ctx.win.webContents.mainFrame ? stopKeyword.accept(id, samples, rate) : null);
  ipcMain.on("voice:endStop", (event, id: unknown) => {
    if (event.senderFrame === ctx.win.webContents.mainFrame) stopKeyword.end(id);
  });
  prepareStopKeyword();
  ipcMain.on("tts:stop", () => {
    void stopNative();
  });
}
