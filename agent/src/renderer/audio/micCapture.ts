// Renderer owns mic capture because getUserMedia/MediaRecorder are browser APIs
// that don't exist in the main process. Streams 250ms opus chunks over IPC as
// they're captured (lower tail latency than record-then-send) — see
// docs/ARCHITECTURE.md "Audio pipeline".
export class MicCapture {
  private mediaRecorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  // Invalidate pending permission, recorder events and encoding when a
  // session ends or the next recording starts. Stop must never leave the
  // mic running or send the rest of an utterance after task_cancel.
  private generation = 0;

  // Preferred first — same container/codec the server always expected
  // ("utterance.webm" is hardcoded server-side in stt.ts). The plain
  // "audio/webm" fallback still gets accepted by Whisper (it sniffs actual
  // content, not the filename extension), so a build that can't do
  // opus-in-webm specifically still records something valid rather than
  // silently using a browser-default encoding the server never expects.
  //
  // CONFIRMED via live A/B test on real hardware (2026-09-27): swapping this
  // order to try plain "audio/webm" first made every single recording fail
  // Groq's "could not process file" check, where opus-first had only failed
  // occasionally. Opus is empirically the more reliable path on at least
  // this machine — do not swap this order again without a new, stronger
  // signal. The occasional opus-path failure is a separate, still-open bug
  // (see MicCapture's singleton-reuse-across-turns note below), not fixed by
  // codec choice.
  private static readonly MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/webm"];

  async start(onPermissionDenied: () => void): Promise<void> {
    this.discard();
    const generation = this.generation;

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      if (generation !== this.generation) return;
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        onPermissionDenied();
        return;
      }
      throw err;
    }

    if (generation !== this.generation) {
      stream.getTracks().forEach((track) => track.stop()); // stopped while waiting on the mic — release it
      return;
    }
    this.stream = stream;

    // Real gap this was missing entirely: the old code hardcoded one exact
    // mimeType string with no feature check and no try/catch around
    // `new MediaRecorder(...)` — on a browser build where that string isn't
    // actually supported, this constructor throws, and nothing here caught
    // it, so a "listening" state could be shown with no recorder ever
    // created.
    const releaseStream = () => {
      stream.getTracks().forEach((track) => track.stop());
      if (this.stream === stream) this.stream = null;
    };
    const mimeType = MicCapture.MIME_CANDIDATES.find((t) => MediaRecorder.isTypeSupported(t));
    if (!mimeType) {
      releaseStream(); // the acquired mic was never released on this path
      throw new Error("No supported audio recording format found on this device.");
    }

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType });
    } catch (err) {
      releaseStream();
      throw err;
    }
    this.mediaRecorder = recorder;

    // Real bug: onstop fires without waiting for asynchronous chunk encoding.
    // Keep a queue per recording so audio_end follows every chunk in order,
    // even for short clips, or Whisper can reject the WebM.
    let sendChain = Promise.resolve();
    recorder.ondataavailable = (event) => {
      if (generation !== this.generation || event.data.size === 0) return;
      sendChain = sendChain.then(async () => {
        if (generation !== this.generation) return;
        const base64 = await blobToBase64(event.data);
        if (generation === this.generation) window.jarvis.audio.sendChunk(base64);
      });
    };
    recorder.onstop = () => {
      if (generation !== this.generation) return;
      this.mediaRecorder = null;
      releaseStream();
      void sendChain.then(() => {
        if (generation === this.generation) window.jarvis.audio.sendEnd();
      });
    };

    recorder.start(250);
  }

  // For SilenceDetector (see audio/silenceDetector.ts) to build its own
  // AnalyserNode on the SAME stream — never a second getUserMedia call.
  getStream(): MediaStream | null {
    return this.stream;
  }

  // Normal end of speech: include MediaRecorder's final chunk.
  stop(): void {
    if (this.mediaRecorder && this.mediaRecorder.state !== "inactive") this.mediaRecorder.stop();
  }

  // Session Stop: invalidate queued chunks and release the mic immediately.
  discard(): void {
    this.generation++;
    this.stop();
    this.mediaRecorder = null;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve((reader.result as string).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function isMicPermissionGranted(): Promise<boolean> {
  try {
    const status = await navigator.permissions.query({ name: "microphone" as PermissionName });
    return status.state === "granted";
  } catch {
    return true; // permissions API unsupported — don't block on an unknown
  }
}
