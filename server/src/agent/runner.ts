import { getRetryAfterSeconds, isGroqRateLimit, sleep } from "../groqErrors.js";
import { v4 as uuid } from "uuid";
import type { ChatMessage } from "../llm.js";
import { AGENT_ACTION_NAMES, VISION_CLICK_ENABLED } from "./actions.js";
import { classifyAction } from "./safety.js";
import { keepCurrency } from "./currency.js";
import { confirmPrompt } from "./confirmPrompts.js";
import { madeUpPath, withTabWords } from "./tabWords.js";
import { writePreviewPrompt } from "./writePreviewPrompts.js";
import { redirectedAppendName } from "./desktopAppend.js";
import { getMessages } from "../i18n/messages.js";
import { buildAgentSystemPrompt, type Planner } from "./planner.js";
import type { ActionResult, AgentAction, AgentDevice, AgentOutcome, AgentStatus, Observation } from "./types.js";

// Actions that send something to (or navigate toward) the outside world.
// A yes to one of these only lets Karvix look at something.
const ONLY_LOOKS = new Set(["web_open", "web_read", "web_observe", "web_scroll", "open_url", "observe", "screen_look", "clipboard_read"]);
const FIRST_QUESTIONS = new Set(["site", "front_tab", "own_window"]);
const OUTBOUND_ACTIONS = new Set(["web_open", "open_url", "web_fill", "web_press", "web_click"]);

const MAX_BUSY_WAIT_S = 30;
const MAX_BUSY_TOTAL_S = 45;

export const AGENT_LIMITS = {
  maxSteps: 40,
  timeoutMs: 10 * 60_000,
  maxConsecutiveFailures: 4,
  keepRecentSteps: 14, // older step messages are dropped from the planner context (pairs kept intact)
  maxObservationChars: 6000,
  maxDataChars: 4000,
};

export function formatObservation(o: Observation | undefined, max = AGENT_LIMITS.maxObservationChars): string {
  if (!o) return "(no observation available)";
  const lines: string[] = [];
  if (o.activeWindow) lines.push(`Active window: ${o.activeWindow.title}${o.activeWindow.app ? ` (${o.activeWindow.app})` : ""}`);
  if (o.windows?.length) lines.push(`Open windows: ${o.windows.map((w) => w.title).filter(Boolean).slice(0, 25).join(" | ")}`);
  if (o.notes?.length) lines.push(...o.notes);
  if (o.elements) lines.push("UI elements:", o.elements);
  const text = lines.join("\n") || "(nothing observed)";
  return text.length > max ? `${text.slice(0, max)}\n…(truncated)` : text;
}

function describe(action: AgentAction): string {
  const a = action.args;
  const v = (k: string) => (typeof a[k] === "string" ? (a[k] as string) : "");
  switch (action.name) {
    case "file_write": return `Writing ${v("path")}`;
    case "file_read": return `Reading ${v("path")}`;
    case "file_list": return `Looking in ${v("path")}`;
    case "file_mkdir": return `Creating folder ${v("path")}`;
    case "file_open": return `Opening ${v("path")}`;
    case "file_move": return `Moving ${v("from")}`;
    case "file_copy": return `Copying ${v("from")}`;
    case "file_delete": return `Deleting ${v("path")}`;
    case "open_app": return `Opening ${v("app")}`;
    case "open_url": return `Opening ${v("url")}`;
    case "click": return `Clicking ${v("element")}`;
    case "set_text":
    case "type_text": return "Typing";
    case "hotkey": return `Pressing ${Array.isArray(a.keys) ? a.keys.join("+") : ""}`;
    case "focus_window": return `Switching to ${v("title")}`;
    case "close_window": return `Closing ${v("title")}`;
    case "wait": return "Waiting";
    case "screen_look": return "Looking at the screen";
    case "screen_click": return `Clicking ${v("target")}`;
    case "web_open": return `Opening ${v("url")}`;
    case "web_click": return `Clicking ${v("element")} on the page`;
    case "web_fill": return `Filling in ${v("element")}`;
    case "web_observe":
    case "web_read": return "Reading the page";
    case "system_setting": return `Setting ${v("setting").replace(/_/g, " ")}`;
    default: return action.name.replace(/_/g, " ");
  }
}

