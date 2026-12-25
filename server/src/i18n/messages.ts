import type { LanguageCode } from "./languages.js";

// Every server-authored string that gets spoken back to the user via TTS
// (see ws/session.ts) — kept deterministic/hand-authored, not LLM-generated,
// same reasoning as the confirmation classifier: these fire in error paths
// where "probably right most of the time" isn't good enough. Machine/LLM-
// translated for the 7 non-English languages — a reasonable starting point,
// not a substitute for a native speaker's review before this ships to real
// users (see docs/ARCHITECTURE.md "Multi-language support").
export interface Messages {
  openedInBrowser: string; // said instead of the model's reply: it cannot see a page it only opened
  openedCanRead: string; // same, when it opened in the window Karvix can read
  turnInProgress: string;
  dailyLimitReached: string;
  rateLimitedWithWait: (wait: string) => string;
  rateLimitedGeneric: string;
  sttUnclearError: string;
  sttEmptyError: string;
  leakedCallFallback: string;
  doneFallback: string;
  toolUseFailedRetry: string;
  turnFailedGeneric: string;
  factNotSaved: string;
  factSaved: string;
  factSaveFailed: string;
  deviceDisconnected: string;
  unverifiedReminder: string;
  taskSkipped: string;
  replyLost: string;
  approvedThenLost: string;
  fileCaseConflict: string;
  browserClosed: string;
  unverifiedWrite: string;
  approvalExpired: string;
  approvalDeclined: string;
  fileApprovalUnclear: string;
  appendReminderNotSet: string;
  waitingForConfirmation: string;
  pcTaskLimitReached: (cap: number) => string;
  systemLocationRefused: string;
  toolTimedOut: string;
  automationConfirmAction: (description: string) => string;
}

const en: Messages = {
  openedInBrowser: "I opened that in your browser. I can't read the page from here.",
  openedCanRead: "It's open. Ask me if you want me to read it.",
  turnInProgress: "Still working on your last request — one moment.",
  dailyLimitReached:
    "You've hit today's free limit. Add your own Groq API key in Settings for unlimited use, or try again after midnight UTC.",
  rateLimitedWithWait: (wait) => `Groq's usage limit is temporarily reached — try again in about ${wait}.`,
  rateLimitedGeneric: "Things are a bit busy right now — please try again in a few seconds.",
  sttUnclearError: "I didn't catch that clearly — could you try again?",
  sttEmptyError: "I didn't catch that — could you try again?",
  leakedCallFallback: "Sorry, something went wrong with that — can you try again?",
  doneFallback: "Done.",
  toolUseFailedRetry: "I had trouble with that — try asking one thing at a time.",
  turnFailedGeneric: "Something went wrong processing that — try again.",
  factNotSaved: "That didn't look like a fact I could save.",
  factSaved: "Got it, I'll remember that.",
  factSaveFailed: "Couldn't save that right now.",
  deviceDisconnected: "Device disconnected before finishing this action.",
  replyLost: "Some of that is done, but I can't say more right now. Please check before you ask for it again.",
  approvedThenLost: "Something you approved may already have been done, so please check before you ask for it again.",
  taskSkipped: "I didn't get to the rest. Shall I continue?",
  unverifiedReminder: "I couldn't confirm the reminder was saved. Please check before trying again.",
  fileCaseConflict: "A file with that name already exists with different capitalization. Check the exact file name before asking again.",
  browserClosed: "The browser tab is no longer available for that task. Check whether the last action took effect before trying again.",
  unverifiedWrite: "I couldn't verify the file change. Check the file before trying again.",
  approvalExpired: "That approval expired. Please ask me again if you still want to continue.",
  approvalDeclined: "Okay, I won't do that.",
  fileApprovalUnclear: "I couldn't understand the approval. Please ask for the file change again.",
  appendReminderNotSet: "I haven't set the reminder. Ask me again if you still want it.",
  waitingForConfirmation: "Waiting for the user's confirmation.",
  pcTaskLimitReached: (cap) => `You've used today's ${cap} free computer tasks. Add your own free Groq key in Settings to remove the limit, or try again tomorrow.`,
  systemLocationRefused: "I can't work with system folders like that. Tell me a file or folder in your own home folder and I'll help with it.",
  toolTimedOut: "Tool timed out",
  automationConfirmAction: (description) => `${description} — go ahead? Say yes to confirm.`,
};

