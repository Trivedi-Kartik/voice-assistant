import type { LanguageCode } from "./languages.js";

// Deliberately simple keyword matching, not another LLM call — this decides
// whether something destructive/private is about to happen, so it needs to
// be predictable, not "probably right most of the time" the way tool-call
// generation itself already isn't (see docs/ARCHITECTURE.md). Machine/LLM-
// translated for the 7 non-English languages — see i18n/messages.ts for the
// same review caveat.
export const YES_WORDS: Record<LanguageCode, string[]> = {
  // In the recorded-speech evaluation "no" and "left" both became "yeah".
  en: ["yes", "confirm", "confirmed", "go ahead", "do it", "please do"],
  hi: ["हाँ", "हां", "जी हाँ", "ठीक है", "ठीक", "पक्का", "कर दो", "हाँ करो", "हाँ कर दो", "हां कर दो", "हां करो"],
  es: ["sí", "si", "vale", "claro", "confirmo", "confirmado", "de acuerdo", "adelante", "hazlo", "sí adelante", "si adelante", "sí hazlo", "si hazlo", "sí claro", "si claro"],
  fr: ["oui", "ouais", "d'accord", "confirme", "confirmé", "vas-y", "fais-le", "ok", "oui vas-y", "oui vas y", "oui fais-le"],
  de: ["ja", "jep", "klar", "bestätigt", "bestätige", "mach das", "leg los", "okay", "ok"],
  it: ["sì", "si", "certo", "confermo", "confermato", "va bene", "vai", "fallo", "ok", "sì vai", "si vai", "sì fallo", "si fallo"],
  pt: ["sim", "claro", "confirmo", "confirmado", "certo", "pode", "faça isso", "ok", "sim pode", "sim claro", "pode sim"],
  th: ["ใช่", "ตกลง", "โอเค", "ยืนยัน", "ทำเลย", "ได้"],
};

export const NO_WORDS: Record<LanguageCode, string[]> = {
  en: ["no", "nope", "nah", "cancel", "stop", "don't", "do not", "never mind", "nevermind"],
  hi: ["नहीं", "मत करो", "रुको", "रद्द करो", "रहने दो"],
  es: ["no", "cancela", "cancelar", "para", "detente", "olvídalo", "déjalo"],
  fr: ["non", "annule", "annuler", "arrête", "laisse tomber", "oublie ça"],
  de: ["nein", "nee", "abbrechen", "stopp", "lass es", "vergiss es"],
  it: ["no", "annulla", "fermati", "lascia stare", "no grazie"],
  pt: ["não", "nao", "cancela", "cancelar", "para", "deixa pra lá", "esquece"],
  th: ["ไม่", "ไม่ใช่", "ยกเลิก", "หยุด", "ไม่ต้อง"],
};

// Real bug caught by the WebSocket scenarios: "Are you sure?" authorized
// close_app because "sure" appeared anywhere in the reply. Only whole
// answers can authorize an action. Recognize a few common two-part replies.
const FOLLOW_UPS = /^(?:yes|okay|ok) (?:please|go ahead|do it|please do|please go ahead|please do it)$/;

type PendingTool = { name: string; args: unknown };

function confirmsClose(answer: string, pending?: PendingTool): boolean {
  if (pending?.name !== "close_app") return false;
  const args = pending.args;
  if (!args || typeof args !== "object" || !("app" in args) || typeof args.app !== "string") return false;
  const app = args.app.trim().toLowerCase();
  if (!/^[a-z0-9]+(?: [a-z0-9]+){0,2}$/.test(app)) return false;
  const match = /^yes (?:please |go ahead and )?(?:close|terminate) (.+?)(?: now)?$/.exec(answer);
  return !!match && (match[1] === app || match[1] === "it");
}

export function classifyConfirmation(transcript: string, language: string, pending?: PendingTool): "yes" | "no" | "unclear" {
  if (!Object.hasOwn(YES_WORDS, language) || transcript.length > 100) return "unclear";
  const lang = language as LanguageCode;
  const text = transcript.normalize("NFC").trim().toLowerCase().replace(/’/g, "'");
  const words = ` ${text.replace(/[.!?¡¿,;:।]+/g, " ").replace(/\s+/g, " ")} `;
  if (NO_WORDS[lang].some(phrase => words.includes(` ${phrase} `))) return "no";
  // Keep questions, ellipses, quoted words and transcript boundaries ambiguous.
  if (/[\r\n\u2028\u2029]/.test(text)) return "unclear";
  let answer = text.replace(/¡/g, "").replace(/[.!।]$/, "").replace(/,\s*/g, " ").replace(/\s+/g, " ");
  // Whisper keeps spoken fillers. A leading "um"/"uh"/"er" is not a doubt about the answer, so "Um, yes please" is a yes, while
  // "um", "um, maybe" and "um yes but wait" stay unclear (the rest must still be an exact yes).
  if (lang === "en") answer = answer.replace(/^(?:(?:um+|uh+|er+m?)(?:\.{2,}|…)?\s+)+/, "");
  if (YES_WORDS[lang].includes(answer)) return "yes";
  if (lang === "en" && (FOLLOW_UPS.test(answer) || confirmsClose(answer, pending))) return "yes";
  return "unclear";
}

const DECLINE_FILLER: Partial<Record<LanguageCode, RegExp>> = {
  en: / (?:that|it|please|thanks|thank you)$/,
  es: / (?:eso|esto|por favor)$/,
  fr: / (?:ça|ca|s'il te plaît|s'il vous plaît)$/,
  it: / (?:questo|quello|per favore)$/,
  pt: / (?:isso|isto|por favor)$/,
  de: / (?:das|bitte)$/,
};

// True only for a bare refusal ("no", "stop", "cancel that", "nein"): nothing but a no-word, plus a short English
// filler. "No, use my launch notes" is NOT plain: it carries a correction that someone must act on.
export function isPlainDecline(transcript: string, language: string): boolean {
  if (!Object.hasOwn(NO_WORDS, language) || transcript.length > 40) return false;
  const lang = language as LanguageCode;
  const text = transcript.normalize("NFC").trim().toLowerCase().replace(/’/g, "'").replace(/[.!?¡¿,;:।]+/g, " ").replace(/\s+/g, " ").trim();
  const bare = text.replace(DECLINE_FILLER[lang] ?? /$^/, "");
  return NO_WORDS[lang].includes(bare);
}

// A short reply (at most three words, letters only) while a file write preview waits for its yes. It is not a yes (the caller
// has already established that). With a no-word it is a decline; otherwise it is most likely a misheard approval such as
// "Yaso." or "Yeah, so.", which must not reach the chat model (it would ask the user to confirm an action that no longer
// exists). Longer, numeric or multi-sentence speech returns undefined and is left to the normal path.
const SHORT_REPLY = /^[\p{L}\p{M}]+(?:[\s,'’-]+[\p{L}\p{M}]+){0,2}[.!?।]?$/u;
export function shortFileApprovalReply(transcript: string, language: string): "decline" | "unclear" | undefined {
  const text = transcript.trim();
  if (!SHORT_REPLY.test(text)) return undefined;
  return classifyConfirmation(text, language) === "no" ? "decline" : "unclear";
}
