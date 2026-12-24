// A sound device that never starts must not leave the app "speaking" for ever.
function inTime<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("playback_timeout")), ms); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

// Web Audio only. Decode WAV in memory so no media URL is needed under the desktop CSP.
export class SpeechQueue {
  private context?: AudioContext;
  private source?: AudioBufferSourceNode;
  private generation = 0;

  async play(data: string): Promise<void> {
    const generation = this.generation;
    const context = this.context ??= new AudioContext();
    if (context.state === "suspended") await inTime(context.resume(), 5000);
    const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
    const buffer = await context.decodeAudioData(bytes.buffer);
    if (generation !== this.generation) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    this.source = source;
    try {
      await inTime(new Promise<void>(resolve => {
        source.onended = () => resolve();
        source.start();
      }), (buffer.duration || 0) * 1000 + 5000);
    } catch (err) {
      // Reported as not spoken: it must not be heard later, over the user's answer.
      source.onended = null;
      source.disconnect();
      try { source.stop(); } catch { /* never started */ }
      throw err;
    } finally {
      if (this.source === source) this.source = undefined;
    }
  }

  stop(): void {
    this.generation++;
    this.source?.stop();
    this.source = undefined;
  }
}