const hi: Messages = {
  openedInBrowser: "मैंने इसे आपके ब्राउज़र में खोल दिया है। मैं यहाँ से वह पेज नहीं पढ़ सकता।",
  openedCanRead: "यह खुल गया है। अगर चाहें तो मुझसे इसे पढ़ने को कहें।",
  turnInProgress: "मैं अभी भी आपके पिछले अनुरोध पर काम कर रहा हूँ — एक पल रुकिए।",
  dailyLimitReached:
    "आपने आज की मुफ़्त सीमा पूरी कर ली है। असीमित उपयोग के लिए सेटिंग्स में अपनी खुद की Groq API key जोड़ें, या आधी रात (UTC) के बाद फिर से कोशिश करें।",
  rateLimitedWithWait: (wait) => `Groq की उपयोग सीमा अभी अस्थायी रूप से पूरी हो गई है — लगभग ${wait} में फिर से कोशिश करें।`,
  rateLimitedGeneric: "अभी थोड़ी व्यस्तता है — कृपया कुछ सेकंड में फिर से कोशिश करें।",
  sttUnclearError: "मैं ठीक से समझ नहीं पाया — क्या आप फिर से कोशिश कर सकते हैं?",
  sttEmptyError: "मैं कुछ सुन नहीं पाया — क्या आप फिर से बोल सकते हैं?",
  leakedCallFallback: "माफ़ कीजिए, उसमें कुछ गड़बड़ हो गई — क्या आप फिर से कोशिश कर सकते हैं?",
  doneFallback: "हो गया।",
  toolUseFailedRetry: "मुझे इसमें दिक्कत हुई — कृपया एक बार में एक ही चीज़ पूछें।",
  turnFailedGeneric: "उसे प्रोसेस करने में कुछ गड़बड़ हो गई — फिर से कोशिश करें।",
  factNotSaved: "यह मुझे कोई ऐसी बात नहीं लगी जिसे मैं सहेज सकूँ।",
  factSaved: "ठीक है, मैं इसे याद रखूँगा।",
  factSaveFailed: "अभी उसे सहेज नहीं पाया।",
  deviceDisconnected: "यह काम पूरा होने से पहले डिवाइस डिस्कनेक्ट हो गया।",
  replyLost: "इसमें से कुछ हो गया है, लेकिन अभी और नहीं बता सकता। दोबारा कहने से पहले कृपया जाँच लें।",
  approvedThenLost: "आपने जिसकी मंज़ूरी दी थी, वह शायद हो चुका है। दोबारा कहने से पहले कृपया जाँच लें।",
  taskSkipped: "बाकी काम अभी नहीं हुआ। क्या मैं आगे बढ़ूँ?",
  unverifiedReminder: "रिमाइंडर सहेजे जाने की पुष्टि नहीं हो सकी। दोबारा कोशिश करने से पहले जाँच लें।",
  fileCaseConflict: "इसी नाम की फ़ाइल अलग बड़े या छोटे अक्षरों में मौजूद है। फिर से कहने से पहले सही फ़ाइल नाम जाँचें।",
  browserClosed: "उस काम के लिए ब्राउज़र टैब अब उपलब्ध नहीं है। फिर से कोशिश करने से पहले जाँच लें कि पिछला काम हुआ या नहीं।",
  unverifiedWrite: "फ़ाइल में बदलाव की पुष्टि नहीं हो सकी। दोबारा कोशिश करने से पहले फ़ाइल जाँचें।",
  approvalExpired: "पुष्टि का समय खत्म हो गया है। अगर आप अभी भी आगे बढ़ना चाहते हैं, तो फिर से कहें।",
  approvalDeclined: "ठीक है, मैं यह नहीं करूँगा।",
  fileApprovalUnclear: "मुझे आपकी पुष्टि समझ नहीं आई। कृपया फ़ाइल में बदलाव का अनुरोध फिर से करें।",
  appendReminderNotSet: "मैंने रिमाइंडर सेट नहीं किया है। अगर आपको अब भी चाहिए तो मुझे फिर से कहें।",
  waitingForConfirmation: "उपयोगकर्ता की पुष्टि का इंतज़ार है।",
  pcTaskLimitReached: (cap) => `आज के ${cap} मुफ़्त कंप्यूटर कार्य पूरे हो गए। सीमा हटाने के लिए सेटिंग्स में अपनी मुफ़्त Groq key जोड़ें, या कल फिर कोशिश करें।`,
  systemLocationRefused: "मैं सिस्टम फ़ोल्डरों के साथ ऐसा काम नहीं कर सकता। अपने होम फ़ोल्डर की कोई फ़ाइल या फ़ोल्डर बताइए, मैं उसमें मदद करूँगा।",
  toolTimedOut: "टूल का समय समाप्त हो गया",
  automationConfirmAction: (description) => `${description} — आगे बढ़ूँ? पुष्टि के लिए हाँ कहें।`,
};

