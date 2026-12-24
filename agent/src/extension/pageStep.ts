// Runs INSIDE the web page, in the extension's isolated world. Fully self-contained: Chrome serializes the function.
// inspect remembers one node and reports what it is; commit acts only if that same node still reads the same.

export interface StepRequest {
  phase: "inspect" | "commit" | "scroll" | "text" | "unsaved" | "size";
  op?: "click" | "fill" | "press";
  id?: string; // data-kvx number; press uses the focused element
  text?: string;
  key?: string;
  host?: string; // the site the app believes this is; anything else is refused
  direction?: 1 | -1;
}

export interface StepResult {
  ok: boolean;
  code?: "missing" | "changed" | "embedded" | "unsupported" | "no_option";
  info?: { goes?: string; tag: string; type: string; autocomplete: string; name: string; fieldName: string; posted: boolean; disabled: boolean };
  text?: string;
  moved?: boolean;
  unsaved?: boolean;
  size?: [number, number];
  url?: string;
  openUrl?: string; // a link meant for a new tab: a page may not open one without a real click, so the extension does
}

export function pageStep(req: StepRequest): StepResult {
  type Asked = { what: string; node: Element; print: string };
  const w = window as unknown as { __kvxAsked?: Asked };
  const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, 80);

  if (req.phase === "text") return { ok: true, url: location.href.slice(0, 2000), text: (document.body?.innerText ?? "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 6000) };
  if (req.phase === "size") {
    const shown = Array.from(document.querySelectorAll("a[href],button,input,textarea,select")).filter((e) => e.getClientRects().length > 0).length;
    return { ok: true, size: [shown, document.body?.innerText.trim().length ?? 0] };
  }
  if (req.phase === "unsaved") {
    // Anything typed and not sent. Search boxes do not count.
    const unsaved = Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLElement>("input,textarea,[contenteditable=''],[contenteditable='true']")).some((e) => {
      if (e instanceof HTMLTextAreaElement) return e.value.trim() !== "" && e.value !== e.defaultValue;
      if (e instanceof HTMLInputElement) return /^(text|email|tel|url|number|password)$/.test(e.type) && e.getAttribute("role") !== "searchbox" && !/search|^q$/i.test(`${e.name} ${e.getAttribute("aria-label") ?? ""}`) && e.value !== "" && e.value !== e.defaultValue;
      return (e.innerText ?? "").trim() !== "";
    });
    return { ok: true, unsaved };
  }
  if (req.host !== undefined && location.host !== req.host) return { ok: false, code: "changed" };
  if (req.phase === "scroll") {
    const before = window.scrollY;
    window.scrollBy({ top: (req.direction ?? 1) * Math.round(window.innerHeight * 0.8), behavior: "instant" as ScrollBehavior });
    return { ok: true, moved: (window.scrollY - before) * (req.direction ?? 1) > 0 };
  }

  // Ids are only trusted on a document this extension has listed: another page could carry the same attribute.
  if (req.op !== "press" && !(window as unknown as { __kvx?: unknown }).__kvx) return { ok: false, code: "missing" };
  const nodes = req.op === "press" ? [document.activeElement ?? document.body] : Array.from(document.querySelectorAll(`[data-kvx="${CSS.escape(req.id ?? "")}"]`));
  if (nodes.length !== 1 || !nodes[0]) return { ok: false, code: "missing" };
  const node = nodes[0] as HTMLElement;
  const input = node as HTMLInputElement;
  const form = node.closest("form");
  if (req.op === "press" && (/^I?FRAME$/.test(node.tagName) || node.shadowRoot)) return { ok: false, code: "embedded" };
  const whole = node === document.body || node === document.documentElement;
  // Where a click, or Enter here, leads (see goes in pageScript.ts). A submit button wins over a link around it, as in the
  // browser. In a text box Enter uses the form's first submit button, and the key press below uses this same pair.
  const sends = (e?: Element | null): e is HTMLButtonElement => !!e && /^(submit|image)$/.test((e as HTMLButtonElement).type ?? "") && (e as HTMLButtonElement).form instanceof HTMLFormElement;
  const pressed = [node.closest("button,input"), node.closest("label")?.control].find((e) => sends(e)) as HTMLButtonElement | undefined;
  const entry = req.op === "press" && !pressed && node instanceof HTMLInputElement ? node.form : null;
  const by = pressed ?? (entry ? Array.from(document.querySelectorAll("button,input")).filter(sends).find((e) => e.form === entry) : undefined);
  const leads = (): string | undefined => {
    const owner = pressed?.form ?? entry;
    const anchor = node.closest("a,area");
    const target = owner ? by?.getAttribute("formaction") ?? owner.getAttribute("action") ?? "" : anchor ? anchor.getAttribute("href") ?? anchor.getAttribute("xlink:href") : null;
    if (target === null) return undefined;
    try {
      const u = new URL(target, document.baseURI);
      return !/^https?:$/.test(u.protocol) ? undefined : u.href.length <= 2000 ? u.href : `${u.origin}/`;
    } catch {
      return undefined;
    }
  };
  const goes = leads();
  const print = JSON.stringify([goes ?? "", node.tagName, node.getAttribute("role"), node.getAttribute("aria-label"), whole ? "" : node.innerText ?? "", node.getAttribute("href"), input.type ?? "", input.type === "submit" || input.type === "button" ? input.value : "", node.getAttribute("formaction"), form?.getAttribute("action"), form?.getAttribute("method")]);
  const what = `${req.op} ${req.op === "press" ? req.key : req.id}`;

  if (req.phase === "inspect") {
    w.__kvxAsked = { what, node, print };
    const name = whole ? "" : clean(node.getAttribute("aria-label") || input.labels?.[0]?.textContent || input.placeholder || node.title || (/^(submit|button)$/.test(input.type) ? input.value : "") || node.innerText || input.name);
    return { ok: true, info: { goes, tag: node.tagName, type: input.type ?? "", autocomplete: node.getAttribute("autocomplete") ?? "", name, fieldName: input.name ?? "", posted: form?.getAttribute("method")?.toLowerCase() === "post", disabled: Boolean(input.disabled) || node.getAttribute("aria-disabled") === "true" } };
  }

  const was = w.__kvxAsked;
  w.__kvxAsked = undefined; // one inspection, one use
  if (!was || was.what !== what || was.node !== node || was.print !== print) return { ok: false, code: "changed" };

  const click = (): StepResult => {
    const link = pressed ? null : node.closest("a");
    if (link && link.target && !/^_(self|top|parent)$/.test(link.target) && /^https?:$/.test(link.protocol)) return { ok: true, openUrl: link.href };
    node.click();
    return { ok: true };
  };
  if (req.op === "click") {
    node.scrollIntoView({ block: "center" });
    node.focus?.();
    return click();
  }
  if (req.op === "fill") {
    const text = req.text ?? "";
    node.focus();
    const changed = () => { node.dispatchEvent(new Event("input", { bubbles: true })); node.dispatchEvent(new Event("change", { bubbles: true })); };
    if (node instanceof HTMLSelectElement) {
      const option = Array.from(node.options).find((o) => clean(o.text).toLowerCase() === clean(text).toLowerCase() || o.value === text);
      if (!option) return { ok: false, code: "no_option" };
      node.value = option.value;
      changed();
    } else if (input.type === "checkbox" || input.type === "radio") {
      if (input.checked !== (text !== "false")) node.click();
    } else if (/^(submit|button|reset|image|file|hidden)$/.test(input.type ?? "") && node instanceof HTMLInputElement) {
      return { ok: false, code: "unsupported" }; // its value is the label the user is asked about
    } else if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) {
      // The prototype's setter, so frameworks that wrap the element's own setter still notice the change.
      const proto = node instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(node, text);
      changed();
    } else if (node.isContentEditable) {
      getSelection()?.selectAllChildren(node);
      document.execCommand("insertText", false, text);
    } else return { ok: false, code: "unsupported" };
    return { ok: true };
  }
  // press
  const key = req.key ?? "";
  const pageMove: Record<string, number> = { PageDown: 0.8, PageUp: -0.8, Space: 0.8 };
  const event = { key: key === "Space" ? " " : key, code: key, bubbles: true, cancelable: true };
  const go = node.dispatchEvent(new KeyboardEvent("keydown", event));
  if (go) {
    const button = node.tagName === "BUTTON" || node.tagName === "SUMMARY" || /^(submit|button|image|reset|checkbox|radio)$/.test(input.type ?? "") || node.getAttribute("role") === "button";
    if (key === "Enter") {
      if (button || node.tagName === "A") return click();
      if (entry) entry.requestSubmit(by);
    } else if (key === "Space" && button) node.click();
    else if (whole && pageMove[key]) window.scrollBy(0, pageMove[key] * window.innerHeight);
    else if (whole && (key === "Home" || key === "End")) window.scrollTo(0, key === "Home" ? 0 : document.body.scrollHeight);
  }
  if (node.isConnected) node.dispatchEvent(new KeyboardEvent("keyup", event));
  return { ok: true };
}
