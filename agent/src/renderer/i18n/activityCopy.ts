const fields = [
  "title", "loading", "unavailable", "retry", "empty", "recovery",
  "completed", "partial", "blocked", "stopped", "unknown",
  "reportedSuccess", "reportedFailure", "noResult", "truncated", "answered",
] as const;

const copy: Record<string, readonly string[]> = {
  en: [
    "Activity", "Loading activity…", "Activity is unavailable.", "Retry", "No recorded activity yet.",
    "Check what changed before repeating an incomplete or uncertain request.",
    "Completed", "Partly completed", "Paused", "Stopped", "Outcome unknown",
    "Reported success", "Reported failure", "No result recorded", "More actions were recorded.", "Answered",
  ],
  hi: [
    "गतिविधि", "गतिविधि लोड हो रही है…", "गतिविधि अभी उपलब्ध नहीं है।", "फिर कोशिश करें", "अभी कोई गतिविधि दर्ज नहीं है।",
    "अधूरा या अनिश्चित अनुरोध दोहराने से पहले देखें कि क्या बदला।",
    "पूरा हुआ", "आंशिक रूप से पूरा", "रुका हुआ", "बंद किया गया", "नतीजा अज्ञात",
    "सफलता दर्ज", "विफलता दर्ज", "कोई नतीजा दर्ज नहीं", "और कार्रवाइयाँ दर्ज हैं।", "जवाब दिया गया",
  ],
  es: [
    "Actividad", "Cargando actividad…", "La actividad no está disponible.", "Reintentar", "Todavía no hay actividad registrada.",
    "Revisa qué cambió antes de repetir una solicitud incompleta o de resultado incierto.",
    "Completado", "Completado en parte", "En pausa", "Detenido", "Resultado desconocido",
    "Éxito registrado", "Fallo registrado", "Sin resultado", "Se registraron más acciones.", "Respondido",
  ],
  fr: [
    "Activité", "Chargement de l’activité…", "L’activité est indisponible.", "Réessayer", "Aucune activité enregistrée pour le moment.",
    "Vérifiez ce qui a changé avant de répéter une demande incomplète ou au résultat incertain.",
    "Terminé", "Partiellement terminé", "En pause", "Arrêté", "Résultat inconnu",
    "Réussite signalée", "Échec signalé", "Aucun résultat enregistré", "D’autres actions ont été enregistrées.", "Répondu",
  ],
  de: [
    "Aktivität", "Aktivität wird geladen…", "Die Aktivität ist nicht verfügbar.", "Erneut versuchen", "Noch keine Aktivität erfasst.",
    "Prüfe die Änderungen, bevor du eine unvollständige Anfrage oder eine Anfrage mit unklarem Ergebnis wiederholst.",
    "Abgeschlossen", "Teilweise abgeschlossen", "Pausiert", "Gestoppt", "Ergebnis unbekannt",
    "Erfolg gemeldet", "Fehler gemeldet", "Kein Ergebnis erfasst", "Weitere Aktionen wurden erfasst.", "Beantwortet",
  ],
  it: [
    "Attività", "Caricamento delle attività…", "Le attività non sono disponibili.", "Riprova", "Nessuna attività registrata.",
    "Controlla cosa è cambiato prima di ripetere una richiesta incompleta o con esito incerto.",
    "Completato", "Completato in parte", "In pausa", "Interrotto", "Esito sconosciuto",
    "Successo segnalato", "Errore segnalato", "Nessun esito registrato", "Sono state registrate altre azioni.", "Risposto",
  ],
  pt: [
    "Atividade", "Carregando atividade…", "A atividade está indisponível.", "Tentar novamente", "Nenhuma atividade registrada ainda.",
    "Confira o que mudou antes de repetir uma solicitação incompleta ou com resultado incerto.",
    "Concluído", "Concluído em parte", "Em pausa", "Interrompido", "Resultado desconhecido",
    "Sucesso relatado", "Falha relatada", "Nenhum resultado registrado", "Outras ações foram registradas.", "Respondido",
  ],
  th: [
    "กิจกรรม", "กำลังโหลดกิจกรรม…", "ไม่สามารถเปิดกิจกรรมได้", "ลองอีกครั้ง", "ยังไม่มีกิจกรรมที่บันทึกไว้",
    "ตรวจสอบสิ่งที่เปลี่ยนแปลงก่อนทำคำขอที่ไม่เสร็จหรือไม่ทราบผลอีกครั้ง",
    "เสร็จแล้ว", "เสร็จบางส่วน", "พักไว้", "หยุดแล้ว", "ไม่ทราบผล",
    "ระบบรายงานว่าสำเร็จ", "ระบบรายงานว่าล้มเหลว", "ไม่มีผลที่บันทึกไว้", "มีการบันทึกการดำเนินการเพิ่มเติม", "ตอบแล้ว",
  ],
};