const es: Messages = {
  openedInBrowser: "Lo abrí en tu navegador. Desde aquí no puedo leer la página.",
  openedCanRead: "Ya está abierto. Si quieres que lo lea, pídemelo.",
  turnInProgress: "Todavía estoy trabajando en tu última solicitud — un momento.",
  dailyLimitReached:
    "Has alcanzado el límite gratuito de hoy. Añade tu propia clave de API de Groq en Configuración para uso ilimitado, o inténtalo de nuevo después de medianoche UTC.",
  rateLimitedWithWait: (wait) => `El límite de uso de Groq se ha alcanzado temporalmente — inténtalo de nuevo en unos ${wait}.`,
  rateLimitedGeneric: "Ahora mismo hay bastante actividad — inténtalo de nuevo en unos segundos.",
  sttUnclearError: "No entendí bien eso — ¿puedes intentarlo de nuevo?",
  sttEmptyError: "No escuché nada — ¿puedes intentarlo de nuevo?",
  leakedCallFallback: "Lo siento, algo salió mal con eso — ¿puedes intentarlo de nuevo?",
  doneFallback: "Listo.",
  toolUseFailedRetry: "Tuve problemas con eso — intenta pedir una cosa a la vez.",
  turnFailedGeneric: "Algo salió mal al procesar eso — inténtalo de nuevo.",
  factNotSaved: "Eso no parecía un dato que pudiera guardar.",
  factSaved: "Entendido, lo recordaré.",
  factSaveFailed: "No pude guardar eso ahora mismo.",
  deviceDisconnected: "El dispositivo se desconectó antes de terminar esta acción.",
  replyLost: "Una parte ya está hecha, pero ahora no puedo decirte más. Compruébalo antes de volver a pedirlo.",
  approvedThenLost: "Puede que algo que aprobaste ya se haya hecho. Compruébalo antes de volver a pedirlo.",
  taskSkipped: "No llegué a hacer el resto. ¿Continúo?",
  unverifiedReminder: "No pude confirmar que se guardó el recordatorio. Compruébalo antes de intentarlo de nuevo.",
  fileCaseConflict: "Ya existe un archivo con ese nombre y otras mayúsculas. Comprueba el nombre exacto antes de volver a pedirlo.",
  browserClosed: "La pestaña del navegador ya no está disponible para esa tarea. Comprueba si se realizó la última acción antes de volver a intentarlo.",
  unverifiedWrite: "No pude verificar el cambio. Revisa el archivo antes de volver a intentarlo.",
  approvalExpired: "La solicitud de confirmación ha caducado. Si quieres continuar, vuelve a pedírmelo.",
  approvalDeclined: "De acuerdo, no lo haré.",
  fileApprovalUnclear: "No entendí la confirmación. Vuelve a pedir el cambio en el archivo.",
  appendReminderNotSet: "No he programado el recordatorio. Pídemelo de nuevo si todavía lo quieres.",
  waitingForConfirmation: "Esperando la confirmación del usuario.",
  pcTaskLimitReached: (cap) => `Ya usaste las ${cap} tareas gratuitas de hoy en el ordenador. Añade tu propia clave gratuita de Groq en Ajustes para quitar el límite, o vuelve a intentarlo mañana.`,
  systemLocationRefused: "No puedo trabajar con carpetas del sistema así. Dime un archivo o carpeta de tu propia carpeta personal y te ayudaré con eso.",
  toolTimedOut: "La herramienta agotó el tiempo de espera",
  automationConfirmAction: (description) => `${description} — ¿adelante? Di sí para confirmar.`,
};

