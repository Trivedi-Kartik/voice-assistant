import { describe, expect, it } from "vitest";
import { getConfirmationPrompt } from "./confirmationPrompts.js";
import { SUPPORTED_LANGUAGES, type LanguageCode } from "./languages.js";

const disclosures: Record<LanguageCode, RegExp[]> = {
  en: [/For this task.*send screenshots to cloud AI/, /click or type in the wrong place/, /Use the Stop button at any time/, /Go ahead\?$/],
  hi: [/इस काम के लिए.*स्क्रीनशॉट क्लाउड AI को/, /गलत जगह क्लिक या टाइप/, /किसी भी समय «रोकें» बटन/, /आगे बढ़ूँ\?$/],
  es: [/Para esta tarea.*enviaré capturas de pantalla a una IA en la nube/, /hacer clic o escribir en el lugar equivocado/, /botón «Detener» en cualquier momento/, /¿Adelante\?$/],
  fr: [/Pour cette tâche.*enverrai des captures d’écran à une IA dans le cloud/, /cliquer ou taper au mauvais endroit/, /à tout moment sur le bouton « Arrêter »/, /On y va \?$/],
  de: [/Für diese Aufgabe.*Screenshots an eine KI in der Cloud/, /an der falschen Stelle klicken oder tippen/, /jederzeit auf „Stopp“ klicken/, /Soll ich loslegen\?$/],
  it: [/Per questa attività.*invierò screenshot a un’IA nel cloud/, /cliccare o scrivere nel posto sbagliato/, /pulsante «Ferma» in qualsiasi momento/, /Procedo\?$/],
  pt: [/Para esta tarefa.*enviarei capturas de tela a uma IA na nuvem/, /clicar ou digitar no lugar errado/, /botão «Parar» a qualquer momento/, /Posso continuar\?$/],
  th: [/สำหรับงานนี้.*ส่งภาพหน้าจอให้ AI บนคลาวด์/, /คลิกหรือพิมพ์ผิดที่/, /กดปุ่มหยุดได้ตลอดเวลา/, /ให้ทำเลยไหม\?$/],
};

describe("legacy computer task confirmation", () => {
  it.each(SUPPORTED_LANGUAGES)("describes screen sharing, input risks and Stop in %s", language => {
    const prompt = getConfirmationPrompt(language, "computer_use_task")?.({ goal: "Synthetic request" });
    expect(prompt).toBeDefined();
    for (const disclosure of disclosures[language]) {
      expect(prompt).toMatch(disclosure);
    }
  });
});
