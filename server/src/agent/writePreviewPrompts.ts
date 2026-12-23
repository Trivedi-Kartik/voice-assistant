// V4b: spoken approval question for a PC-agent text file create/append (client feature `write_preview`).
// Deterministic and server-authored in all eight languages. Only the target, the size and a short excerpt are
// spoken. The excerpt is untrusted data from the device (itself derived from page/file/model text): it is capped,
// flattened to one line, withheld when it looks like it holds a secret, and only ever quoted as text. It is not kept in
// runner state or sent to the planner; the spoken question is the only place it appears.
import { SECRET_HINT } from "./safety.js";

export const WRITE_PREVIEW_EXCERPT_MAX = 160;

// Credential words in the eight UI languages (the desktop redacts the value; this is the server's second line: it
// withholds the whole excerpt). Latin words need letter-aware boundaries; Hindi and Thai are matched plainly.
const WB = "[\\p{L}\\p{N}\\p{M}_]";
const LATIN = ["passwort", "kennwort", "geheimzahl", "contrase\\u00f1a", "clave", "secreto", "mot\\s+de\\s+passe", "mdp", "code\\s+secret",
  "codice\\s+segreto", "segreto", "senha", "segredo", "secret", "token", "api\\s*key", "credential", "pwd", "passwd", "passphrase"];
const OTHER = ["पासवर्ड", "पिन", "गुप्त", "कोड", "รหัสผ่าน", "พาสเวิร์ด", "ความลับ", "พิน"];
const CODE_WORD = "(?:code|kode|c\\u00f3digo|codice)\\s*(?:(?:is|ist|est|es|\\u00e8|\\u00e9|:|=)\\s*)?\\d";
const SECRET_ML = new RegExp(`(?<!${WB})(?:${LATIN.join("|")}|${CODE_WORD})|${OTHER.join("|")}`, "iu");

export interface WritePreviewInfo {
  bytes: number;
  excerpt?: string;
  existingBytes?: number;
}

// Cap, single line, no control or bidi/format characters, no quote marks that could close the quotation.
export function safeExcerpt(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const t = raw
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}\u{E0000}-\u{E007F}\u{FE00}-\u{FE0F}]+/gu, " ")
    .replace(/["“”„«»「」]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  const chars = [...t];
  return chars.length > WRITE_PREVIEW_EXCERPT_MAX ? chars.slice(0, WRITE_PREVIEW_EXCERPT_MAX - 1).join("").trimEnd() + "…" : t;
}

function size(n: number): string {
  const b = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  return b < 1024 ? `${b} bytes` : `${(b / 1024).toFixed(1)} KB`;
}

type Kind = "create" | "append";
// (target, size, quoted excerpt or "", existing size or "")
type Tpl = (t: string, sz: string, ex: string, old: string) => string;
type Templates = Record<Kind, Tpl>;
const q = (ex: string, open: string, close: string) => (ex ? ` ${open}${ex}${close}` : "");

const T: Record<string, Templates> = {
  en: {
    create: (t, sz, ex) => `Create ${t} with ${sz} of text?${q(ex, "It starts: “", "”")} Say yes to confirm.`,
    append: (t, sz, ex, old) => `Add ${sz} of text to the end of ${t}${old ? ` (now ${old})` : ""}?${q(ex, "It starts: “", "”")} Say yes to confirm.`,
  },
  hi: {
    create: (t, sz, ex) => `क्या ${sz} के टेक्स्ट के साथ ${t} बनाऊँ?${q(ex, "यह ऐसे शुरू होता है: “", "”")} पुष्टि के लिए हाँ कहें।`,
    append: (t, sz, ex, old) => `क्या ${t} के अंत में ${sz} का टेक्स्ट जोड़ूँ${old ? ` (अभी ${old})` : ""}?${q(ex, "यह ऐसे शुरू होता है: “", "”")} पुष्टि के लिए हाँ कहें।`,
  },
  es: {
    create: (t, sz, ex) => `¿Creo ${t} con ${sz} de texto?${q(ex, "Empieza así: «", "»")} Di sí para confirmar.`,
    append: (t, sz, ex, old) => `¿Añado ${sz} de texto al final de ${t}${old ? ` (ahora ${old})` : ""}?${q(ex, "Empieza así: «", "»")} Di sí para confirmar.`,
  },
  fr: {
    create: (t, sz, ex) => `Je crée ${t} avec ${sz} de texte ?${q(ex, "Il commence par : « ", " »")} Dites oui pour confirmer.`,
    append: (t, sz, ex, old) => `J'ajoute ${sz} de texte à la fin de ${t}${old ? ` (actuellement ${old})` : ""} ?${q(ex, "Il commence par : « ", " »")} Dites oui pour confirmer.`,
  },
  de: {
    create: (t, sz, ex) => `Soll ich ${t} mit ${sz} Text erstellen?${q(ex, "Er beginnt so: „", "“")} Sag ja zum Bestätigen.`,
    append: (t, sz, ex, old) => `Soll ich ${sz} Text ans Ende von ${t} anhängen${old ? ` (jetzt ${old})` : ""}?${q(ex, "Er beginnt so: „", "“")} Sag ja zum Bestätigen.`,
  },
  it: {
    create: (t, sz, ex) => `Creo ${t} con ${sz} di testo?${q(ex, "Inizia così: «", "»")} Di' sì per confermare.`,
    append: (t, sz, ex, old) => `Aggiungo ${sz} di testo alla fine di ${t}${old ? ` (ora ${old})` : ""}?${q(ex, "Inizia così: «", "»")} Di' sì per confermare.`,
  },
  pt: {
    create: (t, sz, ex) => `Crio ${t} com ${sz} de texto?${q(ex, "Começa assim: “", "”")} Diga sim para confirmar.`,
    append: (t, sz, ex, old) => `Adiciono ${sz} de texto ao final de ${t}${old ? ` (agora ${old})` : ""}?${q(ex, "Começa assim: “", "”")} Diga sim para confirmar.`,
  },
  th: {
    create: (t, sz, ex) => `สร้าง ${t} ด้วยข้อความ ${sz} ไหม?${q(ex, "เริ่มต้นว่า: “", "”")} พูดว่าใช่เพื่อยืนยัน`,
    append: (t, sz, ex, old) => `เพิ่มข้อความ ${sz} ต่อท้าย ${t}${old ? ` (ตอนนี้ ${old})` : ""} ไหม?${q(ex, "เริ่มต้นว่า: “", "”")} พูดว่าใช่เพื่อยืนยัน`,
  },
};

export function writePreviewPrompt(kind: Kind, target: string, info: WritePreviewInfo, language: string): string {
  let ex = safeExcerpt(info.excerpt);
  if (ex && (SECRET_HINT.test(ex) || SECRET_ML.test(ex))) ex = ""; // never read out something that looks like a credential
  const cleanTarget = safeExcerpt(target).slice(0, 200);
  const old = kind === "append" && typeof info.existingBytes === "number" ? size(info.existingBytes) : "";
  return (T[language] ?? T.en)[kind](cleanTarget, size(info.bytes), ex, old);
}