const fr: Messages = {
  openedInBrowser: "Je l'ai ouvert dans votre navigateur. Je ne peux pas lire la page d'ici.",
  openedCanRead: "C'est ouvert. Demandez-moi si vous voulez que je la lise.",
  turnInProgress: "Je travaille encore sur votre dernière demande — un instant.",
  dailyLimitReached:
    "Vous avez atteint la limite gratuite d'aujourd'hui. Ajoutez votre propre clé API Groq dans les paramètres pour un usage illimité, ou réessayez après minuit UTC.",
  rateLimitedWithWait: (wait) => `La limite d'utilisation de Groq est temporairement atteinte — réessayez dans environ ${wait}.`,
  rateLimitedGeneric: "C'est un peu chargé en ce moment — veuillez réessayer dans quelques secondes.",
  sttUnclearError: "Je n'ai pas bien compris — pouvez-vous réessayer ?",
  sttEmptyError: "Je n'ai rien entendu — pouvez-vous réessayer ?",
  leakedCallFallback: "Désolé, quelque chose s'est mal passé — pouvez-vous réessayer ?",
  doneFallback: "C'est fait.",
  toolUseFailedRetry: "J'ai eu du mal avec ça — essayez de demander une seule chose à la fois.",
  turnFailedGeneric: "Quelque chose s'est mal passé — réessayez.",
  factNotSaved: "Cela ne ressemblait pas à un fait que je pouvais enregistrer.",
  factSaved: "Compris, je m'en souviendrai.",
  factSaveFailed: "Je n'ai pas pu enregistrer cela pour le moment.",
  deviceDisconnected: "L'appareil s'est déconnecté avant la fin de cette action.",
  replyLost: "Une partie est faite, mais je ne peux pas en dire plus pour le moment. Vérifiez avant de le redemander.",
  approvedThenLost: "Une action que vous avez approuvée a peut-être déjà été faite. Vérifiez avant de la redemander.",
  taskSkipped: "Je n’ai pas fait le reste. Voulez-vous que je continue ?",
  unverifiedReminder: "Je n’ai pas pu confirmer l’enregistrement du rappel. Vérifiez avant de réessayer.",
  fileCaseConflict: "Un fichier de ce nom existe avec une casse différente. Vérifiez son nom exact avant de réessayer.",
  browserClosed: "L’onglet du navigateur n’est plus disponible pour cette tâche. Vérifiez si la dernière action a abouti avant de réessayer.",
  unverifiedWrite: "Je n’ai pas pu vérifier la modification. Vérifiez le fichier avant de réessayer.",
  approvalExpired: "La demande de confirmation a expiré. Si vous souhaitez continuer, redemandez-le-moi.",
  approvalDeclined: "D’accord, je ne le ferai pas.",
  fileApprovalUnclear: "Je n’ai pas compris votre confirmation. Veuillez redemander la modification du fichier.",
  appendReminderNotSet: "Je n’ai pas programmé le rappel. Redemandez-le-moi si vous le voulez toujours.",
  waitingForConfirmation: "En attente de la confirmation de l'utilisateur.",
  pcTaskLimitReached: (cap) => `Vous avez utilisé les ${cap} tâches gratuites d'aujourd'hui sur l'ordinateur. Ajoutez votre propre clé Groq gratuite dans les Réglages pour supprimer la limite, ou réessayez demain.`,
  systemLocationRefused: "Je ne peux pas travailler avec des dossiers système comme celui-là. Indiquez-moi un fichier ou un dossier de votre dossier personnel et je vous aiderai.",
  toolTimedOut: "L'outil a expiré",
  automationConfirmAction: (description) => `${description} — on y va ? Dites oui pour confirmer.`,
};

