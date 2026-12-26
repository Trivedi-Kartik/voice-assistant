// Short, single-line, redacted excerpt of text the device is about to write. It is the only part of the
// new text that may leave the device in a write preview (spoken, logged, stored server-side).
// Redaction runs over the WHOLE text before the cap, so a secret straddling the cut cannot leak its head.
export const PREVIEW_EXCERPT_MAX = 200;

const KEYS = "pass(?:word|wd|code|phrase)?|pwd|pin|secret|token|api[_ -]?key|apikey|access[_ -]?key|private[_ -]?key|credential|auth(?:orization)?|cvv|cvc|otp|session|cookie";

// Secret keywords in the eight UI languages. Latin-script words need letter-aware boundaries (\b is ASCII-only, so it
// fails for "contraseña"); Hindi and Thai are matched plainly because Thai has no spaces between words and Hindi
// vowel signs are combining marks. Over-redacting is the safe direction here. A plain space counts as a separator.
const LATIN_KEYS = [
  "password", "passwd", "passcode", "passphrase", "pwd", "pin", "secret", "token", "api key", "credential", "cvv", "cvc", "otp",
  "passwort", "kennwort", "geheimzahl", "geheim",
  "contrase\\u00f1a", "clave", "secreto", "c\\u00f3digo secreto",
  "mot\\s+de\\s+passe", "mdp", "code\\s+secret",
  "parola\\s+d['\\u2019]ordine", "codice\\s+segreto", "segreto",
  "senha", "segredo",
].map((k) => k.replace(/ /g, "\\s+"));
const OTHER_KEYS = ["पासवर्ड", "पिन", "गुप्त", "कोड", "รหัสผ่าน", "พาสเวิร์ด", "ความลับ", "พิน"];
const WB = "[\\p{L}\\p{N}\\p{M}_]";
const SEP = "(?:\\s*[:=]\\s*|\\s+(?:is|ist|est|es|\\u00e8|\\u00e9)\\s+|\\s+)";
const SECRET_RE = new RegExp(`((?<!${WB})(?:${LATIN_KEYS.join("|")})(?!${WB})|${OTHER_KEYS.join("|")})(${SEP})\\S+`, "giu");
// "my code is 4821", "code 4821": the word code/kode/c\u00f3digo/codice followed by a digit group.
const CODE_RE = new RegExp(`((?<!${WB})(?:code|kode|c\u00f3digo|codice)(?!${WB})\\s*(?:(?:is|ist|est|es|\u00e8|\u00e9|:|=)\\s*)?)\\d+`, "giu");

export function previewExcerpt(text: string): string {
  let t = text
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}\u{E0000}-\u{E007F}\u{FE00}-\u{FE0F}]+/gu, " ")
    .replace(/\b(Bearer|Basic)\s+\S+/gi, "$1 [hidden]")
    .replace(/:\/\/[^\s/@]+@/g, "://[hidden]@")
    .replace(new RegExp(`\\b(${KEYS})\\b(\\s*(?:[:=]|is)\\s*)\\S+`, "gi"), "$1$2[hidden]")
    .replace(CODE_RE, "$1[hidden]")
    .replace(SECRET_RE, "$1$2[hidden]")
    .replace(/\b(?:sk|pk|rk|ghp|gho|ghs|github_pat|xox[abprs]|AKIA|AIza|glpat|gsk)[-_]?[A-Za-z0-9_\-]{8,}/g, "[hidden]")
    .replace(/[A-Za-z0-9_\-+/=]{24,}/g, "[hidden]")
    .replace(/\d(?:[ .\-]?\d){5,}/g, "[number hidden]")
    .replace(/\s+/g, " ")
    .trim();
  const chars = [...t];
  if (chars.length > PREVIEW_EXCERPT_MAX) t = chars.slice(0, PREVIEW_EXCERPT_MAX - 1).join("").trimEnd() + "…";
  return t;
}