type Pending =
  | { type: "ask"; toolCallId: string }
  // consentOnly: the user's yes grants *screen use for this task* — it must NOT double as agreement to a risky click.
  | { type: "confirm"; toolCallId: string; action: AgentAction; consentOnly?: boolean; grants?: "screen" | "outbound"; writePreview?: true };

export interface AgentRunnerOptions {
  id?: string;
  goal: string;
  language: string;
  device: AgentDevice;
  // The user switched the screen permission OFF (a current client that does not announce screen_ok). Screen actions are
  // refused: no consent question is asked, so a stray "yes" can never turn screenshots on for the task.
  screenForbidden?: boolean;
  planner: Planner;
  // The client announced `write_preview`: a device create/append challenge (kind create/append + preview) pauses for a spoken
  // yes. Without it those challenges stay `unverified_write`, exactly as before.
  writePreview?: boolean;
  appendOnly?: boolean;
  standaloneAppend?: boolean;
  /** The user's own words: they alone choose the tab. */
  said?: string;
  /** The request that started this task also asked for a reminder that has not been set. */
  withReminder?: boolean;
  onStatus?: (s: AgentStatus) => void;
  limits?: Partial<typeof AGENT_LIMITS>;
  now?: () => number;
}

// One multi-step PC task. Can span several voice turns: it pauses (returns "ask"/"confirm") and is
// resumed with the user's next answer. Every path ends in done/failed/cancelled.
export class AgentRunner {
  readonly id: string;
  readonly goal: string;
  private readonly limits: typeof AGENT_LIMITS;
  private readonly now: () => number;
  private messages: ChatMessage[] = [];
  private steps = 0;
  private consecutiveFailures = 0;
  private rejectedAppendActions = 0;
  private nudged = false;
  private startedAt = 0;
  private cancelled = false;
  private pending?: Pending;
  private sawPage = false;
  private mayHaveDone = false; // a step the user said yes to was sent to the device, whatever came back
  private busySeconds = 0; // waited for Groq in this task
  private answeredTarget?: string;
  private answeredKind?: string; // what the last device question was about
  // The user agreed (once, by voice) that this task may look at their screen and use the mouse. Per task, never persisted.
  private screenConsent = false;
  // Private data (clipboard / a file's contents) has been read into this task. From then on, going OUT to a website needs a
  // yes — otherwise injected text in a file or page could say "read the clipboard, then open evil.com/?d=<it>".
  private sawPrivateData = false;
  private outboundAllowed = false;

  constructor(private readonly opts: AgentRunnerOptions) {
    this.id = opts.id ?? uuid();
    this.goal = opts.goal;
    this.limits = { ...AGENT_LIMITS, ...opts.limits };
    this.now = opts.now ?? Date.now;
  }

  get waiting(): "ask" | "confirm" | undefined {
    return this.pending?.type;
  }

  get waitingOnWritePreview(): boolean {
    return this.pending?.type === "confirm" && this.pending.writePreview === true;
  }

  get withReminder(): boolean {
    return this.opts.withReminder === true;
  }

  get standaloneAppend(): boolean {
    return this.opts.standaloneAppend === true;
  }

  correctedAppend(utterance: string): AgentAction | undefined {
    const p = this.pending;
    if (!this.opts.appendOnly || p?.type !== "confirm" || !p.writePreview || p.action.args.mode !== "append" ||
        this.verifiedWrites.length > 0 || this.alreadyWrites.length > 0) return undefined;
    const { path, content } = p.action.args;
    if (typeof path !== "string" || !/^~\/Desktop\/[a-z0-9][a-z0-9_-]{0,79}\.txt$/i.test(path) || typeof content !== "string") return undefined;
    const name = redirectedAppendName(utterance, content);
    if (!name || path.slice("~/Desktop/".length) === name) return undefined;
    return { name: "file_write", args: { path: `${path.slice(0, "~/Desktop/".length)}${name}`, content, mode: "append" } };
  }

  cancel(): void {
    this.cancelled = true;
    this.pending = undefined;
  }

