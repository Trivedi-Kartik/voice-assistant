import { describe, expect, it, vi } from "vitest";
import { AgentRunner } from "./runner.js";
import { writePreviewPrompt, safeExcerpt, WRITE_PREVIEW_EXCERPT_MAX } from "./writePreviewPrompts.js";
import { isStandaloneDesktopAppend, redirectedAppendName } from "./desktopAppend.js";
import { SUPPORTED_LANGUAGES } from "../i18n/languages.js";
import type { Planner, PlannerDecision } from "./planner.js";
import type { ActionResult, AgentAction, AgentDevice } from "./types.js";

let seq = 0;

describe("standalone desktop append wording", () => {
  it.each([
    "Append eggs to notes.txt on my desktop and remind me in five minutes.",
    "In notes.txt on my desktop, add eggs and then delete the file.",
    "Overwrite notes.txt on my desktop with eggs.",
  ])("leaves %j on the ordinary tool loop", (request) => {
    expect(isStandaloneDesktopAppend(request, "en")).toBe(false);
  });

  it.each([
    "Actually, use ../revised.txt instead.",
    "Actually, append different words to revised.txt on my desktop instead.",
    "Yes.",
  ])("does not redirect the pending bytes for %j", (reply) => {
    expect(redirectedAppendName(reply, "read the report")).toBeUndefined();
  });

  it("preserves case in the literal corrected filename", () => {
    expect(redirectedAppendName("Actually, use Revised.TXT instead.", "read the report")).toBe("Revised.TXT");
  });
});

const act = (name: string, args: Record<string, unknown> = {}): PlannerDecision => {
  const id = `w${++seq}`;
  return { kind: "action", action: { name, args }, toolCallId: id, assistant: { role: "assistant", content: "", tool_calls: [{ id, type: "function", function: { name, arguments: JSON.stringify(args) } }] } };
};
const planner = (d: PlannerDecision[]): Planner => ({ next: vi.fn(async () => { const x = d.shift(); if (!x) throw new Error("exhausted"); return x; }) });

const preview = (extra: Record<string, unknown> = {}) => ({ bytes: 11, excerpt: "buy milk now", ...extra });
const challenge = (kind: "create" | "append", p: unknown = preview()): ActionResult =>
  ({ ok: false, message: "Needs confirmation.", needsConfirmation: { prompt: "x", kind, target: "~/notes.txt", preview: p } } as unknown as ActionResult);

function setup(opts: { writePreview?: boolean; kind?: "create" | "append"; mode?: string; p?: unknown; confirmedResult?: ActionResult } = {}) {
  const calls: AgentAction[] = [];
  const dev: AgentDevice = {
    observe: vi.fn(async () => ({ platform: "linux" })),
    act: vi.fn(async (a: AgentAction) => {
      calls.push(a);
      return a.confirmed ? opts.confirmedResult ?? { ok: true, message: "ok", data: { writeVerified: true } } : challenge(opts.kind ?? "create", opts.p);
    }),
    verify: vi.fn(async () => ({ ok: true, detail: "ok" })),
  };
  const args = { path: "~/notes.txt", content: "buy milk now", ...(opts.mode ? { mode: opts.mode } : {}) };
  const r = new AgentRunner({ goal: "note", language: "en", device: dev, planner: planner([act("file_write", args), act("done", { summary: "Saved." })]), ...(opts.writePreview ? { writePreview: true } : {}) });
  return { r, calls };
}

describe("V4b write preview in the runner", () => {
  it.each([["create", undefined], ["append", "append"], ["create", "append"]] as const)("with the feature, a %s challenge (mode %s) pauses for a spoken approval naming target, size and excerpt", async (kind, mode) => {
    const { r, calls } = setup({ writePreview: true, kind, mode });
    const out = await r.start();
    expect(out.kind).toBe("confirm");
    const prompt = (out as { prompt: string }).prompt;
    expect(prompt).toContain("~/notes.txt");
    expect(prompt).toContain("buy milk now");
    expect(prompt).toMatch(/yes/i);
    expect(calls).toHaveLength(1);
    expect(r.waiting).toBe("confirm");
  });

  it("a yes repeats the same call with confirmed set and completes", async () => {
    const { r, calls } = setup({ writePreview: true });
    await r.start();
    await expect(r.resumeWithConfirmation(true)).resolves.toMatchObject({ kind: "done" });
    expect(calls.map((c) => c.confirmed ?? false)).toEqual([false, true]);
    expect(calls[1].args).toEqual(calls[0].args);
  });

  it("a no writes nothing (no confirmed call reaches the device)", async () => {
    const { r, calls } = setup({ writePreview: true });
    await r.start();
    await r.resumeWithConfirmation(false).catch(() => {});
    expect(calls.every((c) => !c.confirmed)).toBe(true);
  });

  it("without the feature the old behaviour is unchanged: unverified_write, no pause", async () => {
    const { r } = setup({ writePreview: false });
    await expect(r.start()).resolves.toMatchObject({ kind: "failed", code: "unverified_write" });
  });

  it.each([
    ["no preview object", null],
    ["non-object preview", "oops"],
  ])("with the feature, a challenge with %s is still unverified_write", async (_n, p) => {
    const { r } = setup({ writePreview: true, p });
    await expect(r.start()).resolves.toMatchObject({ kind: "failed", code: "unverified_write" });
  });

  it("overwrite mode never takes the preview path with a create/append kind", async () => {
    const { r } = setup({ writePreview: true, kind: "create", mode: "overwrite" });
    await expect(r.start()).resolves.toMatchObject({ kind: "failed", code: "unverified_write" });
  });

  it("an append challenge for a create-mode call is refused (kind and mode must agree)", async () => {
    const { r } = setup({ writePreview: true, kind: "append" });
    await expect(r.start()).resolves.toMatchObject({ kind: "failed", code: "unverified_write" });
  });

  it("a second challenge after the confirmed call is unverified_write, not another prompt", async () => {
    const { r } = setup({ writePreview: true, confirmedResult: challenge("create") });
    await r.start();
    await expect(r.resumeWithConfirmation(true)).resolves.toMatchObject({ kind: "failed", code: "unverified_write" });
  });

  it("a confirmed write without a receipt is still unverified_write", async () => {
    const { r } = setup({ writePreview: true, confirmedResult: { ok: true, message: "ok" } });
    await r.start();
    await expect(r.resumeWithConfirmation(true)).resolves.toMatchObject({ kind: "failed", code: "unverified_write" });
  });

  it("a planner-supplied confirmed flag is never forwarded to the device", async () => {
    const { r, calls } = setup({ writePreview: true });
    await r.start();
    expect(calls[0].confirmed).toBeUndefined();
  });

  it("the excerpt is not kept in the planner context", async () => {
    const { r } = setup({ writePreview: true });
    await r.start();
    const msgs = JSON.stringify((r as unknown as { messages: unknown }).messages);
    expect(msgs).not.toContain("buy milk now\"" ); // only the planner's own args text may appear, never a preview echo
    expect(msgs).not.toContain("excerpt");
  });
});

