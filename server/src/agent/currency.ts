// Real bug, seen with the real model: a page said "1499 rupees" and the Spanish answer said "1499 rublos". It is rare, so
// a prompt rule could not be shown to help; this puts the page's own currency back when an answer gives the same number
// with another one. A wrong "correction" is worse than none, so it acts only when nothing is in doubt: one currency in the
// source, one other currency in the answer, not asked for by the user, and every mention of that number is a price.

// [families, words after a number, signs and codes before or after it]. "$" is a dollar and a peso; "¥" is yen and yuan.
const CURRENCIES: [string[], string, string][] = [
  [["rupee"], "rupees?|r[uú]pias?|roupies?|rupien?|rupiah|रुपये|रुपए|रुपया|रुपयों|रूपये|รูปี", "₹|rs\\.?|inr|rp\\.?|idr|pkr"],
  [["ruble"], "rubles?|roubles?|rublos?|rubel|rubl[oi]|रूबल|รูเบิล", "₽|rub"],
  [["dollar", "peso"], "", "(?:us|nz|au|ca|hk|sg|mx|a|c|s)?\\$"],
  [["dollar"], "dollars?|d[oó]lar(?:es)?|dollari|dollaro|डॉलर|ดอลลาร์", "usd|cad|aud|nzd|sgd|hkd"],
  [["peso"], "pesos?|पेसो|เปโซ", "₱|mxn|php"],
  [["euro"], "euros?|यूरो|ยูโร", "€|eur"],
  [["pound"], "", "£|gbp"], // "pound", "libra" and "Pfund" are also weights
  [["yen", "yuan"], "", "¥|￥"],
  [["yen"], "yen(?:es)?|ienes?|येन|เยน", "jpy"],
  [["yuan"], "yuan(?:es)?|युआन|หยวน", "cny|rmb"],
  [["real"], "reais|reales", "r\\$|brl"],
  [["baht"], "bahts?|बाट|บาท", "฿|thb"],
  [["franc"], "francs?|franken|franchi|francos?", "chf"],
  [["won"], "", "₩|krw"], // the word "won" is also a verb
];
const NUMBER = "\\d{1,3}(?:,\\d{2,3}){1,4}(?:\\.\\d{1,2})?|\\d{1,3}(?:[ .'\\u00a0\\u202f]\\d{3}){1,4}(?:[.,]\\d{1,2})?|\\d{1,12}(?:[.,]\\d{1,2})?";
const SIGNS = CURRENCIES.map((c) => c[2]).reverse().join("|");
const WORDS = CURRENCIES.map((c) => c[1]).filter(Boolean).join("|");
const LETTER = "[\\p{L}\\p{M}]";
// "$3 million" is not 3 dollars.
const SCALE = "(?![ \\u00a0]?(?:[kmb](?!\\p{L})|mil|mio|mrd|bil|bn|tausend|thousand|hundred|lakh|crore|लाख|करोड़|हज़ार|हजार|พัน|หมื่น|แสน|ล้าน))";
const NATION = "(?:[ ]?(?:สหรัฐ|estadounidenses?|americanos?|américains?|americani))?";
// Thai is written without spaces, so a word may be followed by more letters there.
const PRICE = new RegExp(
  `(?<!${LETTER})(${SIGNS})[ \\u00a0]?(${NUMBER})(?![.,]?\\d)${SCALE}|(?<![\\d.,])(${NUMBER})[ \\u00a0\\u202f]?(${SIGNS}|${WORDS})(?:(?!${LETTER})|(?<=[\\u0e00-\\u0e7f]))${NATION}`, "giu");
const ANY_NUMBER = new RegExp(`(?<!\\d|\\d[.,])(?:${NUMBER})(?!\\d)`, "gu");
const MAX_SOURCE = 100_000; // a client's tool result has no limit of its own
const FAMILY = CURRENCIES.map(([families, words, signs]) => ({ families, is: new RegExp(`^(?:${words ? `${words}|` : ""}${signs})$`, "iu") }));

interface Price { all: string; index: number; number: string; token: string; before: boolean; families: string[] }

function pricesIn(text: string): Price[] {
  return [...text.matchAll(PRICE)].map((m) => {
    const token = m[1] ?? m[4];
    return { all: m[0], index: m.index, number: m[2] ?? m[3], token, before: m[1] !== undefined, families: FAMILY.find((f) => f.is.test(token))?.families ?? [] };
  });
}

// "1,499.00", "1 499" and "1499" are the same amount.
function amount(number: string): string {
  const [, whole, cents] = /^(.*?)(?:[.,](\d{1,2}))?$/.exec(number)!;
  const c = (cents ?? "").padEnd(2, "0");
  return whole.replace(/\D/g, "") + (c === "00" ? "" : `.${c}`);
}

// The families every price could belong to; empty when there are none or they differ.
const shared = (prices: Price[]): string[] => prices.reduce<string[]>((left, p) => left.filter((f) => p.families.includes(f)), prices[0]?.families ?? []);

/** `sources` is what the answer was made from (pages, tool results); `userWords` is what the user said. */
export function keepCurrency(reply: string, sources: string[], userWords: string): string {
  const said = pricesIn(reply);
  const wrong = shared(said);
  if (wrong.length === 0) return reply;
  const source = sources.join(" ").slice(0, MAX_SOURCE).replace(/\\[nrt]/g, " ");
  const known = pricesIn(source);
  const right = shared(known);
  if (right.length === 0 || right.some((f) => wrong.includes(f))) return reply;
  const words = userWords.split(/[^\p{L}\p{M}\p{Sc}]+/u);
  if (FAMILY.some((f) => f.families.some((x) => wrong.includes(x)) && words.some((w) => f.is.test(w)))) return reply;

  const mentions = [...source.matchAll(ANY_NUMBER)].map((m) => amount(m[0]));
  let out = "", at = 0;
  for (const p of said) {
    const same = known.filter((k) => amount(k.number) === amount(p.number));
    const certain = same.length > 0 && same.length === mentions.filter((m) => m === amount(p.number)).length;
    const from = same[0];
    out += reply.slice(at, p.index) + (!certain ? p.all : from.before ? `${from.token}${p.number}` : `${p.number} ${from.token}`);
    at = p.index + p.all.length;
  }
  return out + reply.slice(at);
}
