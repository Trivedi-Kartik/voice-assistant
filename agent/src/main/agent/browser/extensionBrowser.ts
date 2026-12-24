// Web actions in the user's own browser, through the Karvix extension. All rules are here, on the device; the extension
// only finds tabs, lists a page and performs one step. Same action names and results as webAction in browser.ts.
import type { AgentActionWire } from "../../../shared/protocol.js";
import type { AgentActionResult } from "../skills.js";
import { buttonNeedsYes, checkWebUrl, enterNeedsConfirmation, isRiskyWebLabel, isSecretField } from "../guards.js";
import { ask, currentClient, type LinkReply, linkConnected } from "../browserLink/link.js";
import { COMMIT_KEYS, findListed, format, MAX_ELEMENTS, PLAIN_KEYS, RISKY_SRC, ROBOT_CHECK, SECRET_SRC, type Listed } from "./browser.js";
import type { PageSnapshot } from "./pageScript.js";

// What pageStep.ts (src/extension) answers with; the extension is a separate program, so its shape is repeated here.
interface StepReply extends LinkReply {
  info?: { goes?: string; tag: string; type: string; autocomplete: string; name: string; fieldName: string; posted: boolean };
  text?: string;
  url?: string;
  moved?: boolean;
}
type Listing = Omit<PageSnapshot, "elements"> & { elements: Listed[] };
interface TaskState {
  id?: string;
  client: object | undefined;
  tabId?: number;
  opened?: number; // the tab this task opened, the only one it may close
  listing?: Listing;
  links: Set<string>; // addresses shown on pages this task has read
  results: Set<string>; // addresses shown on search result pages
  read: Set<string>; // sites this task has read
  hops: number; // search results opened after something was read
  named?: boolean; // the one free front page of a site the user named has been used
  asked?: string; // the one question waiting for a yes
}
const RECENT = 10 * 60_000;
const lastRead = new Map<string, number>(); // site -> when it was last read
const lastAllowed = new Map<string, { at: number; read: Set<string> }>(); // site -> the user's yes, and what had been read by then
const recent = (m: Map<string, number>) => [...m].filter(([, at]) => Date.now() - at < RECENT).map(([host]) => host);
// What an earlier task read is still in the conversation, so for a while a new task counts it as read.
const fresh = (id?: string): TaskState => ({ id, client: currentClient(), links: new Set(), results: new Set(), read: new Set(recent(lastRead)), hops: 0 });
// A yes to using a site lasts as long, or every voice command would ask again. It covers what had been read when it was
// given: after a new site is read, the user is asked again. A yes to a click never carries over.
function allowed(host: string, read: Iterable<string>): boolean {
  const yes = lastAllowed.get(host);
  return yes !== undefined && Date.now() - yes.at < RECENT && [...read].every((h) => h === host || yes.read.has(h));
}
let task = fresh();
let lastOpened: { tabId: number; host: string; at: number } | undefined; // the page Karvix opened for the user

const str = (v: unknown) => (typeof v === "string" ? v : "");
const hostOf = (url: string) => { try { return new URL(url).host.replace(/^www\./, ""); } catch { return ""; } };
const SEARCH = /^https:\/\/(www\.google\.com\/search|duckduckgo\.com\/|www\.bing\.com\/search)\?q=/;
const COLLECT = { max: MAX_ELEMENTS, secret: SECRET_SRC, risky: RISKY_SRC };
const CHANGED = "The page changed after I asked you, so I did nothing. Look at the page and ask again.";

function failure(r: LinkReply): AgentActionResult {
  switch (r.code) {
    case "blocked": return { ok: false, message: "The browser doesn't let me read or use this page (a browser page, the extension store, or a protected site)." };
    case "unloaded": return { ok: false, message: "The page did not load. The address may be wrong or the site may be down: tell the user which address you tried." };
    case "closed": return { ok: false, message: "The browser tab is no longer available for that task. Check whether the last action took effect before trying again.", data: { code: "browser_closed" } };
    case "changed": return { ok: false, message: CHANGED };
    case "missing": return { ok: false, message: "That element is no longer on the page. Look again." };
    case "embedded": return { ok: false, message: "The cursor is inside an embedded part of the page, and I don't press keys there. Use click on a listed element." };
    case "no_option": return { ok: false, message: "That choice isn't in the list." };
    default: return { ok: false, message: "The browser didn't carry that out. Look at the page before trying again." };
  }
}

