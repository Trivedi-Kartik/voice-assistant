import Groq, { APIConnectionTimeoutError, toFile } from "groq-sdk";
import { addGroqSeconds } from "./turnUsage.js";
import { isGroqRateLimit, isTransientGroqError, getRetryAfterSeconds, sleep } from "./groqErrors.js";
import { withGroqKey } from "./groqPool.js";

const MAX_STT_RETRIES = 3;
const RATE_LIMIT_RETRY_DELAY_MS = 1500;
// Same reasoning as llm.ts: a long wait means a quota reset, not a momentary
// burst — retrying every 1.5s against a 10-minute reset is pointless.
const MAX_SHORT_RATE_LIMIT_WAIT_SECONDS = 5;
const MAX_TOTAL_WAIT_MS = 8000;
const RECOVERY_TIMEOUT_MS = 6000;

// Whisper isn't a streaming ASR API — the client streams audio chunks as they're
// captured (for low tail latency), but the server buffers/concatenates them per
// utterance and calls Whisper once, on `audio_end`. See docs/ARCHITECTURE.md.
//
// Retry short rate limits. A transport timeout can use one bounded recovery for
// ordinary turns. Invalid audio is left to bubble up to the session's error handling.
// A short vocabulary hint for Whisper. Without it, product names are mishearings waiting to happen ("Chrome" became
// "Crown" in a real run). Names are not translated, so the same list is used for every language.
// A speech-recognition call that stalls must not hold the whole turn: give up after 15 s. The SDK's own retries are
// off: on a rate limit they wait for up to a minute and tell nobody. One retry is done in transcribeAudioWithKey.
export function sttClientOptions(apiKey: string): { apiKey: string; timeout: number; maxRetries: number } {
  return { apiKey, timeout: 15_000, maxRetries: 0 };
}

export function whisperPrompt(_language: string): string {
  return "Karvix, Chrome, Google Chrome, Cursor, VS Code, Firefox, Brave, YouTube, Spotify, WhatsApp, Gmail, Wikipedia, Notepad, Calculator, Terminal.";
}

export function transcribeAudio(apiKey: string, audioBuffer: Buffer, language: string,
  options: { allowTimeoutRecovery?: boolean; isCancelled?: () => boolean } = {}): Promise<string> {
  // Share the single fallback budget across the whole utterance, even if a key changes.
  let recoveryAvailable = options.allowTimeoutRecovery !== false;
  return withGroqKey(apiKey, (key, last) => transcribeAudioWithKey(key, audioBuffer, language, last, () => {
    if (!recoveryAvailable || options.isCancelled?.()) return false;
    recoveryAvailable = false;
    return true;
  }));
}

async function transcribeAudioWithKey(apiKey: string, audioBuffer: Buffer, language: string, lastKey: boolean, takeTimeoutRecovery: () => boolean): Promise<string> {
  const groq = new Groq(sttClientOptions(apiKey));
  const file = await toFile(audioBuffer, "utterance.webm");
  let reconnected = false;
  let waited = 0; // short waits add up, and the user hears nothing meanwhile
  for (let attempt = 1; ; attempt++) {
    try {
      return await recognize(groq, file, language, "whisper-large-v3");
    } catch (err) {
      if (err instanceof APIConnectionTimeoutError && takeTimeoutRecovery()) {
        const recovery = new Groq({ apiKey, timeout: RECOVERY_TIMEOUT_MS, maxRetries: 0 });
        return recognize(recovery, file, language, "whisper-large-v3-turbo");
      }
      if (isTransientGroqError(err) && !reconnected) {
        reconnected = true;
        continue;
      }
      const rateLimited = isGroqRateLimit(err);
      if (rateLimited && !lastKey) throw err; // another key can answer now
      const retryAfter = rateLimited ? getRetryAfterSeconds(err) : null;
      const isLongWait = retryAfter !== null && retryAfter > MAX_SHORT_RATE_LIMIT_WAIT_SECONDS;
      const wait = Math.max(RATE_LIMIT_RETRY_DELAY_MS, (retryAfter ?? 0) * 1000);

      if (isLongWait || (rateLimited && waited + wait > MAX_TOTAL_WAIT_MS) || attempt >= MAX_STT_RETRIES || !rateLimited) throw err;
      console.error(`[stt] retrying after rate limit (attempt ${attempt})`, err);
      waited += wait;
      await sleep(wait);
    }
  }
}

async function recognize(client: Groq, file: Awaited<ReturnType<typeof toFile>>, language: string,
  model: "whisper-large-v3" | "whisper-large-v3-turbo"): Promise<string> {
  const transcription = await client.audio.transcriptions.create({
    file,
    model,
    prompt: whisperPrompt(language),
    // Automatic language detection misheard accented speech as an entirely different language.
    language,
    response_format: "verbose_json",
  });
  if ("duration" in transcription) addGroqSeconds(transcription.duration);
  const text = transcription.text.trim();
  const segments = (transcription as unknown as { segments?: Array<{ no_speech_prob?: number }> }).segments;
  if (isMostlyNoSpeech(segments) || isKnownSilenceHallucination(text)) return "";
  return text;
}

// Real bug, found via live testing: a near-silent recording (background
// noise/room hum briefly crossing the client's RMS-based "arm" threshold in
// silenceDetector.ts) reaches Whisper as a short, mostly-empty clip, and
// Whisper hallucinates a token instead of returning "" — observed live as
// transcripts of exactly "." or a single stray letter. ws/session.ts's
// existing `if (!transcript)` guard only catches a literal empty string, so
// these non-empty-but-content-free results were sailing through and starting
// a real turn. This is the same check applied to those results: strip
// everything but letters/digits and require at least 2 remaining — high
// enough to drop "." and single letters, low enough to never reject a real
// short reply like "Yes"/"No"/"Ok" (the confirmation-flow resolutions in
// ws/session.ts route through this exact same transcript path).
const MIN_TRANSCRIPT_ALNUM_CHARS = 2;

// Whisper's well-known phrases for near-silent audio (it was trained on subtitled video). Matched on the WHOLE utterance
// only, so "Thank you." or "Subscribe me to the newsletter page" from a real person is never dropped.
const SILENCE_HALLUCINATIONS = [
  /^thank(s| you) for watching\.?!?$/i,
  /^thanks for watching\.?!?$/i,
  /^please (like and )?subscribe( to (my|the) channel)?\.?!?$/i,
  /^like and subscribe\.?!?$/i,
  /^subtitles? by .*$/i,
  /^(transcribed|captioned) by .*$/i,
];

export function isKnownSilenceHallucination(transcript: string): boolean {
  const t = transcript.trim();
  return SILENCE_HALLUCINATIONS.some((re) => re.test(t));
}

// Whisper scores each segment with the probability that it contains no speech. When every segment is very likely
// silence, the text is invented. A result with no segment information is never dropped on this basis.
const NO_SPEECH_THRESHOLD = 0.6;

export function isMostlyNoSpeech(segments: Array<{ no_speech_prob?: number }> | undefined): boolean {
  if (!segments || segments.length === 0) return false;
  return segments.every((seg) => typeof seg.no_speech_prob === "number" && seg.no_speech_prob >= NO_SPEECH_THRESHOLD);
}

export function isTrivialTranscript(transcript: string): boolean {
  const alnumOnly = transcript.replace(/[^\p{L}\p{N}]/gu, "");
  return alnumOnly.length < MIN_TRANSCRIPT_ALNUM_CHARS;
}
