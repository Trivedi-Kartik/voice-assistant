// Which tab the user means, from their own words only. The model is never asked: it adds "new tab" on its own, and text on a
// page must not be able to point it at the tab the user has open.
export interface TabWords {
  where?: "this_tab" | "new_tab"; // where a page opens
  frontTab?: true; // the user pointed at the page in front of them, so it may be read without asking
}

const NEW_TAB = new RegExp(
  "\\b(new|another|separate|different) (browser )?(tab|window)\\b" +
    "|(नए|नये|नई|दूसरे|दूसरी|अलग) (टैब|विंडो)|(nueva|otra) (pestaña|ventana)|(pestaña|ventana) nueva|(nouvel|autre) onglet|(nouvelle|autre) fenêtre" +
    "|(neue[nmrs]?|andere[nmrs]?) (tab|fenster|registerkarte)(?![a-zäöüß])|(nuova|altra) (scheda|finestra)|(nova|outra) (aba|guia|janela)|(แท็บ|หน้าต่าง)ใหม่",
  "i"
);
const THIS_TAB = new RegExp(
  "\\b(this|current|same) (browser )?(tab|window)\\b" +
    "|(इस|इसी|मौजूदा|वर्तमान) (टैब|विंडो)|(esta|misma) (pestaña|ventana)|pestaña actual|(cet|même) onglet|onglet actuel|cette fenêtre" +
    "|(diese[mnr]?|aktuelle[mn]?|selben|gleichen) (tab|fenster|registerkarte)(?![a-zäöüß])|(questa|stessa) (scheda|finestra)|scheda attuale|(n?esta|mesma) (aba|guia|janela)|(แท็บ|หน้าต่าง)นี้",
  "i"
);
// Only words for a web page. "This message" or "open email" is usually about something else, and a miss costs one question.
const THIS_PAGE = new RegExp(
  "\\b(this|current) (web ?)?(page|site|website|article)\\b|\\b(on|read) (my|the|this) screen\\b" +
    "|(इस|इसी|यह|ये) (पेज|साइट|वेबसाइट|लेख)|(esta|este) (página|sitio|web|artículo)|(cette|cet|ce) (page|site|article)\\b" +
    "|diese[mnrs]? (seite|webseite|artikel)(?![a-zäöüß])|(quest[ao] |quest')(pagina|sito|articolo)|(n?est[ae]|dest[ae]) (página|site|artigo)" +
    "|(หน้า|เว็บ|บทความ)(เว็บ)?นี้",
  "i"
);
const NOT = /\b(don't|don’t|do not|not|never|without|instead of|sin|pas|sans|nicht|ohne|kein\w*|non|senza|não|sem)\b|(^|[,.;] ?)no\b|\bno (en|leas|abras|uses|lo|new)\b|नहीं|मत |बिना|ไม่|อย่า/i;

export function tabWords(said: string): TabWords {
  const text = said.normalize("NFC");
  if (NOT.test(text)) return {}; // "not in a new tab", "don't read this page"
  if (NEW_TAB.test(text)) return { where: "new_tab" };
  if (THIS_TAB.test(text)) return { where: "this_tab", frontTab: true };
  return THIS_PAGE.test(text) ? { frontTab: true } : {};
}

// The user said this site's name and the address is only its front page, so it can carry nothing. The name must be the
// registered one: "amazon" in amazon.evil.co does not count.
export function namesSite(url: unknown, said: string): boolean {
  let u: URL;
  try {
    u = new URL(String(url));
  } catch {
    return false;
  }
  if (u.pathname !== "/" || u.search || u.hash || u.username || u.password) return false;
  const host = u.hostname.replace(/^www\./, "");
  if (!/^[a-z0-9.-]+$/.test(host)) return false; // IPv6 and odd addresses; also keeps the pattern below safe
  const heard = (text: string) => new RegExp(`(?<![\\p{L}\\p{N}.-])${text}(?![\\p{L}\\p{N}-]|\\.\\p{L})`, "iu").test(said);
  if (host === "localhost") return heard(`local ?host\\W*${u.port}`);
  if (u.port) return false;
  if (heard(host.replace(/\./g, "\\."))) return true;
  // By name alone only under a usual ending: youtube.xyz and youtube.co are not "YouTube".
  const m = /^([a-z0-9-]{4,})\.(?:(?:co|com|org|net|gov|ac|edu)\.[a-z]{2}|com|org|net|(?!co$)[a-z]{2})$/.exec(host);
  return m !== null && heard(m[1].replace(/-/g, "[ -]?"));
}

// Whatever the model put in these fields is dropped; only the user's words fill them.
export function withTabWords(name: string, args: Record<string, unknown>, said: string): Record<string, unknown> {
  const { where: _where, frontTab: _frontTab, named: _named, ...rest } = args;
  const words = tabWords(said);
  if (name === "web_open" || name === "open_url" || name === "web_search") {
    return { ...rest, ...(words.where && { where: words.where }), ...(name !== "web_search" && namesSite(args.url, said) && { named: true }) };
  }
  return name.startsWith("web_") && words.frontTab ? { ...rest, frontTab: true } : rest;
}