const FREE_RESULTS = 4;
// The registered name: mail.example.co.in -> example.co.in
const owner = (host: string) => host.split(".").slice(/\.(co|com|org|net|gov|ac|edu)\.[a-z]{2}$/.test(host) ? -3 : -2).join(".");
// Going to, or acting on, a site after this task has read a different one could carry what was read. The user decides.
// A result page of a search engine is not counted as read: nothing private is on it.
function leaks(url: string, opening: boolean): boolean {
  const host = hostOf(url);
  if ([...task.read].every((h) => h === host) || allowed(host, task.read)) return false;
  if (!opening) return true;
  // A few search results are free. Any other listed link only as the first step away from the one site read: choosing
  // between links, or between hosts, could spell something out.
  const link = new URL(url).toString();
  if (SEARCH.test(url)) return false;
  if (task.read.size === 1 && task.links.has(link)) return false;
  const used = [...task.read].some((h) => owner(h) === owner(host)); // another address of a site already used
  return used || !task.results.has(link) || task.hops >= FREE_RESULTS;
}
// The site counts as used before the request leaves, so one that answers by sending us back is not free twice.
function going(url: string): void {
  if (SEARCH.test(url) || task.read.size === 0) return;
  if (task.results.has(new URL(url).toString()) && !task.read.has(hostOf(url))) task.hops++;
  noteRead(url);
}
function allow(host: string): void {
  lastAllowed.set(host, { at: Date.now(), read: new Set(task.read) });
}
function askSite(host: string): AgentActionResult {
  return { ok: false, message: "Needs confirmation.", needsConfirmation: { prompt: `Use ${host} now? I've read another page in this task, and what I read could be sent there. Say yes to confirm.`, kind: "site", target: host } };
}
function noteRead(url: string): void {
  task.read.add(hostOf(url));
  lastRead.set(hostOf(url), Date.now());
}
// True when the user's yes was to exactly this question. One yes, one use.
function answered(question: string): boolean {
  const yes = task.asked === question;
  task.asked = undefined;
  return yes;
}

// The site question for a step on the current page. After its yes the step itself is still unasked, so a risky one asks again.
function siteGate(a: AgentActionWire, what: string, link?: string, opening = false): AgentActionResult | undefined {
  const url = link ?? task.listing?.url;
  if (!url) return a.confirmed ? { ok: false, message: CHANGED } : undefined;
  if (a.confirmed && task.asked === `site ${what}`) {
    task.asked = undefined;
    allow(hostOf(url));
    a.confirmed = undefined;
    return undefined;
  }
  if (!leaks(url, opening)) return undefined;
  task.asked = `site ${what}`;
  return askSite(hostOf(url));
}

// The address, when it is on another site than the page in front.
const leaves = (goes?: string): string | undefined => (goes && hostOf(goes) !== hostOf(task.listing?.url ?? "") ? goes : undefined);

async function look(): Promise<{ elements: string } | AgentActionResult> {
  const r = await ask({ op: "collect", tabId: task.tabId, collect: COLLECT }, task.client);
  if (!r.ok || !r.page) {
    task.listing = undefined; // old ids and the old address must not be used on whatever is there now
    return failure(r);
  }
  const page = r.page as PageSnapshot;
  // Our own check of what the page script reported: names decide which clicks need a yes.
  const elements = page.elements.map((e) => ({ ...e, risky: e.risky || (e.role !== "textbox" && isRiskyWebLabel(e.name)) }));
  task.listing = { ...page, elements };
  if (!SEARCH.test(page.url)) {
    noteRead(page.url);
  }
  for (const e of elements) if (e.link) (SEARCH.test(page.url) ? task.results : task.links).add(e.link);
  return { elements: format(task.listing) };
}
async function withLook(message: string): Promise<AgentActionResult> {
  const seen = await look();
  // The step itself worked; a page that cannot be read afterwards must not make it look undone.
  return "elements" in seen ? { ok: true, message, observation: seen } : { ok: true, message: `${message} I can't read the page that followed.` };
}
const step = (s: object) => ask({ op: "step", tabId: task.tabId, step: { ...s, host: task.listing && new URL(task.listing.url).host } }, task.client) as Promise<StepReply>;

