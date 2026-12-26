// A second, local-only capture path for an active assistant reply.
export class SpokenStop {
  private generation = 0;
  private release?: () => void;

  async listen(onStop: () => void): Promise<void> {
    this.stop();
    const generation = this.generation;
    const live = () => generation === this.generation;
    try {
      const id = await window.jarvis.voice.beginStop();
      if (id === null) return;
      if (!live()) {
        window.jarvis.voice.endStop(id);
        return;
      }
      let context: AudioContext | undefined;
      let stream: MediaStream | undefined;
      const deadline = window.setTimeout(() => this.stop(), 120_000);
      this.release = () => {
        window.clearTimeout(deadline);
        stream?.getTracks().forEach((track) => track.stop());
        void context?.close().catch(() => undefined);
        window.jarvis.voice.endStop(id);
      };

      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: { exact: true }, channelCount: 1 } });
      if (!live()) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      context = new AudioContext();
      await context.resume();
      if (!live()) return;
      const source = context.createMediaStreamSource(stream);
      const processor = context.createScriptProcessor(4096, 1, 1);
      let pending = false;
      processor.onaudioprocess = (event) => {
        // The output stays silent. Only the local keyword detector receives the input.
        if (!live() || pending) return;
        pending = true;
        const samples = event.inputBuffer.getChannelData(0).slice();
        void window.jarvis.voice.acceptStop(id, samples, event.inputBuffer.sampleRate).then((matched) => {
          if (!live()) return;
          if (matched === null) this.stop();
          else if (matched) onStop();
        }).catch(() => {
          if (live()) this.stop();
        }).finally(() => { pending = false; });
      };
      source.connect(processor);
      processor.connect(context.destination);
    } catch {
      if (live()) this.stop();
    }
  }

  stop(): void {
    this.generation++;
    this.release?.();
    this.release = undefined;
  }
}