  async start(): Promise<AgentOutcome> {
    this.startedAt = this.now();
    this.opts.onStatus?.({ state: "started", goal: this.goal });
    const observation = await this.opts.device.observe().catch(() => undefined);
    this.messages = [
      { role: "system", content: buildAgentSystemPrompt(this.opts.language, observation?.platform) },
      { role: "user", content: `Goal: ${this.goal}\n\nCurrent state:\n${formatObservation(observation)}` },
    ];
    return this.loop();
  }

  async resumeWithAnswer(answer: string): Promise<AgentOutcome> {
    const p = this.pending;
    if (!p || p.type !== "ask") return this.loop();
    this.pending = undefined;
    this.push({ role: "tool", tool_call_id: p.toolCallId, content: JSON.stringify({ ok: true, userAnswer: answer }) });
    return this.loop();
  }

  async resumeWithConfirmation(yes: boolean): Promise<AgentOutcome> {
    const p = this.pending;
    if (!p || p.type !== "confirm") return this.loop();
    this.pending = undefined;
    if (p.consentOnly && yes) {
      if (p.grants === "outbound") this.outboundAllowed = true;
      else this.screenConsent = true;
      const outcome = await this.execute(this.withConsent(p.action), p.toolCallId); // runs; a risky click still asks separately
      return outcome ?? this.loop();
    }
    if (!yes) {
      this.push({ role: "tool", tool_call_id: p.toolCallId, content: JSON.stringify({ ok: false, message: "The user said NO. Do not do this, and do not ask them to confirm it again. Unless the rest of the goal can still be done without it, call done now and tell them it was not done." }) });
      return this.loop();
    }
    const outcome = await this.execute(this.withConsent({ ...p.action, confirmed: true }), p.toolCallId);
    return outcome ?? this.loop();
  }

  // Screen actions carry the consent to the device (which refuses without it).
  private withConsent(action: AgentAction): AgentAction {
    return action.name.startsWith("screen_") && this.screenConsent ? { ...action, args: { ...action.args, consented: true } } : action;
  }

  private alreadyWrites: string[] = []; // V4c-2: writes the step ledger skipped because the identical change was already verified
  private verifiedWrites: string[] = []; // V4c-1: paths whose write the device verified byte for byte

  private end(outcome: AgentOutcome): AgentOutcome {
    if (outcome.kind === "done") {
      const seen = this.messages.flatMap((m) => (m.role === "tool" ? [m.content ?? ""] : []));
      const answers = seen.filter((m) => m.includes('"userAnswer"'));
      outcome = { ...outcome, summary: keepCurrency(outcome.summary, seen, [this.goal, ...answers].join(" ")) };
    }
    // Real bug: after an approved order, a failure sounded like nothing had happened. With a code, the session speaks this
    // itself, so it does not depend on the model being available.
    if (outcome.kind === "failed" && this.mayHaveDone && (!outcome.code || outcome.code === "browser_closed")) {
      outcome = { ...outcome, code: outcome.code ?? "approved_then_lost", reason: `${getMessages(this.opts.language).approvedThenLost} ${outcome.reason}`.trim() };
    }
    if (outcome.kind === "done" && (this.verifiedWrites.length > 0 || this.alreadyWrites.length > 0)) {
      outcome = { ...outcome, ...(this.verifiedWrites.length > 0 && { verifiedWrites: [...this.verifiedWrites] }), ...(this.alreadyWrites.length > 0 && { alreadyWrites: [...this.alreadyWrites] }) };
    }
    this.opts.onStatus?.({ state: "ended", ok: outcome.kind === "done", text: outcome.kind === "done" ? outcome.summary : outcome.kind === "failed" ? outcome.reason : undefined });
    return outcome;
  }

  private push(m: ChatMessage): void {
    this.messages.push(m);
    // Bound the context: keep system + goal, drop the oldest assistant/tool pairs beyond the window.
    const head = 2;
    const maxBody = this.limits.keepRecentSteps * 2;
    while (this.messages.length - head > maxBody && this.messages[head]?.role === "assistant") {
      const drop = this.messages[head + 1]?.role === "tool" ? 2 : 1;
      this.messages.splice(head, drop);
    }
  }