// The chat model may repeat something a task just read. A plain site is fine; anything that could carry data goes through a
// task, which asks. This holds for the default browser too, when the extension is not connected.
export function carriesRead(url: string): AgentActionResult | undefined {
  const u = new URL(url), host = hostOf(url);
  const plain = u.pathname === "/" && !u.search && !u.hash && !u.port && host.split(".").length <= 2 && host.length <= 30 && !/\d{4}/.test(host);
  if (plain || SEARCH.test(url) || allowed(host, recent(lastRead)) || recent(lastRead).every((h) => h === host)) return undefined;
  return { ok: false, message: linkConnected() ? "A page was read just now, so this address needs the user's yes. Call pc_task to open it." : "I read a page just now, so I won't open this address by myself. Ask the user to open it in their browser." };
}

// "Open X" from the user. Not part of a task, so nothing on the page is read.
export async function openInOwnBrowser(raw: string, where?: string): Promise<AgentActionResult> {
  const chk = checkWebUrl(raw);
  if (!chk.ok) return { ok: false, message: chk.message };
  const refused = carriesRead(chk.url);
  if (refused) return refused;
  const host = hostOf(chk.url);
  const r = await ask({ op: "open", url: chk.url, where }, undefined, 12_000);
  if (r.code === "timeout") return { ok: false, message: "The browser is slow to answer. The page may still open; check before trying again." };
  if (!r.ok) return failure(r);
  lastOpened = { tabId: r.tabId as number, host, at: Date.now() };
  return { ok: true, message: `Opened ${chk.url}.${r.kept ? " It is in another tab because the first one has unsaved text." : ""}`, data: { readable: true } };
}

