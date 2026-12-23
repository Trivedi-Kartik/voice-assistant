import type { LanguageCode } from "./languages";

// Greeting, section title, refresh label, then two sets of three voice examples.
type HomeCopy = [string, string, string, string, string, string, string, string, string];
const copy: Record<LanguageCode, HomeCopy> = {
  en: ["How can I help?", "Try saying", "Show other examples", "Open Calculator", "Remind me in 20 minutes to stretch", "Search for easy dinner recipes", "Open Firefox", "Remind me in an hour to take a break", "Search for weekend trips nearby"],
  hi: ["मैं कैसे मदद करूँ?", "कहकर देखें", "और उदाहरण दिखाएँ", "कैलकुलेटर खोलो", "20 मिनट बाद स्ट्रेच करने की याद दिलाना", "रात के खाने की आसान रेसिपी खोजो", "फ़ायरफ़ॉक्स खोलो", "एक घंटे बाद ब्रेक लेने की याद दिलाना", "आसपास घूमने की जगहें खोजो"],
  es: ["¿En qué te ayudo?", "Prueba a decir", "Ver otros ejemplos", "Abre la calculadora", "Recuérdame estirar en 20 minutos", "Busca recetas fáciles para cenar", "Abre Firefox", "Recuérdame descansar en una hora", "Busca excursiones cerca de aquí"],
  fr: ["Comment puis-je aider ?", "Essayez de dire", "Autres exemples", "Ouvre la calculatrice", "Rappelle-moi de m’étirer dans 20 minutes", "Cherche des recettes faciles pour ce soir", "Ouvre Firefox", "Rappelle-moi de faire une pause dans une heure", "Cherche des sorties dans les environs"],
  de: ["Wie kann ich helfen?", "Sag zum Beispiel", "Andere Beispiele", "Öffne den Taschenrechner", "Erinnere mich in 20 Minuten ans Dehnen", "Suche einfache Rezepte fürs Abendessen", "Öffne Firefox", "Erinnere mich in einer Stunde an eine Pause", "Suche Ausflugsziele in der Nähe"],
  it: ["Come posso aiutarti?", "Prova a dire", "Altri esempi", "Apri la calcolatrice", "Ricordami di fare stretching tra 20 minuti", "Cerca ricette semplici per cena", "Apri Firefox", "Ricordami di fare una pausa tra un’ora", "Cerca gite nei dintorni"],
  pt: ["Como posso ajudar?", "Experimente dizer", "Ver outros exemplos", "Abra a calculadora", "Me lembre de alongar em 20 minutos", "Procure receitas fáceis para o jantar", "Abra o Firefox", "Me lembre de descansar em uma hora", "Procure passeios por perto"],
  th: ["ให้ช่วยอะไรดี?", "ลองพูดว่า", "ดูตัวอย่างอื่น", "เปิดเครื่องคิดเลข", "เตือนให้ยืดเส้นในอีก 20 นาที", "ค้นหาสูตรอาหารเย็นง่าย ๆ", "เปิด Firefox", "เตือนให้พักในอีกหนึ่งชั่วโมง", "ค้นหาที่เที่ยวใกล้ฉัน"],
};

export function voiceCopy(language: string): HomeCopy {
  return Object.hasOwn(copy, language) ? copy[language as LanguageCode] : copy.en;
}

const signup: Record<LanguageCode, string> = {
  en: "Create your account to start talking.",
  hi: "बात करने के लिए अपना खाता बनाएँ।",
  es: "Crea tu cuenta para empezar a hablar.",
  fr: "Créez un compte pour commencer à parler.",
  de: "Erstelle ein Konto, um loszulegen.",
  it: "Crea un account per iniziare a parlare.",
  pt: "Crie sua conta para começar a conversar.",
  th: "สร้างบัญชีเพื่อเริ่มสนทนา",
};

export function signupSubtitle(language: string): string {
  return Object.hasOwn(signup, language) ? signup[language as LanguageCode] : signup.en;
}

const appearance: Record<LanguageCode, [string, string, string, string]> = {
  en: ["Theme", "Light", "Dark", "System"],
  hi: ["थीम", "हल्की", "गहरी", "सिस्टम के अनुसार"],
  de: ["Design", "Hell", "Dunkel", "System"],
  fr: ["Thème", "Clair", "Sombre", "Système"],
  es: ["Tema", "Claro", "Oscuro", "Sistema"],
  it: ["Tema", "Chiaro", "Scuro", "Sistema"],
  pt: ["Tema", "Claro", "Escuro", "Sistema"],
  th: ["ธีม", "สว่าง", "มืด", "ตามระบบ"],
};

export function themeLabels(language: string) {
  return Object.hasOwn(appearance, language) ? appearance[language as LanguageCode] : appearance.en;
}

const jump: Record<LanguageCode, string> = {
  en: "Jump to a section", hi: "किसी अनुभाग पर जाएँ", es: "Ir a una sección",
  fr: "Aller à une section", de: "Zum Abschnitt springen", it: "Vai a una sezione",
  pt: "Ir para uma seção", th: "ไปที่หัวข้อ",
};

export function settingsJump(language: string): string {
  return Object.hasOwn(jump, language) ? jump[language as LanguageCode] : jump.en;
}

const unavailable: Record<LanguageCode, string> = {
  en: "Kokoro voice unavailable. Read the reply in the chat.",
  hi: "कोकोरो की आवाज़ उपलब्ध नहीं है। जवाब चैट में पढ़ें।",
  es: "La voz de Kokoro no está disponible. Lee la respuesta en el chat.",
  fr: "La voix Kokoro est indisponible. Lisez la réponse dans le chat.",
  de: "Kokoro ist nicht verfügbar. Lies die Antwort im Chat.",
  it: "Voce Kokoro non disponibile. Leggi la risposta nella chat.",
  pt: "Voz do Kokoro indisponível. Leia a resposta no chat.",
  th: "เสียง Kokoro ไม่พร้อมใช้งาน อ่านคำตอบในแชต",
};

export function voiceUnavailable(language: string) {
  return Object.hasOwn(unavailable, language) ? unavailable[language as LanguageCode] : unavailable.en;
}
