// Web Audio only. Decode WAV in memory so no media URL is needed under the desktop CSP.
export class SpeechQueue {
  private context?: AudioContext;
  private source?: AudioBufferSourceNode;
  private generation = 0;

  async play(data: string): Promise<void> {
    const generation = this.generation;
    const context = this.context ??= new AudioContext();
    if (context.state === "suspended") await context.resume();
    const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
    const buffer = await context.decodeAudioData(bytes.buffer);
    if (generation !== this.generation) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    this.source = source;
    try {
      await new Promise<void>(resolve => {
        source.onended = () => resolve();
        source.start();
      });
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
