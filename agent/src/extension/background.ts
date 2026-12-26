// The Karvix extension. It answers requests from the Karvix app on this computer and does nothing on its own.
// It holds no policy: which page, which button and whether the user said yes are decided in the app (extensionBrowser.ts).
import { collectPage } from "../main/agent/browser/pageScript.js";
import { pageStep, type StepRequest, type StepResult } from "./pageStep.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
declare const chrome: any;
const HOST = "co.dyrect.karvix";
type Tab = { id: number; url?: string; pendingUrl?: string; title?: string; status?: string; windowId: number };
type Request = { id: number; op: string; tabId?: number; url?: string; where?: string; collect?: object; step?: StepRequest };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let port: any;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const web = (url?: string) => /^https?:\/\//i.test(url ?? "");
const blank = (url?: string) => /^(chrome:\/\/newtab|chrome:\/\/new-tab-page|edge:\/\/newtab|about:blank|$)/i.test(url ?? "");

function connect(): void {
  if (port) return;
  const p = (port = chrome.runtime.connectNative(HOST));
  p.onMessage.addListener((m: Request | { linked: boolean }) => {
    if ("linked" in m) return void badge(true);
    void handle(m).then(
      (result) => p.postMessage({ id: m.id, ...result }),
      (err) => p.postMessage({ id: m.id, ok: false, code: /showing error page/i.test(String(err)) ? "unloaded" : /cannot access|cannot be scripted|extensions gallery/i.test(String(err)) ? "blocked" : /no tab with id|no window/i.test(String(err)) ? "closed" : "failed" })
    );
  });
  p.onDisconnect.addListener(() => {
    void chrome.runtime.lastError; // Karvix is not running or not installed: try again on the alarm
    if (port === p) port = undefined;
    badge(false);
  });
}
function badge(on: boolean): void {
  chrome.action.setTitle({ title: on ? "Karvix is connected" : "Karvix is not running" });
  chrome.action.setBadgeText({ text: on ? "" : "off" });
}

const run = async <T>(tabId: number, func: (arg: never) => T, arg: unknown): Promise<T> =>
  (await chrome.scripting.executeScript({ target: { tabId }, func, args: [arg] }))[0].result;

async function active(): Promise<Tab | undefined> {
  const win = await chrome.windows.getLastFocused({ windowTypes: ["normal"], populate: true }).catch(() => undefined);
  return win?.tabs?.find((t: Tab & { active: boolean }) => t.active);
}
async function ownTab(): Promise<Tab | undefined> {
  const { karvixTab } = await chrome.storage.session.get("karvixTab");
  return karvixTab === undefined ? undefined : chrome.tabs.get(karvixTab).catch(() => undefined);
}
// A tab we may load over: never one where the user has typed something.
async function replaceable(tab: Tab | undefined): Promise<boolean> {
  if (!tab) return false;
  if (!web(tab.url)) return blank(tab.url);
  return run(tab.id, pageStep, { phase: "unsaved" }).then((r) => !r.unsaved, () => false);
}

// Loaded, and the number of visible controls has stopped growing. A page already looked at only gets a short check; a new
// one that stays tiny is given longer, because many sites draw themselves after loading.
const lookedAt = new Map<number, string>();
async function settle(tabId: number): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < 12_000 && (await chrome.tabs.get(tabId)).status !== "complete") await sleep(150);
  const url = (await chrome.tabs.get(tabId)).url ?? "";
  const known = lookedAt.get(tabId) === url;
  lookedAt.set(tabId, url);
  let last = -1;
  let since = Date.now();
  const drawn = Date.now();
  while (Date.now() - drawn < 5000) {
    const [controls, text] = (await run(tabId, pageStep, { phase: "size" }).catch(() => null))?.size ?? [-1, 0];
    if (controls !== last) { last = controls; since = Date.now(); }
    const enough = controls >= 8 || text >= 200;
    if (Date.now() - since >= (known ? 200 : enough ? 700 : 2000)) return;
    await sleep(100);
  }
}
const describe = async (tabId: number) => { const t: Tab = await chrome.tabs.get(tabId); return { ok: true, tabId, url: t.url ?? "", title: t.title ?? "" }; };

async function open(url: string, where?: string): Promise<{ tabId: number; kept: boolean; created: boolean }> {
  if (!web(url)) throw new Error("not a web address");
  let target: Tab | undefined;
  let kept = false;
  if (where !== "new_tab") {
    const now = await active();
    const wanted = where === "this_tab" ? now : (await ownTab()) ?? (blank(now?.url) ? now : undefined);
    if (await replaceable(wanted)) target = wanted;
    else kept = Boolean(wanted);
  }
  let tab: Tab;
  if (target) tab = await chrome.tabs.update(target.id, { url, active: true });
  else if (await active()) tab = await chrome.tabs.create({ url, active: true });
  else tab = (await chrome.windows.create({ url })).tabs[0];
  // The user's own tab stays theirs, even when they let a page open in it.
  if (!(target && where === "this_tab")) await chrome.storage.session.set({ karvixTab: tab.id });
  await chrome.windows.update(tab.windowId, { focused: true }).catch(() => undefined);
  await sleep(300); // the old page can still report "complete" for a moment
  return { tabId: tab.id, kept, created: !target };
}

async function handle(m: Request): Promise<object> {
  switch (m.op) {
    case "open": {
      const { tabId, kept, created } = await open(m.url ?? "", m.where);
      lookedAt.delete(tabId);
      return { ...(await describe(tabId)), kept, created };
    }
    case "active": {
      const tab = await active();
      return tab ? describe(tab.id) : { ok: false, code: "closed" };
    }
    case "collect":
      await settle(m.tabId!);
      return { ...(await describe(m.tabId!)), page: await run(m.tabId!, collectPage as (arg: never) => unknown, m.collect) };
    case "back": {
      const before = (await chrome.tabs.get(m.tabId!)).url;
      await chrome.tabs.goBack(m.tabId!).catch(() => undefined);
      await sleep(400);
      return { ...(await describe(m.tabId!)), moved: (await chrome.tabs.get(m.tabId!)).url !== before };
    }
    case "close":
      await chrome.tabs.remove(m.tabId!);
      return { ok: true };
    case "step": {
      let opened: number | undefined;
      const onCreated = (t: Tab & { openerTabId?: number }) => { if (t.openerTabId === m.tabId) opened = t.id; };
      chrome.tabs.onCreated.addListener(onCreated);
      try {
        const step: StepResult = await run(m.tabId!, pageStep as (arg: never) => StepResult, m.step);
        if (m.step?.phase !== "commit") return { ...step };
        if (step?.openUrl && web(step.openUrl)) opened = (await chrome.tabs.create({ url: step.openUrl, openerTabId: m.tabId, active: true })).id;
        await sleep(400);
        if (opened !== undefined) await chrome.storage.session.set({ karvixTab: opened });
        return { ...(step ?? { ok: true }), tabId: opened ?? m.tabId };
      } finally {
        chrome.tabs.onCreated.removeListener(onCreated);
      }
    }
    default:
      return { ok: false, code: "failed" };
  }
}

// Several Chrome profiles can be connected: the app uses the one the user touched last.
chrome.windows.onFocusChanged.addListener((id: number) => { if (id !== -1) { connect(); port?.postMessage({ focus: true }); } });
chrome.tabs.onRemoved.addListener((id: number) => lookedAt.delete(id));
chrome.alarms.create("karvix", { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(connect);
chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
chrome.action.onClicked.addListener(connect);
connect();
