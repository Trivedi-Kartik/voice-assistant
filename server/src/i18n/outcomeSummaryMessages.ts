import type { LanguageCode } from "./languages.js";

// Fixed sentences for the deterministic end-of-turn summary (summary/outcomeSummary.ts). Only these templates and a
// sanitised file name are ever spoken: no model text, no tool text. Machine-translated like messages.ts; a native
// speaker should review them before wide release.
export interface OutcomeSummaryMessages {
  noteVerified: (target?: string) => string;
  noteUncertain: (target?: string) => string;
  noteFailed: (target?: string) => string;
  reminderVerified: () => string;
  reminderUncertain: () => string;
  reminderFailed: () => string;
  noteAlready: (target?: string) => string;
  reminderAlready: () => string;
}

export const OUTCOME_SUMMARY_MESSAGES: Record<LanguageCode, OutcomeSummaryMessages> = {
  en: {
    noteVerified: t => (t ? `Saved the note ${t}.` : "Saved the note."),
    noteUncertain: t => (t ? `I could not confirm the note ${t} was saved. Please check the file before trying again.` : "I could not confirm the note was saved. Please check the file before trying again."),
    noteFailed: () => "The note was not saved.",
    reminderVerified: () => "The reminder is set and confirmed.",
    reminderUncertain: () => "I could not confirm the reminder was saved. Please check before trying again.",
    reminderFailed: () => "The reminder was not saved.",
    noteAlready: t => (t ? `The note ${t} was already there, so I did not add it again.` : "The note was already there, so I did not add it again."),
    reminderAlready: () => "That reminder was already set, so I did not add it again.",
  },
  hi: {
    noteVerified: t => (t ? `नोट ${t} सहेज लिया गया।` : "नोट सहेज लिया गया।"),
    noteUncertain: t => (t ? `मैं पुष्टि नहीं कर सका कि नोट ${t} सहेजा गया। दोबारा कोशिश से पहले फ़ाइल जाँच लें।` : "मैं पुष्टि नहीं कर सका कि नोट सहेजा गया। दोबारा कोशिश से पहले फ़ाइल जाँच लें।"),
    noteFailed: () => "नोट सहेजा नहीं गया।",
    reminderVerified: () => "रिमाइंडर सेट हो गया और उसकी पुष्टि हो गई।",
    reminderUncertain: () => "मैं पुष्टि नहीं कर सका कि रिमाइंडर सहेजा गया। दोबारा कोशिश से पहले जाँच लें।",
    reminderFailed: () => "रिमाइंडर सहेजा नहीं गया।",
    noteAlready: t => (t ? `नोट ${t} पहले से मौजूद था, इसलिए मैंने उसे दोबारा नहीं जोड़ा।` : "नोट पहले से मौजूद था, इसलिए मैंने उसे दोबारा नहीं जोड़ा।"),
    reminderAlready: () => "वह रिमाइंडर पहले से सेट था, इसलिए मैंने उसे दोबारा नहीं जोड़ा।",
  },
  es: {
    noteVerified: t => (t ? `Guardé la nota ${t}.` : "Guardé la nota."),
    noteUncertain: t => (t ? `No pude confirmar que la nota ${t} se guardó. Revisa el archivo antes de intentarlo de nuevo.` : "No pude confirmar que la nota se guardó. Revisa el archivo antes de intentarlo de nuevo."),
    noteFailed: () => "La nota no se guardó.",
    reminderVerified: () => "El recordatorio está programado y confirmado.",
    reminderUncertain: () => "No pude confirmar que el recordatorio se guardó. Compruébalo antes de intentarlo de nuevo.",
    reminderFailed: () => "El recordatorio no se guardó.",
    noteAlready: t => (t ? `La nota ${t} ya estaba, así que no la añadí de nuevo.` : "La nota ya estaba, así que no la añadí de nuevo."),
    reminderAlready: () => "Ese recordatorio ya estaba creado, así que no lo añadí de nuevo.",
  },
  fr: {
    noteVerified: t => (t ? `La note ${t} est enregistrée.` : "La note est enregistrée."),
    noteUncertain: t => (t ? `Je n’ai pas pu confirmer que la note ${t} est enregistrée. Vérifiez le fichier avant de réessayer.` : "Je n’ai pas pu confirmer que la note est enregistrée. Vérifiez le fichier avant de réessayer."),
    noteFailed: () => "La note n’a pas été enregistrée.",
    reminderVerified: () => "Le rappel est programmé et confirmé.",
    reminderUncertain: () => "Je n’ai pas pu confirmer que le rappel est enregistré. Vérifiez avant de réessayer.",
    reminderFailed: () => "Le rappel n’a pas été enregistré.",
    noteAlready: t => (t ? `La note ${t} y était déjà, donc je ne l'ai pas ajoutée de nouveau.` : "La note y était déjà, donc je ne l'ai pas ajoutée de nouveau."),
    reminderAlready: () => "Ce rappel existait déjà, donc je ne l'ai pas ajouté de nouveau.",
  },
  de: {
    noteVerified: t => (t ? `Die Notiz ${t} ist gespeichert.` : "Die Notiz ist gespeichert."),
    noteUncertain: t => (t ? `Ich konnte nicht bestätigen, dass die Notiz ${t} gespeichert wurde. Prüfe die Datei, bevor du es erneut versuchst.` : "Ich konnte nicht bestätigen, dass die Notiz gespeichert wurde. Prüfe die Datei, bevor du es erneut versuchst."),
    noteFailed: () => "Die Notiz wurde nicht gespeichert.",
    reminderVerified: () => "Die Erinnerung ist eingerichtet und bestätigt.",
    reminderUncertain: () => "Ich konnte nicht bestätigen, dass die Erinnerung gespeichert wurde. Prüfe das, bevor du es erneut versuchst.",
    reminderFailed: () => "Die Erinnerung wurde nicht gespeichert.",
    noteAlready: t => (t ? `Die Notiz ${t} war schon vorhanden, deshalb habe ich sie nicht noch einmal hinzugefügt.` : "Die Notiz war schon vorhanden, deshalb habe ich sie nicht noch einmal hinzugefügt."),
    reminderAlready: () => "Diese Erinnerung war schon gesetzt, deshalb habe ich sie nicht noch einmal hinzugefügt.",
  },
  it: {
    noteVerified: t => (t ? `Ho salvato la nota ${t}.` : "Ho salvato la nota."),
    noteUncertain: t => (t ? `Non sono riuscito a confermare che la nota ${t} sia stata salvata. Controlla il file prima di riprovare.` : "Non sono riuscito a confermare che la nota sia stata salvata. Controlla il file prima di riprovare."),
    noteFailed: () => "La nota non è stata salvata.",
    reminderVerified: () => "Il promemoria è impostato e confermato.",
    reminderUncertain: () => "Non sono riuscito a confermare che il promemoria sia stato salvato. Controlla prima di riprovare.",
    reminderFailed: () => "Il promemoria non è stato salvato.",
    noteAlready: t => (t ? `La nota ${t} c'era già, quindi non l'ho aggiunta di nuovo.` : "La nota c'era già, quindi non l'ho aggiunta di nuovo."),
    reminderAlready: () => "Quel promemoria era già impostato, quindi non l'ho aggiunto di nuovo.",
  },
  pt: {
    noteVerified: t => (t ? `Salvei a nota ${t}.` : "Salvei a nota."),
    noteUncertain: t => (t ? `Não consegui confirmar que a nota ${t} foi salva. Verifique o arquivo antes de tentar de novo.` : "Não consegui confirmar que a nota foi salva. Verifique o arquivo antes de tentar de novo."),
    noteFailed: () => "A nota não foi salva.",
    reminderVerified: () => "O lembrete está definido e confirmado.",
    reminderUncertain: () => "Não consegui confirmar que o lembrete foi salvo. Verifique antes de tentar de novo.",
    reminderFailed: () => "O lembrete não foi salvo.",
    noteAlready: t => (t ? `A nota ${t} já estava lá, então não a adicionei de novo.` : "A nota já estava lá, então não a adicionei de novo."),
    reminderAlready: () => "Esse lembrete já estava definido, então não o adicionei de novo.",
  },
  th: {
    noteVerified: t => (t ? `บันทึกโน้ต ${t} แล้ว` : "บันทึกโน้ตแล้ว"),
    noteUncertain: t => (t ? `ฉันยืนยันไม่ได้ว่าบันทึกโน้ต ${t} สำเร็จ โปรดตรวจสอบไฟล์ก่อนลองอีกครั้ง` : "ฉันยืนยันไม่ได้ว่าบันทึกโน้ตสำเร็จ โปรดตรวจสอบไฟล์ก่อนลองอีกครั้ง"),
    noteFailed: () => "ยังไม่ได้บันทึกโน้ต",
    reminderVerified: () => "ตั้งการเตือนและยืนยันแล้ว",
    reminderUncertain: () => "ฉันยืนยันไม่ได้ว่าบันทึกการเตือนสำเร็จ โปรดตรวจสอบก่อนลองอีกครั้ง",
    reminderFailed: () => "ยังไม่ได้บันทึกการเตือน",
    noteAlready: t => (t ? `บันทึก ${t} มีอยู่แล้ว ฉันจึงไม่ได้เพิ่มซ้ำ` : "บันทึกนี้มีอยู่แล้ว ฉันจึงไม่ได้เพิ่มซ้ำ"),
    reminderAlready: () => "การเตือนนี้ตั้งไว้แล้ว ฉันจึงไม่ได้ตั้งซ้ำ",
  },
};
