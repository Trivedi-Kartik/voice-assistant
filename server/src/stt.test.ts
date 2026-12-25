import { describe, it, expect, vi, beforeEach } from "vitest";
import { APIConnectionTimeoutError } from "groq-sdk";
import { isTrivialTranscript, whisperPrompt, isKnownSilenceHallucination, isMostlyNoSpeech, sttClientOptions, transcribeAudio } from "./stt.js";

const speechProvider = vi.hoisted(() => ({ create: vi.fn(), client: vi.fn(), keys: ["fixture"] }));
vi.mock("groq-sdk", async (importOriginal) => {
  const real = await importOriginal<typeof import("groq-sdk")>();
  return {
    ...real,
    default: class {
      static RateLimitError = real.RateLimitError;
      static APIError = real.APIError;
      static APIConnectionError = real.APIConnectionError;
      static InternalServerError = real.InternalServerError;
      audio = { transcriptions: { create: speechProvider.create } };
      constructor(options: unknown) { speechProvider.client(options); }
    },
  };
});
vi.mock("./groqPool.js", () => ({
  withGroqKey: async (_key: string, run: (key: string) => Promise<string>) => {
    let error: unknown;
    for (const key of speechProvider.keys) {
      try { return await run(key); } catch (err) { error = err; }
    }
    throw error;
  },
}));

// Real bug, found via live testing: Whisper hallucinating "." or a stray
// letter on near-silent audio was passing straight through the old
// `if (!transcript)` check in ws/session.ts and starting a real turn. These
// pin the threshold itself — ws/session.test.ts pins that Session actually
// calls this function.
describe("isTrivialTranscript", () => {
  it.each(["", ".", "I", "  . ", "!?", "...", " "])("rejects %j as trivial", (text) => {
    expect(isTrivialTranscript(text)).toBe(true);
  });

  it.each(["Hi", "Ok", "No", "Yes.", "42", "go"])("accepts %j as real content", (text) => {
    expect(isTrivialTranscript(text)).toBe(false);
  });
});

// Found 2026-12-12 in the real window: "Open Chrome." was heard as "Open Crown.", so the bot never got the command.
// Whisper accepts a short vocabulary prompt that biases it towards names it would otherwise mishear.
describe("whisperPrompt (vocabulary hint)", () => {
  it("names the apps and products people ask for by voice", () => {
    const hint = whisperPrompt("en");
    for (const word of ["Chrome", "Karvix", "Cursor", "YouTube", "WhatsApp"]) expect(hint).toContain(word);
  });

  it("stays short (Whisper reads at most about 224 tokens of prompt)", () => {
    expect(whisperPrompt("en").length).toBeLessThan(500);
  });

  it("is the same vocabulary in every language (product names are not translated)", () => {
    expect(whisperPrompt("hi")).toContain("Chrome");
    expect(whisperPrompt("de")).toContain("Chrome");
  });
});

// Found 2026-12-12 in the real window: the app listens continuously, a quiet room reached Whisper, and Whisper invented
// "Thank you for watching." The bot answered it ("You're welcome!"), held the user's turn lock, and the next real request
// got "Still working on your last request". Silence must never become a turn.
describe("silence hallucinations", () => {
  it.each(["Thank you for watching.", "Thanks for watching!", "thank you for watching", "Please subscribe to my channel.", "Subtitles by the Amara.org community", "Like and subscribe."])(
    "drops the known phantom phrase %j",
    (text) => expect(isKnownSilenceHallucination(text)).toBe(true)
  );

  it.each(["Open Chrome.", "Thank you.", "Thanks, that's all.", "Yes, go ahead.", "What is two plus two?", "Subscribe me to the newsletter page"])(
    "keeps real speech %j",
    (text) => expect(isKnownSilenceHallucination(text)).toBe(false)
  );

  it("treats a result whose every segment has a high no-speech probability as silence", () => {
    expect(isMostlyNoSpeech([{ no_speech_prob: 0.9 }, { no_speech_prob: 0.8 }])).toBe(true);
    expect(isMostlyNoSpeech([{ no_speech_prob: 0.9 }, { no_speech_prob: 0.1 }])).toBe(false);
    expect(isMostlyNoSpeech([{ no_speech_prob: 0.05 }])).toBe(false);
  });

  it("does not drop a result that has no segment information", () => {
    expect(isMostlyNoSpeech([])).toBe(false);
    expect(isMostlyNoSpeech(undefined)).toBe(false);
  });
});

// Found 2026-12-12 by the turn watchdog: one speech-recognition call to Groq stalled for 47 s before the connection was reset,
// blocking the whole turn. A stalled call must give up quickly and be retried.
describe("sttClientOptions (network timeout and retry)", () => {
  it("gives up on a stalled call within 20 seconds and retries at least once", () => {
    const o = sttClientOptions("key");
    expect(o.timeout).toBeLessThanOrEqual(20_000);
    expect(o.maxRetries).toBe(0); // retried by our own loop: see groqRetry.test.ts
    expect(o.apiKey).toBe("key");
  });
});

describe("ordinary transcription timeout recovery", () => {
  beforeEach(() => {
    speechProvider.create.mockReset();
    speechProvider.client.mockClear();
    speechProvider.keys = ["fixture"];
  });

  it("retries an SDK timeout once in the same language with a short, fresh client", async () => {
    speechProvider.create.mockRejectedValueOnce(new APIConnectionTimeoutError())
      .mockResolvedValueOnce({ text: "  ouvrir mes notes  ", duration: 2 });
    await expect(transcribeAudio("fixture", Buffer.from("audio"), "fr")).resolves.toBe("ouvrir mes notes");
    expect(speechProvider.client).toHaveBeenLastCalledWith({ apiKey: "fixture", timeout: 6000, maxRetries: 0 });
    expect(speechProvider.create.mock.calls.map(([request]) => [request.model, request.language])).toEqual([
      ["whisper-large-v3", "fr"], ["whisper-large-v3-turbo", "fr"],
    ]);
  });

  it("shares one recovery budget across eligible keys and propagates a second failure", async () => {
    speechProvider.keys = ["fixture", "backup-fixture"];
    speechProvider.create.mockRejectedValue(new APIConnectionTimeoutError());
    await expect(transcribeAudio("fixture", Buffer.from("audio"), "en")).rejects.toBeInstanceOf(APIConnectionTimeoutError);
    expect(speechProvider.create.mock.calls.filter(([request]) => request.model === "whisper-large-v3-turbo")).toHaveLength(1);
  });

  it("keeps approval audio on the original transcription path", async () => {
    speechProvider.create.mockRejectedValue(new APIConnectionTimeoutError());
    await expect(transcribeAudio("fixture", Buffer.from("audio"), "en", { allowTimeoutRecovery: false })).rejects.toBeInstanceOf(APIConnectionTimeoutError);
    // One retry (it used to be hidden inside the SDK), never on the smaller model.
    expect(speechProvider.create.mock.calls.map(([request]) => request.model)).toEqual(["whisper-large-v3", "whisper-large-v3"]);
  });

  it("never retries malformed audio through the timeout fallback", async () => {
    const error = new Error("could not process file");
    speechProvider.create.mockRejectedValue(error);
    await expect(transcribeAudio("fixture", Buffer.from("audio"), "en")).rejects.toBe(error);
    expect(speechProvider.create).toHaveBeenCalledTimes(1);
  });
});