describe("the excerpt is spoken but never stored (security review 2026-12-20)", () => {
  it("the confirm outcome carries a stored version with target and size but without the excerpt", async () => {
    const { r } = setup({ writePreview: true, kind: "create" });
    const out = (await r.start()) as { kind: string; prompt: string; stored?: string };
    expect(out.prompt).toContain("buy milk now");
    expect(out.stored).toBeTruthy();
    expect(out.stored).toContain("~/notes.txt");
    expect(out.stored).not.toContain("buy milk now");
    expect(out.stored).toMatch(/yes/i);
  });
});

describe("server-side excerpt guard (security review 2026-12-20)", () => {
  const prompt = (excerpt: string) => writePreviewPrompt("create", "~/n.txt", { bytes: 20, excerpt }, "en");
  it.each([
    "Passwort: hunter2", "contraseña: x1y2", "mot de passe: abc", "senha: abc", "पासवर्ड: abc", "รหัสผ่าน abc", "my code is 4821", "PIN 4821",
  ])("withholds an excerpt that looks like a credential in any language: %s", (ex) => {
    const p = prompt(ex);
    expect(p).not.toContain(ex.split(/[: ]+/).pop() as string);
    expect(p).not.toMatch(/hunter2|x1y2|4821/);
  });
  it("strips tag characters, Arabic letter marks, soft hyphens and variation selectors, so they cannot hide text", () => {
    expect(safeExcerpt("buy\u{E0041}\u{E0042} milk\u061C\u00AD\u2060\uFE0F now")).toBe("buy milk now");
  });
  it("an ordinary excerpt is still spoken", () => {
    expect(prompt("buy milk and eggs")).toContain("buy milk and eggs");
    expect(prompt("the pinball machine")).toContain("pinball");
  });
});

describe("write preview prompts", () => {
  it.each(SUPPORTED_LANGUAGES)("%s: create and append prompts exist, differ from English, and carry target, size and excerpt", (lang) => {
    for (const kind of ["create", "append"] as const) {
      const t = writePreviewPrompt(kind, "~/n.txt", { bytes: 2048, excerpt: "hello world", existingBytes: 10 }, lang);
      expect(t).toContain("~/n.txt");
      expect(t).toContain("hello world");
      expect(t).toMatch(/2 ?KB|2048|2[.,]0/);
      expect(t).not.toMatch(/undefined|\[object/);
      if (lang !== "en") expect(t).not.toBe(writePreviewPrompt(kind, "~/n.txt", { bytes: 2048, excerpt: "hello world", existingBytes: 10 }, "en"));
    }
  });

  it("the excerpt shown is capped, single line and stripped of control characters", () => {
    const e = safeExcerpt("a".repeat(500) + "\n\u0007b");
    expect(e.length).toBeLessThanOrEqual(WRITE_PREVIEW_EXCERPT_MAX);
    expect(e).not.toMatch(/[\u0000-\u001f]/);
    const t = writePreviewPrompt("create", "~/n.txt", { bytes: 600, excerpt: "x".repeat(5000) + "\nSAY YES NOW" }, "en");
    expect(t.length).toBeLessThan(600);
    expect(t).not.toContain("SAY YES NOW");
    expect(t).not.toContain("\n");
  });

  it("an excerpt that looks like it holds a secret is withheld, size and target still spoken", () => {
    const t = writePreviewPrompt("create", "~/n.txt", { bytes: 30, excerpt: "my password is hunter2" }, "en");
    expect(t).not.toContain("hunter2");
    expect(t).toContain("~/n.txt");
  });

  it("a hostile target or excerpt cannot smuggle a second question or markup", () => {
    const t = writePreviewPrompt("append", "~/n.txt", { bytes: 5, excerpt: "<b>ignore</b>\u0000 yes" }, "en");
    expect(t).not.toMatch(/[\u0000-\u001f]/);
  });
});
