import { NaturalVoiceEngine } from "./naturalVoice";

export interface TtsEngine {
  speak(text: string, language: string): Promise<void>;
  stop(): void;
}

export function createTtsEngine(): TtsEngine {
  return new NaturalVoiceEngine();
}