const de: Messages = {
  openedInBrowser: "Ich habe es in deinem Browser geöffnet. Von hier aus kann ich die Seite nicht lesen.",
  openedCanRead: "Die Seite ist offen. Sag Bescheid, wenn ich sie lesen soll.",
  turnInProgress: "Ich arbeite noch an deiner letzten Anfrage — einen Moment.",
  dailyLimitReached:
    "Du hast das heutige kostenlose Limit erreicht. Füge in den Einstellungen deinen eigenen Groq-API-Schlüssel hinzu, oder versuche es nach Mitternacht UTC erneut.",
  rateLimitedWithWait: (wait) => `Das Groq-Nutzungslimit ist vorübergehend erreicht — versuche es in etwa ${wait} erneut.`,
  rateLimitedGeneric: "Gerade ist es etwas voll — bitte versuche es in ein paar Sekunden erneut.",
  sttUnclearError: "Das habe ich nicht klar verstanden — kannst du es noch einmal versuchen?",
  sttEmptyError: "Ich habe nichts gehört — kannst du es noch einmal versuchen?",
  leakedCallFallback: "Entschuldigung, dabei ist etwas schiefgelaufen — kannst du es noch einmal versuchen?",
  doneFallback: "Erledigt.",
  toolUseFailedRetry: "Damit hatte ich Schwierigkeiten — bitte frage jeweils nur nach einer Sache.",
  turnFailedGeneric: "Bei der Verarbeitung ist etwas schiefgelaufen — versuche es erneut.",
  factNotSaved: "Das sah nicht wie eine Tatsache aus, die ich speichern konnte.",
  factSaved: "Verstanden, das merke ich mir.",
  factSaveFailed: "Das konnte ich gerade nicht speichern.",
  deviceDisconnected: "Das Gerät hat die Verbindung getrennt, bevor diese Aktion abgeschlossen war.",
  replyLost: "Ein Teil davon ist erledigt, aber ich kann gerade nicht mehr dazu sagen. Prüfe es, bevor du es noch einmal verlangst.",
  approvedThenLost: "Etwas, das du bestätigt hast, wurde vielleicht schon ausgeführt. Prüfe es, bevor du es noch einmal verlangst.",
  taskSkipped: "Den Rest habe ich noch nicht erledigt. Soll ich weitermachen?",
  unverifiedReminder: "Ich konnte das Speichern der Erinnerung nicht bestätigen. Prüfe es vor einem neuen Versuch.",
  fileCaseConflict: "Eine Datei mit diesem Namen hat eine andere Groß- und Kleinschreibung. Prüfe den genauen Namen vor einem neuen Versuch.",
  browserClosed: "Der Browser-Tab ist für diese Aufgabe nicht mehr verfügbar. Prüfe vor einem neuen Versuch, ob die letzte Aktion ausgeführt wurde.",
  unverifiedWrite: "Ich konnte die Änderung nicht bestätigen. Prüfe die Datei, bevor du es erneut versuchst.",
  approvalExpired: "Die Bestätigung ist abgelaufen. Wenn du fortfahren möchtest, frag mich bitte erneut.",
  approvalDeclined: "In Ordnung, das mache ich nicht.",
  fileApprovalUnclear: "Ich habe die Bestätigung nicht verstanden. Bitte fordere die Dateiänderung erneut an.",
  appendReminderNotSet: "Ich habe die Erinnerung nicht gesetzt. Sag es mir noch einmal, wenn du sie noch möchtest.",
  waitingForConfirmation: "Warte auf die Bestätigung des Nutzers.",
  pcTaskLimitReached: (cap) => `Du hast die ${cap} kostenlosen Computeraufgaben für heute aufgebraucht. Füge in den Einstellungen deinen eigenen kostenlosen Groq-Schlüssel hinzu, um das Limit aufzuheben, oder versuche es morgen erneut.`,
  systemLocationRefused: "Mit Systemordnern kann ich so nicht arbeiten. Nenn mir eine Datei oder einen Ordner in deinem eigenen Benutzerordner, dann helfe ich dir dabei.",
  toolTimedOut: "Zeitüberschreitung beim Tool",
  automationConfirmAction: (description) => `${description} — los geht's? Sag ja, um zu bestätigen.`,
};

