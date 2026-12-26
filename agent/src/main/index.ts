import path from "node:path";
// Must be the very first import: authManager.ts/connection.ts read
// process.env.SERVER_HTTP_URL/SERVER_WS_URL at module-load time, so .env has
// to be loaded (when present) before those modules are required. Dev-only in
// practice: .env is never bundled into a packaged app (see
// electron-builder.yml's `files:`), so a packaged build always falls through
// to authManager.ts/connection.ts's own hardcoded production-URL defaults —
// verified by actually tracing the compiled output, not assumed. See
// docs/SETUP.md "Packaging."
import "dotenv/config";
import { app, BrowserWindow } from "electron";
import { autoUpdater } from "electron-updater";
import { authManager } from "./auth/authManager.js";
import { Connection, type ConnectionStatus } from "./ws/connection.js";
import { HotkeyTriggerSource } from "./hotkey/hotkeyTriggerSource.js";
import { dispatchToolCall } from "./tools/index.js";
import { handleAutomationServerMessage, resetActiveAutomation } from "./automation/automationRunner.js";
import { startReminderScheduler } from "./reminders/reminderScheduler.js";
import { registerIpcHandlers } from "./ipc/ipcHandlers.js";
import { createMainWindow } from "./window.js";
import { createTray } from "./tray/trayMenu.js";
import { initAutoUpdater } from "./updater/autoUpdate.js";
import { applyContentSecurityPolicy } from "./csp.js";
import { neuralVoice } from "./voice/neuralVoice.js";
import { handleAgentRequest, handleAgentStatus, resetAgentTask } from "./agent/agentHost.js";
import { closeBrowser } from "./agent/browser/browser.js";
import { startLink } from "./agent/browserLink/link.js";
import { registerHost, writeHost } from "./agent/browserLink/install.js";
import { stopPortal } from "./agent/a11y/portal.js";
import { clientFeatures } from "./agent/pcAgentBeta.js";
import { isPcAgentBetaOn, isScreenPermissionOn } from "./agent/pcAgentBetaStore.js";
import type { ServerMessage } from "../shared/protocol.js";

let win: BrowserWindow;
let conversationActive = false;

function handleServerMessage(msg: ServerMessage): void {
  switch (msg.type) {
    case "auth_ok":
      // Tell the server this build can play natural-voice audio (older builds never send this).
      // "pc_agent" only when the user switched on the Karvix 2 beta in Settings (server then also offers pc_task).
      connection.send({ type: "client_hello", features: clientFeatures(isPcAgentBetaOn(), isScreenPermissionOn()) });
      return;
    case "transcript":
      win.webContents.send("conversation:transcript", msg.text);
      return;
    case "assistant_text":
      conversationActive = false;
      win.webContents.send("conversation:assistantText", msg.text, msg.audioFollows === true, msg.replyId);
      return;
    case "assistant_audio":
      win.webContents.send("conversation:assistantAudio", {
        replyId: msg.replyId,
        seq: msg.seq,
        final: msg.final,
        text: msg.text,
        data: msg.data,
        mimeType: msg.mimeType,
      });
      return;
    case "tool_call": {
      dispatchToolCall(msg.name, msg.args)
        .then((result) => {
          connection.send({ type: "tool_result", callId: msg.callId, result });
          win.webContents.send("conversation:toolActivity", { name: msg.name, result });
        })
        .catch((err) => console.error("[main] dispatchToolCall unexpectedly rejected", err));
      return;
    }
    case "error":
      conversationActive = false;
      win.webContents.send("conversation:error", { code: msg.code, message: msg.message });
      return;
    case "agent_request":
      void handleAgentRequest(msg, (m) => connection.send(m)).catch((err) => console.error("[agent] request failed", err));
      return;
    case "agent_status":
      handleAgentStatus(msg, win);
      return;
    case "automation_start":
    case "automation_action":
    case "automation_stop":
      void handleAutomationServerMessage(msg, (m) => connection.send(m), win);
      return;
  }
}

function handleConnectionStatus(status: ConnectionStatus): void {
  win.webContents.send("connection:status", status);
  if (status === "reconnecting" || status === "error" || status === "idle") {
    resetActiveAutomation(win);
    resetAgentTask(win);
  }
}

const connection = new Connection({
  onStatus: handleConnectionStatus,
  onServerMessage: handleServerMessage,
});

// Lets the Karvix extension in the user's own browser reach this app. An AppImage runs from a temporary mount, so the
// helper must point at the AppImage file itself.
async function startBrowserLink(): Promise<void> {
  const dir = path.join(app.getPath("userData"), "browser-link");
  await startLink(dir);
  registerHost(writeHost(dir, process.env.APPIMAGE || process.execPath));
}

async function afterLogin(): Promise<void> {
  win.webContents.send("auth:sessionChanged", { loggedIn: true });
  await connection.connect();
}

function afterLogout(): void {
  win.webContents.send("auth:sessionChanged", { loggedIn: false });
}

app.whenReady().then(async () => {
  applyContentSecurityPolicy(!app.isPackaged);
  win = createMainWindow();
  startReminderScheduler();
  startBrowserLink().catch((err) => console.warn("[browserLink] unavailable", (err as NodeJS.ErrnoException).code ?? (err as Error).name));
  // Notify without exposing native errors, paths or model data.
  neuralVoice.start(() => {
    if (!win.isDestroyed()) win.webContents.send("voice:statusChanged");
  });

  registerIpcHandlers({
    win,
    connection,
    onLoggedIn: afterLogin,
    onLoggedOut: afterLogout,
    onConversationActiveChanged: (active) => {
      conversationActive = active;
    },
  });

  // Hotkey is now a single "toggle" signal — the renderer (which also has a
  // clickable mic button) is the sole source of truth for whether it's currently
  // recording, and decides start-vs-stop itself. See hotkey/triggerSource.ts.
  const hotkey = new HotkeyTriggerSource();
  hotkey.start(() => win.webContents.send("hotkey:pressed"));

  createTray(win, () => {
    connection.disconnect();
    authManager.logout().then(afterLogout);
  });

  initAutoUpdater(
    () => conversationActive,
    () => autoUpdater.quitAndInstall()
  );

  const restored = await authManager.tryRestoreSession();
  if (restored === "restored") {
    await connection.connect();
  }
  win.webContents.send("auth:sessionChanged", { loggedIn: restored === "restored" });

  // Offline / server cold-starting at launch: the stored token is intact (see tryRestoreSession),
  // so keep trying in the background and sign the user in as soon as the server answers, rather
  // than leaving them on the login screen needing their password. Render's cold start is ~1 min.
  if (restored === "unavailable") {
    for (let attempt = 0; attempt < 12; attempt++) {
      await new Promise((r) => setTimeout(r, 10_000));
      if (authManager.isLoggedIn()) return; // user logged in manually meanwhile
      const retry = await authManager.tryRestoreSession();
      if (retry === "unavailable") continue;
      if (retry === "restored") {
        await connection.connect();
        win.webContents.send("auth:sessionChanged", { loggedIn: true });
      }
      return;
    }
  }
});

// Don't leave the agent's browser or the Wayland keyboard session running after Karvix quits.
app.on("before-quit", () => {
  stopPortal();
  void closeBrowser();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
