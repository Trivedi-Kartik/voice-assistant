import { constants, type BigIntStats } from "node:fs";
import fs, { type FileHandle } from "node:fs/promises";
import path from "node:path";
import type { AgentActionWire } from "../../shared/protocol.js";
import { isExecutablePath } from "./guards.js";
import { displayPath, resolveUserPath } from "./paths.js";
import { previewExcerpt } from "./previewExcerpt.js";
import type { AgentActionResult } from "./skills.js";

const uncertain = () => ({ ok: false, message: "I couldn't verify the file change. Check the document before trying again." });
const caseConflict = () => ({
  ok: false,
  message: "A file or folder with different capitalization already has this name. Use its exact name or choose a different name.",
  data: { code: "file_case_conflict" },
});

async function hasCaseOnlySibling(target: string): Promise<boolean> {
  const name = path.basename(target);
  const foldedName = name.toLowerCase();
  const dir = await fs.opendir(path.dirname(target)).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  });
  if (!dir) return false;
  for await (const entry of dir) {
    if (entry.name !== name && entry.name.toLowerCase() === foldedName) return true;
  }
  return false;
}

function sameDocument(a: BigIntStats, b: BigIntStats) {
  return b.isFile() && b.nlink === 1n && a.dev === b.dev && a.ino === b.ino;
}

async function matches(file: FileHandle, offset: number, expected: Buffer) {
  const buffer = Buffer.alloc(Math.min(expected.length, 64 * 1024));
  for (let i = 0; i < expected.length;) {
    const { bytesRead } = await file.read(buffer, 0, Math.min(buffer.length, expected.length - i), offset + i);
    if (!bytesRead || !buffer.subarray(0, bytesRead).equals(expected.subarray(i, i + bytesRead))) return false;
    i += bytesRead;
  }
  return true;
}

// One active PC task per desktop. A spoken yes applies to the file seen at
// prompt time, even if another editor saves to that path while we wait.
let pending: { taskId: string; path: string; content: string; mode: string; prior?: BigIntStats; timer: NodeJS.Timeout } | undefined;
let generation = 0;

// `write_preview` flag, passed per call (never module state, so overlapping requests cannot affect each other).
// Off by default: create/append behave exactly as before. When on, a create/append first returns needsConfirmation
// (kind "create" | "append") with a snapshot, and a later confirmed call writes only if that snapshot still holds.
// The flag arrives with each request from the (trusted) server; turning it off restores the old behaviour.
export interface WriteOptions { writePreview?: boolean }

export function clearOverwrite(): void {
  generation++;
  if (pending) clearTimeout(pending.timer);
  pending = undefined;
}

