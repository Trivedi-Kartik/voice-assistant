import { contextBridge, ipcRenderer } from "electron";

// The ONLY bridge into the renderer. No ipcRenderer, no require, no Node APIs are
// ever exposed directly — just this narrow, explicit set of calls. See
// docs/ARCHITECTURE.md "Project structure".
contextBridge.exposeInMainWorld("jarvis", {
  // Plain string, not an IPC call — renderer needs this synchronously to
  // decide which TTS engine to construct. See renderer/audio/ttsPlayback.ts.
  platform: process.platform,
  tts: {
    speak: (text: string, language: string) => ipcRenderer.invoke("tts:speak", text, language),
    stop: () => ipcRenderer.send("tts:stop"),
  },
  voice: {
    status: (language: string) => ipcRenderer.invoke("voice:status", language),
    onStatusChanged: (cb: () => void) => {
      const listener = () => cb();
      ipcRenderer.on("voice:statusChanged", listener);
      return () => { ipcRenderer.removeListener("voice:statusChanged", listener); };
    },
    synthesize: (text: string, language: string) => ipcRenderer.invoke("voice:synthesize", text, language),
    beginStop: () => ipcRenderer.invoke("voice:beginStop"),
    acceptStop: (id: number, samples: Float32Array, rate: number) => ipcRenderer.invoke("voice:acceptStop", id, samples, rate),
    endStop: (id: number) => ipcRenderer.send("voice:endStop", id),
  },
  consent: {
    hasConsented: () => ipcRenderer.invoke("consent:hasConsented"),
    record: () => ipcRenderer.invoke("consent:record"),
  },
  auth: {
    getMemories: (after?: string) => ipcRenderer.invoke("auth:getMemories", after),
    getActivity: () => ipcRenderer.invoke("auth:getActivity"),
    forgetMemory: (id: string) => ipcRenderer.invoke("auth:forgetMemory", id),
    getUsage: () => ipcRenderer.invoke("auth:getUsage"),
    getSession: () => ipcRenderer.invoke("auth:getSession"),
    signup: (email: string, password: string) => ipcRenderer.invoke("auth:signup", { email, password }),
    login: (email: string, password: string) => ipcRenderer.invoke("auth:login", { email, password }),
    logout: () => ipcRenderer.invoke("auth:logout"),
    setGroqKey: (apiKey: string) => ipcRenderer.invoke("auth:setGroqKey", apiKey),
    onSessionChanged: (cb: (payload: { loggedIn: boolean }) => void) => {
      ipcRenderer.on("auth:sessionChanged", (_e, payload) => cb(payload));
    },
  },
  chromeControl: {
    get: () => ipcRenderer.invoke("chromeControl:get") as Promise<boolean>,
    set: (on: boolean) => ipcRenderer.invoke("chromeControl:set", on) as Promise<{ ok: boolean; message: string; enabled: boolean }>,
  },
  inputPermission: {
    request: () => ipcRenderer.invoke("inputPermission:request") as Promise<{ ok: boolean; message: string }>,
  },
  screenPermission: {
    get: () => ipcRenderer.invoke("screenPermission:get") as Promise<boolean>,
    set: (on: boolean) => ipcRenderer.invoke("screenPermission:set", on) as Promise<boolean>,
  },
  pcAgent: {
    get: () => ipcRenderer.invoke("pcAgent:get") as Promise<boolean>,
    set: (on: boolean) => ipcRenderer.invoke("pcAgent:set", on) as Promise<boolean>,
  },
  planner: {
    get: () => ipcRenderer.invoke("planner:get"),
    set: (provider: string, model: string, apiKey: string) => ipcRenderer.invoke("planner:set", provider, model, apiKey),
    clear: () => ipcRenderer.invoke("planner:clear"),
  },
  settings: {
    setLanguage: (language: string) => ipcRenderer.invoke("settings:setLanguage", language),
  },
  audio: {
    sendChunk: (base64: string) => ipcRenderer.send("audio:chunk", base64),
    sendEnd: () => ipcRenderer.send("audio:end"),
  },
  connection: {
    retryNow: () => ipcRenderer.send("connection:retryNow"),
    onStatus: (cb: (status: string) => void) => {
      ipcRenderer.on("connection:status", (_e, status) => cb(status));
    },
  },
  conversation: {
    onTranscript: (cb: (text: string) => void) => {
      ipcRenderer.on("conversation:transcript", (_e, text) => cb(text));
    },
    onAssistantText: (cb: (text: string, audioFollows: boolean, replyId?: string) => void) => {
      ipcRenderer.on("conversation:assistantText", (_e, text, audioFollows, replyId) =>
        cb(text, audioFollows === true, typeof replyId === "string" ? replyId : undefined)
      );
    },
    onAssistantAudio: (
      cb: (chunk: { replyId: string; seq: number; final: boolean; text: string; data?: string; mimeType?: string }) => void
    ) => {
      ipcRenderer.on("conversation:assistantAudio", (_e, chunk) => cb(chunk));
    },
    onError: (cb: (payload: { code: string; message: string }) => void) => {
      ipcRenderer.on("conversation:error", (_e, payload) => cb(payload));
    },
    onToolActivity: (cb: (payload: { name: string; result: { ok: boolean; message: string } }) => void) => {
      ipcRenderer.on("conversation:toolActivity", (_e, payload) => cb(payload));
    },
    setActive: (active: boolean) => ipcRenderer.send("conversation:setActive", active),
    onAutomationStart: (cb: (payload: { goal: string }) => void) => {
      ipcRenderer.on("conversation:automationStart", (_e, payload) => cb(payload));
    },
    onAutomationStep: (cb: (payload: { action: { risk: string; reasoning: string }; ok: boolean; message: string }) => void) => {
      ipcRenderer.on("conversation:automationStep", (_e, payload) => cb(payload));
    },
    onAutomationStop: (cb: () => void) => {
      ipcRenderer.on("conversation:automationStop", () => cb());
    },
    cancelAutomation: () => ipcRenderer.send("conversation:cancelAutomation"),
    cancelTask: () => ipcRenderer.send("conversation:cancelTask"),
  },
  hotkey: {
    onPress: (cb: () => void) => {
      ipcRenderer.on("hotkey:pressed", () => cb());
    },
  },
  shell: {
    openMicSettings: () => ipcRenderer.send("shell:openMicSettings"),
    openPrivacyPolicy: () => ipcRenderer.send("shell:openPrivacyPolicy"),
  },
  customApps: {
    list: () => ipcRenderer.invoke("customApps:list"),
    remove: (name: string) => ipcRenderer.invoke("customApps:remove", name),
  },
});