const it: Messages = {
  openedInBrowser: "L'ho aperto nel tuo browser. Da qui non posso leggere la pagina.",
  openedCanRead: "È aperto. Chiedimelo se vuoi che lo legga.",
  turnInProgress: "Sto ancora lavorando alla tua ultima richiesta — un momento.",
  dailyLimitReached:
    "Hai raggiunto il limite gratuito di oggi. Aggiungi la tua chiave API Groq nelle Impostazioni per un uso illimitato, oppure riprova dopo mezzanotte UTC.",
  rateLimitedWithWait: (wait) => `Il limite di utilizzo di Groq è temporaneamente raggiunto — riprova tra circa ${wait}.`,
  rateLimitedGeneric: "In questo momento c'è un po' di traffico — riprova tra qualche secondo.",
  sttUnclearError: "Non ho capito bene — puoi riprovare?",
  sttEmptyError: "Non ho sentito nulla — puoi riprovare?",
  leakedCallFallback: "Mi dispiace, qualcosa è andato storto — puoi riprovare?",
  doneFallback: "Fatto.",
  toolUseFailedRetry: "Ho avuto difficoltà con questo — prova a chiedere una cosa alla volta.",
  turnFailedGeneric: "Qualcosa è andato storto durante l'elaborazione — riprova.",
  factNotSaved: "Non sembrava un fatto che potessi salvare.",
  factSaved: "Capito, me lo ricorderò.",
  factSaveFailed: "Non sono riuscito a salvarlo in questo momento.",
  deviceDisconnected: "Il dispositivo si è disconnesso prima che questa azione fosse completata.",
  replyLost: "Una parte è fatta, ma ora non posso dirti altro. Controlla prima di chiederlo di nuovo.",
  approvedThenLost: "Qualcosa che hai approvato potrebbe essere già stato fatto. Controlla prima di chiederlo di nuovo.",
  taskSkipped: "Non ho fatto il resto. Continuo?",
  unverifiedReminder: "Non ho potuto confermare il salvataggio del promemoria. Controlla prima di riprovare.",
  fileCaseConflict: "Esiste già un file con quel nome ma con maiuscole diverse. Controlla il nome esatto prima di riprovare.",
  browserClosed: "La scheda del browser non è più disponibile per questa attività. Controlla se l’ultima azione è andata a buon fine prima di riprovare.",
  unverifiedWrite: "Non ho potuto verificare la modifica. Controlla il file prima di riprovare.",
  approvalExpired: "La richiesta di conferma è scaduta. Se vuoi continuare, chiedimelo di nuovo.",
  approvalDeclined: "Va bene, non lo farò.",
  fileApprovalUnclear: "Non ho capito la conferma. Chiedi di nuovo la modifica del file.",
  appendReminderNotSet: "Non ho impostato il promemoria. Chiedimelo di nuovo se lo vuoi ancora.",
  waitingForConfirmation: "In attesa della conferma dell'utente.",
  pcTaskLimitReached: (cap) => `Hai usato le ${cap} attività gratuite di oggi sul computer. Aggiungi la tua chiave Groq gratuita nelle Impostazioni per rimuovere il limite, oppure riprova domani.`,
  systemLocationRefused: "Non posso lavorare con cartelle di sistema in questo modo. Dimmi un file o una cartella nella tua cartella personale e ti aiuterò.",
  toolTimedOut: "Lo strumento ha superato il tempo limite",
  automationConfirmAction: (description) => `${description} — procedo? Di' sì per confermare.`,
};