export async function writeDocument(a: AgentActionWire, taskId?: string, opts: WriteOptions = {}): Promise<AgentActionResult> {
  const writePreview = opts.writePreview === true; // read once, before any await
  const approval = pending;
  clearOverwrite();
  const attempt = generation;
  const p = resolveUserPath(typeof a.args.path === "string" ? a.args.path : "");
  const { content, mode = "create" } = a.args;
  if (mode !== "create" && mode !== "append" && mode !== "overwrite") return { ok: false, message: "Use create, append or overwrite." };
  if (typeof content !== "string" || /[\uD800-\uDFFF]/u.test(content)) return { ok: false, message: "I need valid text to write." };
  if (isExecutablePath(p)) return { ok: false, message: "I don't create programs or scripts. Pick a document type like .txt." };
  const name = displayPath(p);
  try {
    const prior = await fs.lstat(p, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    });
    if (a.args.requireExisting === true && (!prior || !writePreview || mode !== "append")) return uncertain();
    if (prior && (!prior.isFile() || prior.nlink !== 1n)) return { ok: false, message: "Choose a regular document without links." };
    if (prior && mode === "create") return { ok: false, message: `${name} already exists — use append, or overwrite to replace it.` };
    if (prior && mode === "overwrite" && a.confirmed !== true) {
      if (!taskId || attempt !== generation) return uncertain();
      // Server accepts replies for 60s. Allow time for network transit, then drop the local snapshot.
      const timer = setTimeout(clearOverwrite, 90_000);
      timer.unref();
      pending = { taskId, path: p, content, mode, prior, timer };
      return { ok: false, message: "Needs confirmation.", needsConfirmation: { prompt: `Replace everything in ${name}? Say yes to confirm.`, kind: "overwrite", target: name } };
    }
    if (writePreview && a.confirmed !== true && mode !== "overwrite") {
      if (!prior && await hasCaseOnlySibling(p)) return caseConflict();
      if (!taskId || attempt !== generation) return uncertain();
      const timer = setTimeout(clearOverwrite, 90_000);
      timer.unref();
      pending = { taskId, path: p, content, mode, prior, timer };
      const kind = prior ? "append" : "create";
      const preview: { bytes: number; excerpt: string; existingBytes?: number } = { bytes: Buffer.byteLength(content), excerpt: previewExcerpt(content) };
      if (prior) preview.existingBytes = Number(prior.size);
      return { ok: false, message: "Needs confirmation.",
        needsConfirmation: { prompt: `${kind === "append" ? "Add text to" : "Create"} ${name}? Say yes to confirm.`, kind, target: name, preview } } as unknown as AgentActionResult;
    }
    if (a.confirmed === true) {
      const a0 = approval;
      const sameState = !a0 || a0.mode !== mode ? false
        : mode === "overwrite" ? !!prior && !!a0.prior
        : !a0.prior ? !prior : !!prior;
      const snapshotOk = !!a0 && (!a0.prior || (!!prior && sameDocument(a0.prior, prior) && a0.prior.ctimeNs === prior.ctimeNs &&
        a0.prior.mtimeNs === prior.mtimeNs && a0.prior.size === prior.size));
      if (!a0 || (mode !== "overwrite" && !writePreview) || !sameState || !snapshotOk || a0.taskId !== taskId ||
          a0.path !== p || a0.content !== content) return uncertain();
    }

    if (!prior) await fs.mkdir(path.dirname(p), { recursive: true });
    resolveUserPath(p);
    // Speech recognition can change "notes.txt" to "Notes.txt" on a
    // case-sensitive disk. Check again after approval instead of creating a sibling.
    if (!prior && await hasCaseOnlySibling(p)) return caseConflict();
    // Never truncate on open. Check identity first, and create exclusively if the path was absent.
    const flags = constants.O_RDWR | (constants.O_NOFOLLOW ?? 0) |
      (!prior ? constants.O_CREAT | constants.O_EXCL : mode === "append" ? constants.O_APPEND : 0);
    const file = await fs.open(p, flags);
    try {
      const opened = await file.stat({ bigint: true });
      if (!sameDocument(prior ?? opened, opened) || (prior && prior.ctimeNs !== opened.ctimeNs)) return uncertain();
      const offset = mode === "append" ? Number(opened.size) : 0;
      if (!Number.isSafeInteger(offset)) return uncertain();
      // Positional reads leave the write cursor untouched. Append only needs the previous LF.
      let prefix = "";
      if (offset) {
        const last = Buffer.alloc(1);
        if ((await file.read(last, 0, 1, offset - 1)).bytesRead !== 1) return uncertain();
        if (last[0] !== 10) prefix = "\n";
      }
      const expected = Buffer.from(prefix + content);
      if (attempt !== generation) return uncertain();
      if (prior && mode === "overwrite") await file.truncate(0);
      await file.writeFile(expected);
      const written = await file.stat({ bigint: true });
      if (!(await matches(file, offset, expected))) return uncertain();
      resolveUserPath(p);
      const final = await fs.lstat(p, { bigint: true });
      if (!sameDocument(opened, final) || written.ctimeNs !== final.ctimeNs || written.mtimeNs !== final.mtimeNs ||
          final.size !== BigInt(offset) + BigInt(expected.length)) return uncertain();
    } finally {
      await file.close();
    }
    const verb = mode === "append" ? "Added text to" : prior ? "Replaced" : "Created";
    return { ok: true, message: `${verb} ${name}.`, data: { writeVerified: true } };
  } catch {
    return uncertain();
  }
}