  private dropOldObservations(): void {
    for (const m of this.messages) {
      if (m.role !== "tool" || !m.content.includes('"state"')) continue;
      try {
        const parsed = JSON.parse(m.content) as Record<string, unknown>;
        if (typeof parsed.state === "string") {
          parsed.state = "(older view of the screen omitted — use the latest one)";
          m.content = JSON.stringify(parsed);
        }
      } catch {
        /* not JSON we wrote — leave it */
      }
    }
  }

  private async loop(): Promise<AgentOutcome> {
    for (;;) {
      if (this.cancelled) return this.end({ kind: "cancelled" });
      if (this.steps >= this.limits.maxSteps) return this.end({ kind: "failed", reason: "That took more steps than I'm allowed, so I stopped. Try breaking it into smaller requests." });
      if (this.now() - this.startedAt > this.limits.timeoutMs) return this.end({ kind: "failed", reason: "That was taking too long, so I stopped." });

      let decision;
      try {
        decision = await this.opts.planner.next(this.messages);
      } catch (err) {
        // Real bug: a task was dropped after 11 s of work because every key was busy for another 10 s.
        const busy = isGroqRateLimit(err) ? getRetryAfterSeconds(err) : null;
        if (busy !== null && busy <= MAX_BUSY_WAIT_S && this.busySeconds + busy <= MAX_BUSY_TOTAL_S) {
          this.busySeconds += busy;
          this.opts.onStatus?.({ state: "step", text: `Groq is busy, going on in ${Math.ceil(busy)} seconds` });
          for (let left = busy * 1000 + 250; left > 0 && !this.cancelled; left -= 500) await sleep(Math.min(left, 500));
          continue;
        }
        console.error("[agent] planner failed", err instanceof Error ? err.message : err);
        // A provider problem the user can act on (bad key, unknown model, no credit…) is spoken as such.
        if (this.mayHaveDone) return this.end({ kind: "failed", reason: "" }); // end() says what matters: check first
        const friendly = (err as { userMessage?: unknown })?.userMessage;
        return this.end({ kind: "failed", reason: typeof friendly === "string" ? friendly : "I couldn't work out the next step right now. Please try again." });
      }
      if (this.cancelled) return this.end({ kind: "cancelled" });

      if (decision.kind === "text") {
        // The model answered in prose instead of calling a function: nudge once, then accept non-empty prose
        // as the summary. An EMPTY reply is never treated as success — that produced a false "Done." in the
        // eval for a task that hadn't been done.
        const content = decision.assistant.content.trim();
        if (!this.nudged) {
          this.nudged = true;
          if (content) this.push(decision.assistant);
          this.push({ role: "user", content: "Reply by calling exactly one function (use done if the goal is complete)." });
          continue;
        }
        if (!content) return this.end({ kind: "failed", reason: "I couldn't finish that. Please try again." });
        return this.end({ kind: "done", summary: content });
      }

      this.steps++;
      const { action, toolCallId } = decision;
      this.push(decision.assistant);

      if (!AGENT_ACTION_NAMES.has(action.name)) {
        this.push({ role: "tool", tool_call_id: toolCallId, content: JSON.stringify({ ok: false, message: `Unknown action "${action.name}".` }) });
        continue;
      }
      const text = (k: string) => (typeof action.args[k] === "string" ? (action.args[k] as string) : "");
      if (action.name === "done") return this.end({ kind: "done", summary: text("summary") || "Done." });
      if (action.name === "fail") return this.end({ kind: "failed", reason: text("reason") || "I couldn't do that." });
      if (action.name === "ask_user") {
        this.pending = { type: "ask", toolCallId };
        this.opts.onStatus?.({ state: "waiting", text: text("question") });
        return { kind: "ask", question: text("question") || "Could you tell me a bit more?" };
      }

      if (this.opts.appendOnly && action.name !== "file_list" && action.name !== "file_read" &&
          !(action.name === "file_write" && action.args.mode === "append")) {
        this.push({ role: "tool", tool_call_id: toolCallId, content: JSON.stringify({ ok: false, message: "Use append mode to add the requested text to the note. You may list or read files to resolve the exact name." }) });
        this.rejectedAppendActions++;
        if (this.rejectedAppendActions >= 2) return this.end({ kind: "failed", code: "append_mode_rejected", reason: "I couldn't prepare an append safely. No overwrite was allowed." });
        continue;
      }

      // The planner is only OFFERED screen look while vision clicking is off — but a provider that ignores the schema (or a
      // prompt-injected model) can still emit it, so refuse here, not just in the schema.
      if (action.name === "screen_click" && !VISION_CLICK_ENABLED) {
        this.push({ role: "tool", tool_call_id: toolCallId, content: JSON.stringify({ ok: false, message: "Clicking by sight is switched off. Use observe and the element ids instead." }) });
        continue;
      }
      if (this.sawPrivateData && !this.outboundAllowed && OUTBOUND_ACTIONS.has(action.name)) {
        const prompt = confirmPrompt("outbound", "", this.opts.language);
        this.pending = { type: "confirm", toolCallId, action, consentOnly: true, grants: "outbound" };
        this.opts.onStatus?.({ state: "waiting", text: prompt });
        return { kind: "confirm", prompt };
      }
      if (action.name.startsWith("screen_") && this.opts.screenForbidden) {
        this.push({ role: "tool", tool_call_id: toolCallId, content: JSON.stringify({ ok: false, message: "Screen access is switched off. Use the other actions (observe, the web route, files) instead." }) });
        continue;
      }
      if (action.name.startsWith("screen_") && !this.screenConsent) {
        const prompt = confirmPrompt("screen", "", this.opts.language);
        this.pending = { type: "confirm", toolCallId, action, consentOnly: true, grants: "screen" };
        this.opts.onStatus?.({ state: "waiting", text: prompt });
        return { kind: "confirm", prompt };
      }
      const safety = classifyAction(action, undefined, this.opts.language);
      if (safety.level === "block") {
        this.push({ role: "tool", tool_call_id: toolCallId, content: JSON.stringify({ ok: false, message: safety.reason }) });
        continue;
      }
      if (safety.level === "confirm") {
        this.pending = { type: "confirm", toolCallId, action };
        this.opts.onStatus?.({ state: "waiting", text: safety.prompt });
        return { kind: "confirm", prompt: safety.prompt };
      }

      const outcome = await this.execute(this.withConsent(action), toolCallId);
      if (outcome) return outcome;
    }
  }

