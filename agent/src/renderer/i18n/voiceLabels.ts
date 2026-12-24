import type { LanguageCode } from "./languages";
import type { VoiceStatus } from "../../shared/voiceStatus";

type Labels = [title: string, preparing: string, ready: string, unsupported: string, unavailable: string, preview: string, stop: string, phrase: string];
const labels: Record<LanguageCode, Labels> = {
  en: ["Voice", "My voice is still getting ready. Until then, read my replies in the chat.", "Kokoro is ready", "Text replies only in this language", "Voice unavailable. Restart Karvix to try again.", "Preview voice", "Stop preview", "Hi, I’m Karvix. How can I help you today?"],
  hi: ["आवाज़", "मेरी आवाज़ अभी तैयार हो रही है। तब तक जवाब चैट में पढ़ें।", "कोकोरो तैयार है", "इस भाषा में केवल लिखित जवाब मिलेंगे", "आवाज़ उपलब्ध नहीं है। कार्विक्स फिर से शुरू करें।", "आवाज़ सुनें", "रोकें", "नमस्ते, मैं कार्विक्स हूँ। आज मैं आपकी क्या मदद करूँ?"],
  es: ["Voz", "Mi voz aún se está preparando. Mientras tanto, lee mis respuestas en el chat.", "Kokoro está listo", "Solo respuestas de texto en este idioma", "Voz no disponible. Reinicia Karvix.", "Probar voz", "Detener prueba", "Hola, soy Karvix. ¿En qué puedo ayudarte hoy?"],
  fr: ["Voix", "Ma voix est en cours de préparation. En attendant, lisez mes réponses dans le chat.", "Kokoro est prêt", "Réponses écrites uniquement dans cette langue", "Voix indisponible. Redémarrez Karvix.", "Écouter la voix", "Arrêter", "Bonjour, je suis Karvix. Comment puis-je vous aider ?"],
  it: ["Voce", "La mia voce è ancora in preparazione. Intanto leggi le risposte nella chat.", "Kokoro è pronto", "Solo risposte di testo in questa lingua", "Voce non disponibile. Riavvia Karvix.", "Prova la voce", "Interrompi", "Ciao, sono Karvix. Come posso aiutarti oggi?"],
  pt: ["Voz", "Minha voz ainda está sendo preparada. Até lá, leia as respostas no chat.", "Kokoro está pronto", "Só respostas por escrito neste idioma", "Voz indisponível. Reinicie o Karvix.", "Ouvir voz", "Parar", "Olá, sou o Karvix. Como posso ajudar hoje?"],
  de: ["Stimme", "Meine Stimme wird noch vorbereitet. Bis dahin lies meine Antworten im Chat.", "Kokoro ist bereit", "In dieser Sprache sind nur Textantworten verfügbar", "Stimme nicht verfügbar. Starte Karvix neu.", "Stimme testen", "Test beenden", "Hallo, ich bin Karvix."],
  th: ["เสียง", "กำลังเตรียมเสียงอยู่ ระหว่างนี้อ่านคำตอบในแชตได้", "Kokoro พร้อมแล้ว", "ภาษานี้รองรับเฉพาะคำตอบแบบข้อความ", "เสียงไม่พร้อมใช้งาน โปรดเปิด Karvix ใหม่", "ลองฟังเสียง", "หยุด", "สวัสดี ฉันคือ Karvix"],
};

export function voiceLabels(language: string) {
  const [title, preparing, ready, unsupported, unavailable, preview, stop, phrase] =
    Object.hasOwn(labels, language) ? labels[language as LanguageCode] : labels.en;
  const status: Record<VoiceStatus, string> = { preparing, ready, unsupported, unavailable };
  return { title, status, preview, stop, phrase };
}
