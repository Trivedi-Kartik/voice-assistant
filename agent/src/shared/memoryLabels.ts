type LanguageCode = "en" | "hi" | "fr" | "es" | "it" | "pt" | "de" | "th";

const labels: Record<LanguageCode, {
  title: string;
  view: string;
  more: string;
  hide: string;
  forget: string;
  confirm: string;
  cancel: string;
  empty: string;
  hint: string;
  warning: string;
  error: string;
}> = {
  en: {
    title: 'Saved memories', view: 'View memories', more: 'Load more', hide: 'Hide', forget: 'Forget',
    confirm: 'Forget permanently', cancel: 'Cancel', empty: 'No saved memories.',
    hint: 'Karvix uses saved preferences to personalize replies.',
    warning: 'Forget this memory? This cannot be undone. Existing chats will keep their text.',
    error: 'Couldn’t update memories. Please reload the list.',
  },
  hi: {
    title: 'सहेजी गई यादें', view: 'यादें देखें', more: 'और लोड करें', hide: 'छिपाएँ', forget: 'भूल जाएँ',
    confirm: 'हमेशा के लिए भूलें', cancel: 'रद्द करें', empty: 'कोई यादें सहेजी नहीं गई हैं।',
    hint: 'Karvix जवाबों को आपके अनुसार बनाने के लिए आपकी पसंद याद रखता है।',
    warning: 'इस याद को भूलें? इसे वापस नहीं लाया जा सकता। पुरानी चैट का टेक्स्ट बना रहेगा।',
    error: 'यादें अपडेट नहीं हो सकीं। कृपया सूची फिर से लोड करें।',
  },
  fr: {
    title: 'Souvenirs enregistrés', view: 'Voir les souvenirs', more: 'Charger plus', hide: 'Masquer', forget: 'Oublier',
    confirm: 'Oublier définitivement', cancel: 'Annuler', empty: 'Aucun souvenir enregistré.',
    hint: 'Karvix utilise vos préférences enregistrées pour personnaliser ses réponses.',
    warning: 'Oublier ce souvenir ? Cette action est irréversible. Le texte des discussions passées restera.',
    error: 'Impossible de modifier les souvenirs. Rechargez la liste.',
  },
  es: {
    title: 'Recuerdos guardados', view: 'Ver recuerdos', more: 'Cargar más', hide: 'Ocultar', forget: 'Olvidar',
    confirm: 'Olvidar para siempre', cancel: 'Cancelar', empty: 'No hay recuerdos guardados.',
    hint: 'Karvix usa tus preferencias guardadas para personalizar las respuestas.',
    warning: '¿Olvidar este recuerdo? No se puede deshacer. El texto de los chats anteriores se conservará.',
    error: 'No se pudieron actualizar los recuerdos. Vuelve a cargar la lista.',
  },
  it: {
    title: 'Ricordi salvati', view: 'Visualizza ricordi', more: 'Carica altri', hide: 'Nascondi', forget: 'Dimentica',
    confirm: 'Dimentica per sempre', cancel: 'Annulla', empty: 'Nessun ricordo salvato.',
    hint: 'Karvix usa le preferenze salvate per personalizzare le risposte.',
    warning: 'Dimenticare questo ricordo? Non si può annullare. Il testo delle chat esistenti resterà.',
    error: 'Impossibile aggiornare i ricordi. Ricarica l’elenco.',
  },
  pt: {
    title: 'Memórias salvas', view: 'Ver memórias', more: 'Carregar mais', hide: 'Ocultar', forget: 'Esquecer',
    confirm: 'Esquecer permanentemente', cancel: 'Cancelar', empty: 'Nenhuma memória salva.',
    hint: 'Karvix usa suas preferências salvas para personalizar as respostas.',
    warning: 'Esquecer esta memória? Isso não pode ser desfeito. O texto das conversas existentes será mantido.',
    error: 'Não foi possível atualizar as memórias. Recarregue a lista.',
  },
  de: {
    title: 'Gespeicherte Erinnerungen', view: 'Erinnerungen ansehen', more: 'Mehr laden', hide: 'Ausblenden', forget: 'Vergessen',
    confirm: 'Endgültig vergessen', cancel: 'Abbrechen', empty: 'Keine Erinnerungen gespeichert.',
    hint: 'Karvix nutzt gespeicherte Vorlieben, um Antworten anzupassen.',
    warning: 'Diese Erinnerung vergessen? Das lässt sich nicht rückgängig machen. Bestehende Chats bleiben erhalten.',
    error: 'Erinnerungen konnten nicht aktualisiert werden. Bitte lade die Liste neu.',
  },
  th: {
    title: 'ความทรงจำที่บันทึกไว้', view: 'ดูความทรงจำ', more: 'โหลดเพิ่ม', hide: 'ซ่อน', forget: 'ลืม',
    confirm: 'ลบความทรงจำถาวร', cancel: 'ยกเลิก', empty: 'ไม่มีความทรงจำที่บันทึกไว้',
    hint: 'Karvix ใช้การตั้งค่าที่บันทึกไว้เพื่อปรับคำตอบให้เหมาะกับคุณ',
    warning: 'ลืมความทรงจำนี้ไหม? การดำเนินการนี้ย้อนกลับไม่ได้ ข้อความในแชทเดิมจะยังคงอยู่',
    error: 'อัปเดตความทรงจำไม่ได้ โปรดโหลดรายการอีกครั้ง',
  },
};

export function memoryLabels(language: string) {
  return Object.prototype.hasOwnProperty.call(labels, language)
    ? labels[language as LanguageCode]
    : labels.en;
}
