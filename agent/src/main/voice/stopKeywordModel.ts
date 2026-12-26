import { app, utilityProcess, type UtilityProcess } from "electron";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { downloadResumable, sha256File } from "./voiceModel.js";
import { isStopFrame, STOP_MODEL_FILES as files } from "./stopKeyword.js";

const MODEL_ID = "sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01";
const ARCHIVE_SHA256 = "f170013b4716e41b62b9bfd809687c207cef798ef9bc6534d524e17af9b6561a";
let worker: UtilityProcess | undefined;
let ready = false;
let nextId = 0;
let active: number | undefined;
let pending: { timer: NodeJS.Timeout; resolve: (matched: boolean | null) => void } | undefined;

function finish(matched: boolean | null): void {
  if (!pending) return;
  clearTimeout(pending.timer);
  pending.resolve(matched);
  pending = undefined;
}

export const stopKeyword = {
  begin(): number | null {
    if (!ready || !worker) return null;
    finish(null);
    const id = ++nextId;
    active = id;
    worker.postMessage({ type: "begin", id });
    return id;
  },
  accept(id: unknown, samples: unknown, rate: unknown): Promise<boolean | null> | null {
    const proc = worker;
    if (!ready || !proc || active === undefined || id !== active || pending || !isStopFrame(samples, rate)) return null;
    return new Promise<boolean | null>((resolve) => {
      const timer = setTimeout(() => {
        ready = false;
        active = undefined;
        finish(null);
        proc.kill();
      }, 1000);
      pending = { timer, resolve };
      proc.postMessage({ type: "audio", id, samples, rate });
    });
  },
  end(id: unknown): void {
    if (active === undefined || active !== id) return;
    active = undefined;
    finish(null);
    worker?.postMessage({ type: "end", id });
  },
};

async function prepare(): Promise<void> {
  const root = path.join(app.getPath("userData"), "voices");
  const dir = path.join(root, MODEL_ID);
  const marker = path.join(dir, ".complete");
  const present = await Promise.all([marker, ...files.map((file) => path.join(dir, file))].map((file) => fs.access(file)))
    .then(() => true, () => false);
  if (!present) {
    if (process.env.KARVIX_DISABLE_STOP_MODEL_DOWNLOAD === "1") return;
    await fs.mkdir(root, { recursive: true });
    const archive = path.join(root, MODEL_ID + ".tar.bz2.part");
    await downloadResumable(`https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/${MODEL_ID}.tar.bz2`, archive, 3);
    if ((await sha256File(archive)) !== ARCHIVE_SHA256) {
      await fs.rm(archive);
      throw new Error("keyword_model_hash_mismatch");
    }
    await promisify(execFile)("tar", ["-xjf", archive, "-C", root, ...files.map((file) => `${MODEL_ID}/${file}`)], { timeout: 60_000 });
    await fs.writeFile(marker, ARCHIVE_SHA256);
    await fs.rm(archive);
  }
  await fs.writeFile(path.join(dir, "karvix-stop.txt"), "▁ST O P @STOP\n");
  const proc = utilityProcess.fork(path.join(__dirname, "stopKeywordWorker.js"), [], { serviceName: "Karvix spoken Stop" });
  worker = proc;
  const startup = setTimeout(() => proc.kill(), 15_000);
  proc.on("message", (message: { ready?: boolean; id?: number; matched?: boolean }) => {
    if (message.ready) {
      clearTimeout(startup);
      ready = true;
      tries = 0;
    } else if (active !== undefined && message.id === active) {
      finish(message.matched === true);
      if (message.matched) stopKeyword.end(message.id);
    }
  });
  proc.on("exit", () => {
    clearTimeout(startup);
    worker = undefined;
    ready = false;
    active = undefined;
    finish(null);
    again();
  });
  proc.postMessage({ type: "init", dir });
}

// A slow connection at launch must not leave spoken Stop off for the whole day.
const PAUSES_MIN = [1, 5, 15, 30];
let tries = 0;
function again(): void {
  setTimeout(prepareStopKeyword, PAUSES_MIN[Math.min(tries++, PAUSES_MIN.length - 1)] * 60_000).unref();
}

export function prepareStopKeyword(): void {
  void prepare().catch((error: Error) => {
    console.warn("[voice] spoken Stop unavailable, will try again:", error.message);
    again();
  });
}