  // A device create/append challenge we may turn into a spoken approval: feature announced, first (unconfirmed) call, no receipt,
  // kind and mode agree (append only for mode append; create for create or append-to-a-new-file), never overwrite.
  private isWritePreview(action: AgentAction, result: ActionResult): boolean {
    const nc = result.needsConfirmation;
    const pv = nc?.preview;
    const mode = action.args.mode ?? "create";
    return this.opts.writePreview === true && !action.confirmed && !result.ok && result.data === undefined && !!nc &&
      (nc.kind === "create" ? mode === "create" || mode === "append" : nc.kind === "append" && mode === "append") &&
      typeof nc.target === "string" && nc.target.length > 0 && !!pv && typeof pv.bytes === "number" && typeof pv.excerpt === "string";
  }

  private unverifiedWrite(): AgentOutcome {
    return this.end({ kind: "failed", code: "unverified_write", reason: getMessages(this.opts.language).unverifiedWrite });
  }

  private async resolveAppendCase(action: AgentAction): Promise<AgentAction> {
    if (!this.opts.appendOnly || !this.opts.writePreview || this.opts.standaloneAppend || action.confirmed ||
        action.name !== "file_write" || action.args.mode !== "append" || typeof action.args.path !== "string") return action;
    const original = /^~\/Desktop\/([a-z0-9][a-z0-9_-]{0,79}\.txt)$/i.exec(action.args.path);
    const basename = original?.[1];
    if (!basename || basename === basename.toLowerCase()) return action;
    const folder = action.args.path.slice(0, -(basename.length + 1));
    const lookup = await this.opts.device.act({ name: "file_list", args: { path: folder, caseOf: basename } }).catch(() => undefined);
    const candidate = (lookup?.data as { caseMatch?: unknown } | undefined)?.caseMatch;
    if (!lookup?.ok || typeof candidate !== "string" || !/^[a-z0-9][a-z0-9_-]{0,79}\.txt$/i.test(candidate) ||
        candidate === basename || candidate.toLowerCase() !== basename.toLowerCase()) return action;
    return { ...action, args: { ...action.args, path: `${folder}/${candidate}`, requireExisting: true } };
  }

