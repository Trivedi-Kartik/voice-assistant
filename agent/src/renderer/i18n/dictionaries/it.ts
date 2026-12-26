import type { Dictionary } from "../types";

export const it: Dictionary = {
  app: {
    loading: "Caricamento…",
    whatCanIAsk: "Cosa posso chiedere?",
    settingsLink: "Impostazioni",
    micBlocked: "L'accesso al microfono è bloccato.",
    openMicSettings: "Apri le impostazioni del microfono di Windows",
    continuousSessionHint: "Sessione attiva — premi il tasto di scelta rapida per terminare",
  },
  orbLabels: {
    idle: "Premi Ctrl+Shift+Spazio per parlare",
    listening: "Ascolto…",
    thinking: "Sto pensando…",
    speaking: "Sto parlando…",
  },
  micButton: {
    startTalking: "Inizia a parlare",
    stopTalking: "Smetti di parlare",
  },
  statusIndicator: {
    idle: "Non connesso",
    connecting: "Connessione…",
    connected: "Connesso",
    reconnecting: "Riconnessione…",
    error: "Connessione persa",
    retryConnection: "Riprova a connetterti",
  },
  login: {
    subtitle: "Accedi per parlare con il tuo assistente.",
    logInTab: "Accedi",
    signUpTab: "Registrati",
    emailLabel: "Email",
    emailPlaceholder: "tu@esempio.com",
    passwordLabel: "Password",
    passwordPlaceholder: "Minimo 8 caratteri",
    wrongCredentials: "Email o password errati.",
    emailTaken: "Questa email è già registrata. Prova ad accedere.",
    checkDetails: "Controlla email e password (la password deve avere almeno 8 caratteri).",
    tooManyAttempts: "Troppi tentativi. Attendi qualche minuto e riprova.",
    genericError: "Qualcosa è andato storto — riprova.",
    connecting: "Connessione a Karvix. Può richiedere fino a un minuto.",
    unreachable: "Non riesco a raggiungere Karvix. Controlla la connessione a internet e riprova.",
    pleaseWait: "Attendi…",
    needAccount: "Non hai un account? ",
    alreadyHaveAccount: "Hai già un account? ",
  },
  consent: {
    heading: "Prima di iniziare",
    bullets: [
      "Karvix invia la tua voce al nostro server e a Groq per trascriverla. Salviamo le trascrizioni nella cronologia della chat. Evita di condividere dati privati.",
      "Karvix può aprire app, fare clic e digitare. Chiede conferma prima di azioni come la lettura degli appunti. Per aggiungere un’app, conferma e scegli il file. Il testo delle pagine su cui lavora viene inviato al modello di IA.",
      "Questa versione beta può fraintenderti o fare clic nel posto sbagliato. Segui le attività automatiche e premi Ferma se necessario.",
    ],
    accept: "Ho capito, continua",
    privacyPolicyLink: "Leggi la nostra Informativa sulla Privacy",
  },
  settings: {
    heading: "Impostazioni",
    languageTitle: "Lingua",
    languageHint:
      "Imposta la lingua in cui Karvix ascolta, parla e mostra questa app. Limitata alle lingue per cui il nostro modello IA è ufficialmente validato — un elenco più ampio rischierebbe di fraintendere silenziosamente quello che chiedi.",
    languageLabel: "Lingua",
    languageError: "Non è stato possibile salvare — riprova.",
    groqKeyTitle: "Chiave API Groq",
    groqKeyHint: "Facoltativo. La chiave Groq copre trascrizione, chat e pianificazione PC predefinita. Groq può applicare limiti e costi.",
    groqKeyLabel: "Chiave API",
    saving: "Salvataggio…",
    saveKey: "Salva chiave",
    groqKeySaved: "Chiave Groq salvata. Restano i limiti del fornitore.",
    groqKeyError: "Non è stato possibile salvare questa chiave — riprova.",
    chromeControlTitle: "Controllo di Chrome",
    chromeControlHint: "Permette a Karvix di controllare il tuo Chrome. Aggiunge un avviatore nella tua cartella personale così Chrome parte sempre pronto a essere controllato. Disattivalo per annullare.",
    chromeControlOn: "Consenti a Karvix di controllare Chrome",
    inputPermTitle: "Controllo di tastiera e mouse",
    inputPermHint: "Il computer chiede una sola volta se Karvix può scrivere e cliccare per te. Premi il pulsante e consenti nella finestra.",
    inputPermButton: "Consenti il controllo di tastiera e mouse",
    screenPermTitle: "Accesso allo schermo",
    screenPermHint: "Facoltativo. Se attivi l’accesso, Karvix ti chiede una conferma vocale prima di usare lo schermo per ogni nuova attività. Durante un’attività autorizzata può inviare più screenshot a un’IA nel cloud. Questa impostazione vale per tutti gli account Karvix su questo dispositivo finché non la disattivi in Impostazioni. Gli altri strumenti funzionano in modo indipendente.",
    permissionError: "Impossibile verificare l’accesso allo schermo. Riprova.",
    retryPermission: "Riprova",
    screenPermOn: "Consenti a Karvix di usare lo schermo",
    pcAgentTitle: "Agente PC di Karvix 2 (beta)",
    pcAgentHint: "Consente a Karvix di pianificare ed eseguire attività in più passaggi tra file, app e finestre. Attivo per impostazione predefinita; le attività sullo schermo che usi già continuano a funzionare.",
    pcAgentOn: "Attiva la beta",
    browserLinked: "Connesso al tuo browser. Karvix può aprire e leggere le pagine dove hai già effettuato l'accesso. Il testo delle pagine su cui lavora viene inviato al modello di IA.",
    browserNotLinked: "Per far usare a Karvix il tuo browser, aggiungi l'estensione: apri chrome://extensions, attiva la modalità sviluppatore, scegli Carica estensione non pacchettizzata e seleziona la cartella dell'estensione Karvix.",
    browserFolder: "Mostra la cartella dell'estensione",
    plannerTitle: "Modello per controllare il computer",
    plannerHint: "Facoltativo per Karvix 2 beta. Il fornitore riceve il contesto delle attività PC e può addebitare costi. Voce e chat restano su Groq. In caso di errore il fornitore non cambia.",
    plannerProviderLabel: "Fornitore",
    plannerModelLabel: "ID modello",
    plannerKeyLabel: "Chiave API",
    plannerSave: "Salva",
    plannerSaved: "Modello salvato. L’accesso sarà verificato alla prima attività.",
    plannerError: "Non è stato possibile salvare. Controlla i dati e riprova.",
    plannerReset: "Torna al predefinito di Karvix",
    plannerUsing: "In uso:",
    plannerDefault: "In uso il predefinito di Karvix.",
    myAppsTitle: "Le mie app",
    myAppsHint: 'Le app che hai aggiunto chiedendolo a Karvix (ad esempio "aggiungi Photoshop tra le app che posso aprire"). Solo su questo dispositivo.',
    remove: "Rimuovi",
    noneAddedYet: "Nessuna app aggiunta finora.",
    privacyPolicyLink: "Informativa sulla Privacy",
    close: "Chiudi",
  },
  help: {
    heading: "Cosa può fare Karvix?",
    introBeforeHotkey: "Premi ",
    introAfterHotkey: " da qualsiasi punto — non serve passare a questa finestra — di' cosa vuoi, poi premilo di nuovo per fermarti.",
    confirmsFirst: "Chiede prima conferma",
    footerHint:
      "Per ora solo su Windows. Gli screenshot vedono solo il monitor principale. I promemoria e i fatti memorizzati non si sincronizzano ancora tra i dispositivi.",
    close: "Chiudi",
    groups: [
      {
        title: "App",
        items: [
          {
            examples: ['"Apri Chrome"', '"Apri la fotocamera"', '"Apri Esplora file"'],
            description:
              "Apre un'app da un elenco fisso e sicuro — browser, editor, Office, app multimediali, app di chat e strumenti di sistema comuni.",
          },
          {
            examples: ['"Chiudi Chrome"', '"Chiudi Spotify"'],
            description: 'Forza la chiusura di un\'app in esecuzione da quell\'elenco — di\' "sì" al turno successivo per chiuderla davvero.',
            confirms: true,
          },
          {
            examples: ['"Aggiungi Photoshop tra le app che posso aprire"'],
            description:
              "Controlla prima le app installate (funziona anche per le app del Microsoft Store), oppure apre un selettore di file se non trova una corrispondenza chiara — non viene mai aggiunto nulla senza la tua conferma o la tua selezione. Le app dello Store possono essere aperte solo così, non chiuse. Gestisci le app aggiunte nelle Impostazioni.",
            confirms: true,
          },
        ],
      },
      {
        title: "Contenuti multimediali e promemoria",
        items: [
          {
            examples: ['"Metti in pausa la musica"', '"Alza il volume"', '"Salta questa canzone"'],
            description: "Controlla qualsiasi cosa sia in riproduzione, indipendentemente dall'app attiva.",
          },
          {
            examples: ['"Ricordami di chiamare la mamma tra 20 minuti"'],
            description:
              'Scatta come notifica desktop dopo quel tempo. Per ora solo ritardi relativi ("tra 20 minuti"), non orari precisi ("alle 18") — e serve che l\'app sia in esecuzione per attivarsi.',
          },
        ],
      },
      {
        title: "Web",
        items: [
          { examples: ['"Cerca la migliore pizza ad Ahmedabad"'], description: "Apre una ricerca web nel tuo browser predefinito." },
          { examples: ['"Apri example.com"'], description: "Apre un URL specifico nel tuo browser predefinito." },
        ],
      },
      {
        title: "Dati sensibili",
        items: [
          {
            examples: ['"Cosa c\'è sui miei appunti?"'],
            description: "Legge il testo attualmente negli appunti e lo condivide con l'assistente.",
            confirms: true,
          },
          {
            examples: ['"Cosa dice questo errore?"', '"Descrivi cosa c\'è sul mio schermo"'],
            description: "Fa uno screenshot del monitor principale e te lo descrive a voce — la cosa più sensibile a cui Karvix può accedere.",
            confirms: true,
          },
        ],
      },
      {
        title: "Memoria",
        items: [
          {
            examples: ['"Preferisco Chrome a Edge"', '"Vivo ad Ahmedabad"'],
            description:
              "Può ricordare qualcosa che dici come un fatto duraturo e tirarlo fuori più avanti — solo quando decide che ne vale chiaramente la pena, non con una scansione passiva della trascrizione.",
          },
        ],
      },
    ],
  },
  portal: {
    cards: [
      {
        title: "App",
        examples: '"Apri Chrome" · "Chiudi Spotify"',
        description: "Apre app da un elenco autorizzato. Chiuderne una o aggiungerne una nuova richiede prima la tua conferma.",
      },
      {
        title: "Contenuti multimediali e promemoria",
        examples: '"Metti in pausa la musica" · "Ricordamelo tra 20m"',
        description: "Controlli di riproduzione validi in tutto il sistema e notifiche desktop locali.",
      },
      {
        title: "Consapevole del contesto",
        examples: '"Descrivi il mio schermo"',
        description: "Legge i tuoi appunti o analizza il monitor principale — chiede prima conferma.",
      },
      {
        title: "Ricerca e memoria",
        examples: '"Cerca pizza" · "Mi piace Ubuntu"',
        description: "Apre ricerche web nel tuo browser e ricorda i fatti duraturi che gli dici.",
      },
    ],
  },
  automation: {
    heading: "Ci sto lavorando",
    starting: "Sto dando un'occhiata al tuo schermo…",
    stop: "Ferma",
  },
};
