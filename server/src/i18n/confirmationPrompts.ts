import { CONFIRMATION_PROMPTS as EN_PROMPTS } from "../tools/schemas.js";
import type { LanguageCode } from "./languages.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type PromptFn = (args: any) => string;
type PromptMap = Partial<Record<string, PromptFn>>;

// Translations of tools/schemas.ts's CONFIRMATION_PROMPTS (the source of
// truth for English + which tools are confirmation-gated at all — see
// ws/session.ts, which still checks `CONFIRMATION_PROMPTS[call.name]`
// directly for that existence check, language-independent by design).
// Machine/LLM-translated — same review caveat as i18n/messages.ts.
const hi: PromptMap = {
  close_app: (args) => `क्या ${args?.app ?? "उसे"} बंद कर दूँ? पुष्टि के लिए हाँ कहें।`,
  read_clipboard: () => "क्या मैं आपका क्लिपबोर्ड देख सकता हूँ? पुष्टि के लिए हाँ कहें।",
  take_screenshot_and_describe: () => "क्या मैं स्क्रीनशॉट लेकर आपसे साझा करूँ? पुष्टि के लिए हाँ कहें।",
  add_custom_app: (args) => `क्या ${args?.name ?? "उसे"} एक ऐप के रूप में जोड़ दूँ जिसे आप खोल सकें? पुष्टि के लिए हाँ कहें।`,
  computer_use_task: () =>
    "इस काम के लिए मैं स्क्रीनशॉट क्लाउड AI को भेजूँगा और आपकी स्क्रीन पर क्लिक और टाइप कर सकता हूँ। मुझसे गलत जगह क्लिक या टाइप हो सकता है। आप किसी भी समय «रोकें» बटन दबा सकते हैं। आगे बढ़ूँ?",
};

const es: PromptMap = {
  close_app: (args) => `¿Cierro ${args?.app ?? "eso"}? Di sí para confirmar.`,
  read_clipboard: () => "¿Comparto tu portapapeles conmigo? Di sí para confirmar.",
  take_screenshot_and_describe: () => "¿Tomo una captura de pantalla y la comparto contigo? Di sí para confirmar.",
  add_custom_app: (args) => `¿Añado ${args?.name ?? "eso"} como una app que puedas abrir? Di sí para confirmar.`,
  computer_use_task: () =>
    "Para esta tarea, enviaré capturas de pantalla a una IA en la nube y podré hacer clic y escribir en tu pantalla. Podría hacer clic o escribir en el lugar equivocado. Puedes pulsar el botón «Detener» en cualquier momento. ¿Adelante?",
};

const fr: PromptMap = {
  close_app: (args) => `Je ferme ${args?.app ?? "ça"} ? Dites oui pour confirmer.`,
  read_clipboard: () => "Je partage votre presse-papiers avec moi ? Dites oui pour confirmer.",
  take_screenshot_and_describe: () => "Je prends une capture d'écran et je la partage avec vous ? Dites oui pour confirmer.",
  add_custom_app: (args) => `J'ajoute ${args?.name ?? "ça"} comme application que vous pouvez ouvrir ? Dites oui pour confirmer.`,
  computer_use_task: () =>
    "Pour cette tâche, j’enverrai des captures d’écran à une IA dans le cloud et je pourrai cliquer et taper sur votre écran. Je risque de cliquer ou taper au mauvais endroit. Vous pouvez appuyer à tout moment sur le bouton « Arrêter ». On y va ?",
};

const de: PromptMap = {
  close_app: (args) => `Soll ich ${args?.app ?? "das"} schließen? Sag ja, um zu bestätigen.`,
  read_clipboard: () => "Soll ich deine Zwischenablage mit mir teilen? Sag ja, um zu bestätigen.",
  take_screenshot_and_describe: () => "Soll ich einen Screenshot machen und mit dir teilen? Sag ja, um zu bestätigen.",
  add_custom_app: (args) => `Soll ich ${args?.name ?? "das"} als App hinzufügen, die du öffnen kannst? Sag ja, um zu bestätigen.`,
  computer_use_task: () =>
    "Für diese Aufgabe sende ich Screenshots an eine KI in der Cloud und kann auf deinem Bildschirm klicken und tippen. Dabei könnte ich an der falschen Stelle klicken oder tippen. Du kannst jederzeit auf „Stopp“ klicken. Soll ich loslegen?",
};

const it: PromptMap = {
  close_app: (args) => `Chiudo ${args?.app ?? "quello"}? Di' sì per confermare.`,
  read_clipboard: () => "Condivido gli appunti con te? Di' sì per confermare.",
  take_screenshot_and_describe: () => "Faccio uno screenshot e lo condivido con te? Di' sì per confermare.",
  add_custom_app: (args) => `Aggiungo ${args?.name ?? "quello"} come app che puoi aprire? Di' sì per confermare.`,
  computer_use_task: () =>
    "Per questa attività invierò screenshot a un’IA nel cloud e potrò cliccare e scrivere sul tuo schermo. Potrei cliccare o scrivere nel posto sbagliato. Puoi premere il pulsante «Ferma» in qualsiasi momento. Procedo?",
};

const pt: PromptMap = {
  close_app: (args) => `Fecho ${args?.app ?? "isso"}? Diga sim para confirmar.`,
  read_clipboard: () => "Posso compartilhar sua área de transferência comigo? Diga sim para confirmar.",
  take_screenshot_and_describe: () => "Tiro uma captura de tela e compartilho com você? Diga sim para confirmar.",
  add_custom_app: (args) => `Adiciono ${args?.name ?? "isso"} como um app que você pode abrir? Diga sim para confirmar.`,
  computer_use_task: () =>
    "Para esta tarefa, enviarei capturas de tela a uma IA na nuvem e poderei clicar e digitar na sua tela. Posso clicar ou digitar no lugar errado. Você pode usar o botão «Parar» a qualquer momento. Posso continuar?",
};

const th: PromptMap = {
  close_app: (args) => `ปิด ${args?.app ?? "แอปนั้น"} ไหม? พูดว่าใช่เพื่อยืนยัน`,
  read_clipboard: () => "ให้ฉันดูคลิปบอร์ดของคุณไหม? พูดว่าใช่เพื่อยืนยัน",
  take_screenshot_and_describe: () => "ให้ฉันจับภาพหน้าจอแล้วแชร์กับคุณไหม? พูดว่าใช่เพื่อยืนยัน",
  add_custom_app: (args) => `เพิ่ม ${args?.name ?? "แอปนั้น"} เป็นแอปที่คุณเปิดได้ไหม? พูดว่าใช่เพื่อยืนยัน`,
  computer_use_task: () =>
    "สำหรับงานนี้ ฉันจะส่งภาพหน้าจอให้ AI บนคลาวด์ และอาจคลิกและพิมพ์บนหน้าจอของคุณ ฉันอาจคลิกหรือพิมพ์ผิดที่ คุณกดปุ่มหยุดได้ตลอดเวลา ให้ทำเลยไหม?",
};

const BY_LANGUAGE: Record<LanguageCode, PromptMap> = { en: EN_PROMPTS, hi, es, fr, de, it, pt, th };

export function getConfirmationPrompt(language: string, toolName: string): PromptFn | undefined {
  const map = BY_LANGUAGE[language as LanguageCode] ?? EN_PROMPTS;
  return map[toolName] ?? EN_PROMPTS[toolName];
}