export function activityCopy(language: string): Record<(typeof fields)[number], string> {
  const values = Object.hasOwn(copy, language) ? copy[language] : copy.en;
  return Object.fromEntries(fields.map((field, i) => [field, values[i]])) as Record<(typeof fields)[number], string>;
}

// Display names for recorded actions. Order matches `actionKeys`. Names come from the server's fixed
// allowlist; anything else arrives as "other", and an unrecognised key here also falls back to it.
const actionKeys = [
  "open_app", "close_app", "web_search", "open_url", "control_media", "set_reminder", "read_clipboard",
  "take_screenshot_and_describe", "add_custom_app", "remember_preference", "pc_task", "computer_use_task", "other",
] as const;

const actionLabels: Record<string, readonly string[]> = {
  en: ["Open app", "Close app", "Web search", "Open link", "Control media", "Set reminder", "Read clipboard",
    "Look at screen", "Add custom app", "Remember preference", "PC task", "Screen task", "Other action"],
  hi: ["ऐप खोलना", "ऐप बंद करना", "वेब खोज", "लिंक खोलना", "मीडिया नियंत्रण", "रिमाइंडर सेट करना", "क्लिपबोर्ड पढ़ना",
    "स्क्रीन देखना", "कस्टम ऐप जोड़ना", "पसंद याद रखना", "पीसी कार्य", "स्क्रीन कार्य", "अन्य कार्रवाई"],
  es: ["Abrir aplicación", "Cerrar aplicación", "Búsqueda web", "Abrir enlace", "Controlar multimedia", "Crear recordatorio",
    "Leer portapapeles", "Mirar la pantalla", "Añadir aplicación personalizada", "Recordar preferencia", "Tarea en el PC",
    "Tarea en pantalla", "Otra acción"],
  fr: ["Ouvrir une application", "Fermer une application", "Recherche web", "Ouvrir un lien", "Contrôler les médias",
    "Créer un rappel", "Lire le presse-papiers", "Regarder l’écran", "Ajouter une application personnalisée",
    "Mémoriser une préférence", "Tâche sur le PC", "Tâche à l’écran", "Autre action"],
  de: ["App öffnen", "App schließen", "Websuche", "Link öffnen", "Medien steuern", "Erinnerung erstellen",
    "Zwischenablage lesen", "Bildschirm ansehen", "Eigene App hinzufügen", "Vorliebe merken", "PC-Aufgabe",
    "Bildschirmaufgabe", "Andere Aktion"],
  it: ["Apri app", "Chiudi app", "Ricerca web", "Apri link", "Controlla i contenuti multimediali", "Imposta promemoria",
    "Leggi gli appunti", "Guarda lo schermo", "Aggiungi app personalizzata", "Ricorda preferenza", "Attività sul PC",
    "Attività sullo schermo", "Altra azione"],
  pt: ["Abrir app", "Fechar app", "Pesquisa na web", "Abrir link", "Controlar mídia", "Criar lembrete",
    "Ler a área de transferência", "Olhar a tela", "Adicionar app personalizado", "Lembrar preferência", "Tarefa no PC",
    "Tarefa na tela", "Outra ação"],
  th: ["เปิดแอป", "ปิดแอป", "ค้นหาเว็บ", "เปิดลิงก์", "ควบคุมสื่อ", "ตั้งการแจ้งเตือน", "อ่านคลิปบอร์ด",
    "ดูหน้าจอ", "เพิ่มแอปที่กำหนดเอง", "จำความชอบ", "งานบนคอมพิวเตอร์", "งานบนหน้าจอ", "การดำเนินการอื่น"],
};

export function activityActionLabel(language: string, name: string): string {
  const labels = Object.hasOwn(actionLabels, language) ? actionLabels[language] : actionLabels.en;
  const index = actionKeys.indexOf(name as (typeof actionKeys)[number]);
  return labels[index === -1 ? actionKeys.length - 1 : index];
}
