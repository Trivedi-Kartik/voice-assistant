import path from "node:path";

type Decode = (samples: Float32Array, rate: number) => boolean;
export const STOP_MODEL_FILES = ["encoder", "decoder", "joiner"]
  .map((part) => part + "-epoch-12-avg-2-chunk-16-left-64.int8.onnx").concat("tokens.txt");

type Stream = { acceptWaveform(input: { samples: Float32Array; sampleRate: number }): void };
type Spotter = {
  createStream(): Stream;
  isReady(stream: Stream): boolean;
  decode(stream: Stream): void;
  getResult(stream: Stream): { keyword?: string };
};

export function openStopSpotter(dir: string): Spotter {
  const { KeywordSpotter } = require("sherpa-onnx-node") as { KeywordSpotter: new (options: object) => Spotter };
  const [encoder, decoder, joiner, tokens] = STOP_MODEL_FILES.map((file) => path.join(dir, file));
  return new KeywordSpotter({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: { transducer: { encoder, decoder, joiner }, tokens, numThreads: 1, provider: "cpu" },
    keywordsFile: path.join(dir, "karvix-stop.txt"),
    keywordsThreshold: 0.25,
    numTrailingBlanks: 1,
  });
}

export function isStopFrame(samples: unknown, rate: unknown): samples is Float32Array {
  return samples instanceof Float32Array && samples.length >= 1 && samples.length <= 4096 &&
    typeof rate === "number" && Number.isInteger(rate) && rate >= 8000 && rate <= 96000 &&
    samples.every((sample) => Number.isFinite(sample) && Math.abs(sample) <= 1);
}

export class StopKeyword {
  private sequence = 0;
  private active?: { id: number; decode: Decode; rate?: number };

  constructor(private readonly createDecoder: () => Decode | undefined) {}

  begin(): number | null {
    this.active = undefined;
    const decode = this.createDecoder();
    if (!decode) return null;
    const id = ++this.sequence;
    this.active = { id, decode };
    return id;
  }

  end(id: unknown): void {
    if (this.active?.id === id) this.active = undefined;
  }

  accept(id: unknown, samples: unknown, rate: number): boolean {
    const active = this.active;
    if (!active || active.id !== id || !isStopFrame(samples, rate) ||
      (active.rate !== undefined && active.rate !== rate)) return false;

    active.rate = rate;
    try {
      if (!active.decode(samples, rate)) return false;
      this.end(id);
      return true;
    } catch {
      this.end(id);
      return false;
    }
  }
}