  // Runs one action on the device, verifies it, records the result for the planner. Returns an
  // outcome only when the task must pause or stop.
  private async execute(action: AgentAction, toolCallId: string): Promise<AgentOutcome | undefined> {
    action = await this.resolveAppendCase(action);
    if (this.cancelled) return this.end({ kind: "cancelled" });
    if ((action.name === "web_open" || action.name === "open_url") && !this.sawPage) {
      // Until a page was seen there are no links to take an address from, so one made of the user's words is a guess.
      const front = madeUpPath(action.args.url, this.opts.said ?? "");
      if (front) action = { ...action, args: { ...action.args, url: front } };
    }
    this.opts.onStatus?.({ state: "step", text: describe(action) });
    const before = this.mayHaveDone;
    if (action.confirmed && !ONLY_LOOKS.has(action.name)) this.mayHaveDone = true;
    let result: ActionResult;
    try {
      result = await this.opts.device.act(action.name === "file_write" && this.opts.writePreview ? { ...action, writePreview: true } : { ...action, args: withTabWords(action.name, action.args, this.opts.said ?? "") });
    } catch {
      // Real bug, caught by a lost-reply test: the planner could repeat a completed append.
      if (this.cancelled) return this.end({ kind: "cancelled" });
      if (action.name === "file_write") return this.unverifiedWrite();
      return this.end({ kind: "failed", reason: "I lost the computer's reply. Check whether the action took effect before trying again." });
    }
    if (this.cancelled) return this.end({ kind: "cancelled" });
    if (result.needsConfirmation) this.mayHaveDone = before; // asked again instead of acting
    if (result.ok && (action.name.startsWith("web_") || action.name === "observe")) this.sawPage = true;

    if (action.name.startsWith("web_") && !result.ok &&
        (result.data as { code?: unknown } | undefined)?.code === "browser_closed") {
      return this.end({ kind: "failed", code: "browser_closed", reason: getMessages(this.opts.language).browserClosed });
    }

    if (action.name === "file_write" && !result.ok &&
        (result.data as { code?: unknown } | undefined)?.code === "file_case_conflict") {
      return this.end({ kind: "failed", code: "file_case_conflict", reason: getMessages(this.opts.language).fileCaseConflict });
    }

    if (action.name === "file_write" && action.args.requireExisting === true && !action.confirmed) {
      const nc = result.needsConfirmation;
      const bytes = nc?.preview?.existingBytes;
      const duplicate = result.ok && (result.data as { alreadyDone?: unknown } | undefined)?.alreadyDone === true;
      if (!duplicate && (nc?.kind !== "append" || nc.target !== action.args.path || typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0)) {
        return this.unverifiedWrite();
      }
    }

    // A window that cannot be brought to the front (Wayland does not let an app raise windows) will not work on a retry either.
    // End the task now and tell the user what to do, instead of looping on focus_window for minutes.
    if (action.name === "focus_window" && !result.ok && !result.needsConfirmation) {
      return this.end({ kind: "failed", reason: `I can't switch windows on this desktop. Click on the window you want (${String(action.args.title ?? "it")}) yourself, then ask me again.` });
    }

    if (action.name === "file_write" && result.needsConfirmation && this.isWritePreview(action, result)) {
      const nc = result.needsConfirmation;
      const prompt = writePreviewPrompt(nc.kind as "create" | "append", nc.target as string, nc.preview!, this.opts.language);
      this.pending = { type: "confirm", toolCallId, action, writePreview: true };
      this.opts.onStatus?.({ state: "waiting", text: prompt });
      // The excerpt is untrusted text: it is spoken, but history and the database keep only target and size.
      const stored = writePreviewPrompt(nc.kind as "create" | "append", nc.target as string, { ...nc.preview!, excerpt: undefined }, this.opts.language);
      return { kind: "confirm", prompt, stored };
    }
    if (action.name === "file_write" && result.needsConfirmation) {
      if (action.confirmed || action.args.mode !== "overwrite" || result.ok || result.data !== undefined ||
          result.needsConfirmation.kind !== "overwrite" || !result.needsConfirmation.target) {
        return this.unverifiedWrite();
      }
    }
    // A yes to "use this site?" or "read this tab?" can uncover the step's own question. That one is asked too, never assumed.
    const next = result.needsConfirmation?.kind;
    if (result.needsConfirmation && (!action.confirmed || (this.answeredKind !== undefined && FIRST_QUESTIONS.has(this.answeredKind) && (next !== this.answeredKind || result.needsConfirmation.target !== this.answeredTarget)))) {
      action = { ...action, confirmed: undefined };
      const nc = result.needsConfirmation;
      // The device reports a key press as kind "click". The key comes from the model, so only known ones are spoken.
      const pressed = typeof action.args.key === "string" ? action.args.key : "";
      const key = ["Space", "Delete", "Backspace"].find((k) => k === (pressed.trim() || (pressed && "Space"))) ?? "Enter";
      const kind = action.name === "web_press" && nc.kind === "click" ? "press" : nc.kind;
      const prompt = kind && kind !== "create" && kind !== "append" && nc.target ? confirmPrompt(kind, nc.target, this.opts.language, key) : nc.prompt;
      this.pending = { type: "confirm", toolCallId, action };
      this.answeredKind = nc.kind;
      this.answeredTarget = nc.target;
      this.opts.onStatus?.({ state: "waiting", text: prompt });
      return { kind: "confirm", prompt };
    }
    this.answeredKind = undefined;

    // The desktop checks the exact changed bytes. A generic success, including from
    // older clients, cannot establish whether an append should be repeated.
    if (action.name === "file_write") {
      if (!result.ok || (result.data as { writeVerified?: unknown } | undefined)?.writeVerified !== true) {
        return this.unverifiedWrite();
      }
      const skipped = (result.data as { alreadyDone?: unknown } | undefined)?.alreadyDone === true;
      // Don't expose arbitrary device text, readback bytes or observations to the planner.
      result = { ok: true, message: "File change verified." };
      (skipped ? this.alreadyWrites : this.verifiedWrites).push(String(action.args.path ?? ""));
    }

    if (result.ok && action.expect && Object.keys(action.expect).length > 0) {
      const v = await this.opts.device.verify(action.expect).catch(() => null);
      if (this.cancelled) return this.end({ kind: "cancelled" });
      if (action.name === "file_write" && !v?.ok) return this.unverifiedWrite();
      if (!v) return this.end({ kind: "failed", reason: "The action ran, but I couldn't verify the result. Please check before trying again." });
      if (!v.ok) result = { ...result, ok: false, message: `The action ran, but the check failed: ${v.detail}` };
    }

    if (result.ok && (action.name === "clipboard_read" || action.name === "file_read")) this.sawPrivateData = true;
    this.consecutiveFailures = result.ok ? 0 : this.consecutiveFailures + 1;
    this.opts.onStatus?.({ state: "step", text: result.message, ok: result.ok });

    // Only the NEWEST window listing stays in the context. Older ones are stale (the screen has moved on, and the
    // model read values from them — it once reported "22" for 7+5), and each costs 1-2K tokens, which on the free
    // Groq key (8K tokens/min) turned a 12-step task into a 5-minute crawl.
    if (result.observation) this.dropOldObservations();
    const dataText = result.data === undefined ? undefined : JSON.stringify(result.data);
    this.push({
      role: "tool",
      tool_call_id: toolCallId,
      content: JSON.stringify({
        ok: result.ok,
        message: result.message,
        ...(dataText ? { data: dataText.length > this.limits.maxDataChars ? `${dataText.slice(0, this.limits.maxDataChars)}…(truncated)` : dataText } : {}),
        ...(result.observation ? { state: formatObservation(result.observation) } : {}),
      }),
    });

    if (this.consecutiveFailures >= this.limits.maxConsecutiveFailures) {
      return this.end({ kind: "failed", reason: "I kept running into problems with that, so I stopped. " + result.message });
    }
    return undefined;
  }
}