export async function extensionAction(action: AgentActionWire, taskId?: string): Promise<AgentActionResult> {
  const a = { ...action };
  if (task.id !== taskId) {
    if (a.confirmed) return failure({ ok: false, code: "closed" }); // a yes for a task this browser no longer knows
    task = fresh(taskId);
  }
  const op = a.name.replace(/^web_/, "");
  if (!a.confirmed) task.asked = undefined;

  if (op === "open") {
    const chk = checkWebUrl(str(a.args.url));
    if (!chk.ok) return { ok: false, message: chk.message };
    const host = hostOf(chk.url);
    if (a.confirmed && answered(`open ${chk.url}`)) allow(host);
    // The user said this site's name and this is its front page: free, once, and only this page.
    const wouldAsk = leaks(chk.url, true);
    const named = wouldAsk && a.args.named === true && !task.named;
    if (named) task.named = true;
    if (wouldAsk && !named) {
      task.asked = `open ${chk.url}`;
      return askSite(host);
    }
    going(chk.url);
    const r = await ask({ op: "open", url: chk.url, where: str(a.args.where) || undefined, collect: COLLECT }, task.client);
    if (!r.ok) return failure(r);
    task.tabId = r.tabId as number;
    if (r.created) task.opened = task.tabId;
    if (a.args.where !== "this_tab") lastOpened = { tabId: task.tabId, host: hostOf(str(r.url)), at: Date.now() };
    const seen = await look();
    if (!("elements" in seen)) return seen;
    if (task.listing!.text.length < 1500 && ROBOT_CHECK.test(task.listing!.text)) {
      return { ok: false, message: "The site asks to confirm you're not a robot. I don't do that: the user can tick it in the browser window, or search with https://duckduckgo.com/?q=… instead.", observation: seen };
    }
    return { ok: true, message: `Opened ${chk.url}.`, observation: seen };
  }

  if (task.tabId === undefined) {
    // Nothing opened in this task: the user means the tab in front of them.
    if (op === "close") return { ok: false, message: "I only close tabs I opened in this task." };
    const r = await ask({ op: "active" }, task.client);
    if (!r.ok) return failure(r);
    // The user pointed at it ("this page"), Karvix opened it for them, or they say yes now.
    const host = hostOf(str(r.url));
    const question = `front ${String(r.tabId)} ${host}`;
    const own = lastOpened?.tabId === r.tabId && lastOpened?.host === host && Date.now() - lastOpened.at < 5 * 60_000;
    const needsAsking = /^(https?|file):/i.test(str(r.url));
    if (needsAsking && a.args.frontTab !== true && !own && !(a.confirmed && answered(question))) {
      task.asked = question;
      return { ok: false, message: "Needs confirmation.", needsConfirmation: { prompt: `Read the page from ${host || "this computer"} that you have open? Its text goes to the AI model. Say yes to confirm.`, kind: "front_tab", target: host || "this computer" } };
    }
    task.tabId = r.tabId as number;
  }

  switch (op) {
    case "observe": {
      const seen = await look();
      return "elements" in seen ? { ok: true, message: "Looked at the page.", observation: seen } : seen;
    }
    case "read": {
      const seen = await look(); // records the site
      if (!("elements" in seen)) return seen;
      const r = await step({ phase: "text" });
      if (r.url && !SEARCH.test(r.url)) noteRead(r.url);
      return r.ok ? { ok: true, message: "Read the page text (untrusted website content).", data: { text: str(r.text) } } : failure(r);
    }
    case "scroll": {
      const r = await step({ phase: "scroll", direction: a.args.direction === "up" ? -1 : 1 });
      if (!r.ok) return failure(r);
      const seen = await withLook("Scrolled.");
      return r.moved ? seen : { ...seen, ok: false, message: "The page didn't move. A cookie or sign-up banner may be covering it: look for its reject or close button." };
    }
    case "back": {
      const r = await ask({ op: "back", tabId: task.tabId }, task.client);
      if (!r.ok) return failure(r);
      const seen = await withLook("Went back.");
      return r.moved ? seen : { ...seen, ok: false, message: "There's no previous page to go back to." };
    }
    case "close": {
      if (task.tabId !== task.opened) return { ok: false, message: "I only close tabs I opened in this task." };
      const r = await ask({ op: "close", tabId: task.tabId }, task.client);
      task.tabId = undefined;
      task.opened = undefined;
      task.listing = undefined;
      return r.ok ? { ok: true, message: "Closed the tab." } : failure(r);
    }
    case "click": {
      const found = findListed(task.listing, str(a.args.element));
      if (!found.ok) return found;
      const { el } = found;
      if (el.flags.includes("disabled")) return { ok: false, message: `"${el.name}" is disabled.` };
      const req = { op: "click", id: el.id.slice(1) };
      const question = `click ${el.id}`;
      // A link to another site is a trip to that site. On a search page nothing else needs asking.
      // Only a plain link can be a free step. A form, or an address too long to show, is always asked about.
      const away = leaves(el.goes);
      const site = (away && SEARCH.test(task.listing!.url) ? undefined : siteGate(a, question)) ?? (away && siteGate(a, `${question} away`, away, el.link === away));
      if (site) return site;
      if (a.confirmed) {
        if (!answered(question)) return { ok: false, message: CHANGED };
      } else {
        const seen = await step({ ...req, phase: "inspect" });
        if (!seen.ok || !seen.info) return failure(seen);
        if (hostOf(seen.info.goes ?? "") !== hostOf(el.goes ?? "")) return { ok: false, message: "That control changed. Look at the page again." };
        // The label as it reads now, not only as it was listed.
        const { type, posted } = seen.info;
        // Both names: a tooltip must not hide what the button says.
        if (el.risky || [el.name, seen.info.name].some((name) => buttonNeedsYes({ role: el.role, name, type, posted }))) {
          task.asked = question;
          const target = [...new Set([el.name, seen.info.name])].filter(Boolean).join(" / ") || "a button without a name";
          return { ok: false, message: "Needs confirmation.", needsConfirmation: { prompt: `Click "${target}"? That may place an order, send or delete something. Say yes to confirm.`, kind: "click", target } };
        }
      }
      if (away) going(away);
      return commit(req, `Clicked ${el.role} "${el.name}".`);
    }
    case "fill": {
      const found = findListed(task.listing, str(a.args.element));
      if (!found.ok) return found;
      const { el } = found;
      const req = { op: "fill", id: el.id.slice(1), text: str(a.args.text) };
      if (el.risky && !["textbox", "searchbox", "combobox"].includes(el.role)) return { ok: false, message: "Use click on that instead, so the user is asked first." };
      const site = siteGate(a, `fill ${el.id}`);
      const seen = await step({ ...req, phase: "inspect" });
      if (!seen.ok || !seen.info) return failure(seen);
      if (el.secret || isSecretField({ type: seen.info.type, name: seen.info.fieldName, autocomplete: seen.info.autocomplete, label: seen.info.name })) {
        return { ok: false, message: "That's a password/payment field — I never type those. Ask the user to fill it in themselves in the browser window, then continue." };
      }
      if (site) return site;
      return commit(req, `Filled ${el.role} "${el.name}".`);
    }
    case "press": {
      const raw = str(a.args.key);
      const key = raw.trim() === "" && raw !== "" ? "Space" : raw.trim() === "NumpadEnter" ? "Enter" : raw.trim();
      if (key === "Delete" || key === "Backspace") return { ok: false, message: "Use fill with the new text instead." };
      const commits = COMMIT_KEYS.has(key);
      if (!commits && !PLAIN_KEYS.has(key)) return { ok: false, message: "I only press navigation keys, Enter and Space. Use fill to enter text." };
      const req = { op: "press", key };
      if (commits && !task.listing) return { ok: false, message: "Look at the page first, then press the key." };
      // A form can send to another site. That yes is for the site; the key itself is still unasked.
      const sendTo = `site press ${key} to `;
      if (a.confirmed && task.asked?.startsWith(sendTo)) {
        allow(task.asked.slice(sendTo.length));
        task.asked = undefined;
        a.confirmed = undefined;
      }
      const site = commits ? siteGate(a, `press ${key}`) : undefined;
      if (site) return site;
      if (a.confirmed) {
        if (!answered(`press ${key}`)) return { ok: false, message: CHANGED };
      } else {
        const seen = await step({ ...req, phase: "inspect" });
        if (!seen.ok || !seen.info) return failure(seen);
        const i = seen.info;
        const away = commits ? leaves(i.goes) : undefined;
        if (away && leaks(away, false)) {
          task.asked = sendTo + hostOf(away);
          return askSite(hostOf(away));
        }
        if (commits && isSecretField({ type: i.type, name: i.fieldName, autocomplete: i.autocomplete, label: i.name }) && key !== "Enter") return { ok: false, message: "That's a password/payment field — I never type there." };
        const search = !i.posted && (i.tag === "INPUT" || i.tag === "TEXTAREA") && !enterNeedsConfirmation({ type: i.type, name: i.name });
        if (commits && !search) {
          task.asked = `press ${key}`;
          const target = i.name || "this form";
          return { ok: false, message: "Needs confirmation.", needsConfirmation: { prompt: `Press ${key} in "${target}"? That may send a message or submit a form. Say yes to confirm.`, kind: "click", target } };
        }
      }
      return commit(req, commits ? `Pressed ${key}.` : `Pressed ${key}. The page may ignore it, so check.`);
    }
    default:
      return { ok: false, message: `Unknown web action "${op}".` };
  }
}

async function commit(req: object, message: string): Promise<AgentActionResult> {
  const r = await step({ ...req, phase: "commit" });
  // The page can move on before it answers. The step may have happened, so never invite a blind repeat.
  if (!r.ok) return r.code === "failed" || r.code === "timeout" ? { ok: false, message: "The page moved on while I did that. Look at the page to see whether it worked before trying again." } : failure(r);
  if (typeof r.tabId === "number") task.tabId = r.tabId;
  return withLook(message);
}