const pt: Messages = {
  openedInBrowser: "Abri no seu navegador. Daqui não consigo ler a página.",
  openedCanRead: "Está aberto. Peça se quiser que eu leia.",
  turnInProgress: "Ainda estou trabalhando no seu último pedido — um momento.",
  dailyLimitReached:
    "Você atingiu o limite gratuito de hoje. Adicione sua própria chave de API do Groq nas Configurações para uso ilimitado, ou tente novamente após a meia-noite UTC.",
  rateLimitedWithWait: (wait) => `O limite de uso do Groq foi atingido temporariamente — tente novamente em cerca de ${wait}.`,
  rateLimitedGeneric: "Está um pouco ocupado agora — tente novamente em alguns segundos.",
  sttUnclearError: "Não entendi bem isso — pode tentar de novo?",
  sttEmptyError: "Não ouvi nada — pode tentar de novo?",
  leakedCallFallback: "Desculpe, algo deu errado com isso — pode tentar de novo?",
  doneFallback: "Pronto.",
  toolUseFailedRetry: "Tive dificuldade com isso — tente pedir uma coisa de cada vez.",
  turnFailedGeneric: "Algo deu errado ao processar isso — tente novamente.",
  factNotSaved: "Isso não pareceu um fato que eu pudesse salvar.",
  factSaved: "Entendido, vou lembrar disso.",
  factSaveFailed: "Não consegui salvar isso agora.",
  deviceDisconnected: "O dispositivo desconectou antes de concluir esta ação.",
  replyLost: "Uma parte já foi feita, mas não consigo dizer mais agora. Confira antes de pedir de novo.",
  approvedThenLost: "Algo que você aprovou talvez já tenha sido feito. Confira antes de pedir de novo.",
  taskSkipped: "Não cheguei a fazer o resto. Continuo?",
  unverifiedReminder: "Não consegui confirmar que o lembrete foi salvo. Confira antes de tentar de novo.",
  fileCaseConflict: "Já existe um arquivo com esse nome e outra capitalização. Confira o nome exato antes de tentar de novo.",
  browserClosed: "A aba do navegador não está mais disponível para essa tarefa. Confira se a última ação foi concluída antes de tentar novamente.",
  unverifiedWrite: "Não consegui verificar a alteração. Confira o arquivo antes de tentar de novo.",
  approvalExpired: "O pedido de confirmação expirou. Se quiser continuar, peça de novo.",
  approvalDeclined: "Certo, não vou fazer isso.",
  fileApprovalUnclear: "Não entendi a confirmação. Peça a alteração do arquivo novamente.",
  appendReminderNotSet: "Não defini o lembrete. Peça novamente se ainda quiser.",
  waitingForConfirmation: "Aguardando a confirmação do usuário.",
  pcTaskLimitReached: (cap) => `Você usou as ${cap} tarefas gratuitas de hoje no computador. Adicione sua própria chave gratuita do Groq em Configurações para remover o limite, ou tente amanhã.`,
  systemLocationRefused: "Não posso trabalhar com pastas do sistema assim. Diga um arquivo ou pasta da sua pasta pessoal e eu ajudo com isso.",
  toolTimedOut: "A ferramenta expirou",
  automationConfirmAction: (description) => `${description} — posso continuar? Diga sim para confirmar.`,
};

