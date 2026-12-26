import { openStopSpotter, StopKeyword } from "./stopKeyword.js";

const port = process.parentPort!;
let model: ReturnType<typeof openStopSpotter> | undefined;
const detector = new StopKeyword(() => {
  const spotter = model;
  if (!spotter) return;
  const stream = spotter.createStream();
  return (samples, sampleRate) => {
    stream.acceptWaveform({ samples, sampleRate });
    while (spotter.isReady(stream)) {
      spotter.decode(stream);
      if (spotter.getResult(stream).keyword === "STOP") return true;
    }
    return false;
  };
});

type Request =
  | { type: "init"; dir: string }
  | { type: "begin" | "end"; id: number }
  | { type: "audio"; id: number; samples: Float32Array; rate: number };
let active: { id: number; decoder: number | null } | undefined;
port.on("message", ({ data }: { data: Request }) => {
  if (data.type === "init") {
    model = openStopSpotter(data.dir);
    port.postMessage({ ready: true });
  } else if (data.type === "begin") {
    active = { id: data.id, decoder: detector.begin() };
  } else if (data.type === "end" && active?.id === data.id) {
    detector.end(active.decoder);
    active = undefined;
  } else if (data.type === "audio") {
    const matched = active?.id === data.id && detector.accept(active.decoder, data.samples, data.rate);
    port.postMessage({ id: data.id, matched });
  }
});
