import { splitIntoSpeechChunks } from "../../shared/speechChunks";
import { SpeechQueue } from "./speechQueue";
import type { TtsEngine } from "./ttsPlayback";

// Only Kokoro may speak. The main process bounds each synthesis request: 40s a try, one more try after a crash.
export class NaturalVoiceEngine implements TtsEngine {
  private readonly queue = new SpeechQueue();
  private generation = 0;

  async speak(text: string, language: string): Promise<void> {
    this.stop();
    const generation = this.generation;
    const chunks = splitIntoSpeechChunks(text, language);
    if (!chunks.length) return;
    const synthesize = (chunk: string) => window.jarvis.voice.synthesize(chunk, language).catch(() => null);
    let pending = synthesize(chunks[0]);
    for (let i = 0; i < chunks.length; i++) {
      const data = await pending;
      if (generation !== this.generation) return;
      if (!data) throw new Error("local_voice_unavailable");
      // Prepare at most one sentence ahead while the current sentence plays.
      if (i + 1 < chunks.length) pending = synthesize(chunks[i + 1]);
      await this.queue.play(data);
      if (generation !== this.generation) return;
    }
  }

  stop(): void {
    this.generation++;
    this.queue.stop();
  }
}