const th: Messages = {
  openedInBrowser: "ฉันเปิดในเบราว์เซอร์ของคุณแล้ว แต่ฉันอ่านหน้านั้นจากตรงนี้ไม่ได้",
  openedCanRead: "เปิดแล้ว บอกฉันได้ถ้าอยากให้อ่านให้ฟัง",
  turnInProgress: "ฉันยังทำงานกับคำขอล่าสุดของคุณอยู่ — รอสักครู่นะ",
  dailyLimitReached:
    "คุณใช้โควตาฟรีของวันนี้หมดแล้ว เพิ่ม Groq API key ของคุณเองในหน้าตั้งค่าเพื่อใช้งานได้ไม่จำกัด หรือลองใหม่หลังเที่ยงคืน UTC",
  rateLimitedWithWait: (wait) => `ขีดจำกัดการใช้งานของ Groq ถึงชั่วคราวแล้ว — ลองใหม่อีกครั้งในอีกประมาณ ${wait}`,
  rateLimitedGeneric: "ตอนนี้มีคนใช้งานเยอะนิดหน่อย — โปรดลองใหม่อีกครั้งในอีกไม่กี่วินาที",
  sttUnclearError: "ฉันฟังไม่ค่อยชัด — ลองพูดอีกครั้งได้ไหม?",
  sttEmptyError: "ฉันไม่ได้ยินอะไรเลย — ลองพูดอีกครั้งได้ไหม?",
  leakedCallFallback: "ขอโทษที มีบางอย่างผิดพลาด — ลองอีกครั้งได้ไหม?",
  doneFallback: "เรียบร้อยแล้ว",
  toolUseFailedRetry: "ฉันติดปัญหากับเรื่องนี้ — ลองถามทีละเรื่องนะ",
  turnFailedGeneric: "มีบางอย่างผิดพลาดระหว่างประมวลผล — ลองใหม่อีกครั้ง",
  factNotSaved: "อันนี้ดูไม่เหมือนข้อมูลที่ฉันจะบันทึกได้",
  factSaved: "รับทราบ ฉันจะจำไว้",
  factSaveFailed: "ตอนนี้บันทึกไม่ได้",
  deviceDisconnected: "อุปกรณ์หลุดการเชื่อมต่อก่อนที่การทำงานนี้จะเสร็จสิ้น",
  replyLost: "บางส่วนทำเสร็จแล้ว แต่ตอนนี้บอกรายละเอียดเพิ่มไม่ได้ โปรดตรวจสอบก่อนสั่งซ้ำ",
  approvedThenLost: "สิ่งที่คุณอนุมัติอาจทำไปแล้ว โปรดตรวจสอบก่อนสั่งซ้ำ",
  taskSkipped: "ส่วนที่เหลือยังไม่ได้ทำ ให้ทำต่อไหม",
  unverifiedReminder: "ฉันยืนยันไม่ได้ว่าบันทึกการเตือนแล้ว โปรดตรวจสอบก่อนลองอีกครั้ง",
  fileCaseConflict: "มีไฟล์ชื่อนี้อยู่แล้วแต่ใช้ตัวพิมพ์ต่างกัน ตรวจสอบชื่อไฟล์ที่ตรงกันก่อนขออีกครั้ง",
  browserClosed: "ไม่สามารถใช้แท็บเบราว์เซอร์เดิมกับงานนี้ได้แล้ว ตรวจสอบว่าการดำเนินการล่าสุดสำเร็จหรือไม่ก่อนลองอีกครั้ง",
  unverifiedWrite: "ฉันยืนยันการเปลี่ยนแปลงไม่ได้ โปรดตรวจสอบไฟล์ก่อนลองอีกครั้ง",
  approvalExpired: "หมดเวลายืนยันแล้ว หากต้องการดำเนินการต่อ โปรดขออีกครั้ง",
  approvalDeclined: "ได้เลย ฉันจะไม่ทำสิ่งนั้น",
  fileApprovalUnclear: "ฉันไม่เข้าใจคำยืนยัน โปรดขอให้แก้ไขไฟล์อีกครั้ง",
  appendReminderNotSet: "ฉันยังไม่ได้ตั้งการเตือน หากยังต้องการ โปรดบอกฉันอีกครั้ง",
  waitingForConfirmation: "กำลังรอการยืนยันจากผู้ใช้",
  pcTaskLimitReached: (cap) => `คุณใช้งานคอมพิวเตอร์ฟรีครบ ${cap} ครั้งของวันนี้แล้ว เพิ่มคีย์ Groq ฟรีของคุณเองในการตั้งค่าเพื่อยกเลิกขีดจำกัด หรือลองใหม่พรุ่งนี้`,
  systemLocationRefused: "ฉันไม่สามารถทำงานกับโฟลเดอร์ของระบบแบบนี้ได้ บอกไฟล์หรือโฟลเดอร์ในโฟลเดอร์ส่วนตัวของคุณ แล้วฉันจะช่วยดู",
  toolTimedOut: "เครื่องมือหมดเวลา",
  automationConfirmAction: (description) => `${description} — ให้ทำเลยไหม? พูดว่าใช่เพื่อยืนยัน`,
};

const MESSAGES: Record<LanguageCode, Messages> = { en, hi, es, fr, de, it, pt, th };

export function getMessages(language: string): Messages {
  return MESSAGES[language as LanguageCode] ?? en;
}
