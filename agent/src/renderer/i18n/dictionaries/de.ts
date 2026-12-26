import type { Dictionary } from "../types";

export const de: Dictionary = {
  app: {
    loading: "Lädt…",
    whatCanIAsk: "Was kann ich fragen?",
    settingsLink: "Einstellungen",
    micBlocked: "Der Mikrofonzugriff ist blockiert.",
    openMicSettings: "Windows-Mikrofoneinstellungen öffnen",
    continuousSessionHint: "Sitzung aktiv — Hotkey drücken zum Beenden",
  },
  orbLabels: {
    idle: "Drück Strg+Umschalt+Leertaste zum Sprechen",
    listening: "Hört zu…",
    thinking: "Denkt nach…",
    speaking: "Spricht…",
  },
  micButton: {
    startTalking: "Sprechen starten",
    stopTalking: "Sprechen beenden",
  },
  statusIndicator: {
    idle: "Nicht verbunden",
    connecting: "Verbindet…",
    connected: "Verbunden",
    reconnecting: "Verbindet erneut…",
    error: "Verbindung verloren",
    retryConnection: "Verbindung erneut versuchen",
  },
  login: {
    subtitle: "Melde dich an, um mit deinem Assistenten zu sprechen.",
    logInTab: "Anmelden",
    signUpTab: "Registrieren",
    emailLabel: "E-Mail",
    emailPlaceholder: "du@beispiel.de",
    passwordLabel: "Passwort",
    passwordPlaceholder: "Mind. 8 Zeichen",
    wrongCredentials: "E-Mail oder Passwort ist falsch.",
    emailTaken: "Diese E-Mail ist schon registriert. Versuchen Sie es mit Anmelden.",
    checkDetails: "Bitte prüfen Sie E-Mail und Passwort (das Passwort braucht mindestens 8 Zeichen).",
    tooManyAttempts: "Zu viele Versuche. Bitte warten Sie ein paar Minuten und versuchen Sie es erneut.",
    genericError: "Etwas ist schiefgelaufen — versuch es noch mal.",
    connecting: "Verbindung zu Karvix wird hergestellt. Das kann bis zu einer Minute dauern.",
    unreachable: "Karvix ist gerade nicht erreichbar. Prüfe deine Internetverbindung und versuch es noch mal.",
    pleaseWait: "Einen Moment…",
    needAccount: "Noch kein Konto? ",
    alreadyHaveAccount: "Schon ein Konto? ",
  },
  consent: {
    heading: "Bevor es losgeht",
    bullets: [
      "Karvix sendet Ihre Sprache zur Transkription an unseren Server und an Groq. Wir speichern die Transkripte in Ihrem Chatverlauf. Vermeiden Sie private Angaben.",
      "Karvix kann Apps öffnen, klicken und tippen. Vor Aktionen wie dem Lesen der Zwischenablage fragt Karvix nach Ihrer Zustimmung. Um eine App hinzuzufügen, bestätigen Sie und wählen Sie selbst die Programmdatei aus. Der Text der Seiten, auf denen es arbeitet, geht an das KI-Modell.",
      "Diese Betaversion kann Sie missverstehen oder falsch klicken. Behalten Sie automatisierte Aufgaben im Blick und drücken Sie bei Bedarf auf Stopp.",
    ],
    accept: "Verstanden, weiter",
    privacyPolicyLink: "Lies unsere Datenschutzerklärung",
  },
  settings: {
    heading: "Einstellungen",
    languageTitle: "Sprache",
    languageHint:
      "Legt fest, in welcher Sprache Karvix zuhört, spricht und diese App anzeigt. Beschränkt auf die Sprachen, für die unser KI-Modell offiziell validiert ist — eine größere Auswahl würde riskieren, dass Anfragen unbemerkt falsch verstanden werden.",
    languageLabel: "Sprache",
    languageError: "Konnte das nicht speichern — versuch es noch mal.",
    groqKeyTitle: "Groq-API-Schlüssel",
    groqKeyHint: "Optional. Dein Groq-Schlüssel gilt für Transkription, Chat und die standardmäßige PC-Planung. Groq kann Limits und Gebühren anwenden.",
    groqKeyLabel: "API-Schlüssel",
    saving: "Speichert…",
    saveKey: "Schlüssel speichern",
    groqKeySaved: "Groq-Schlüssel gespeichert. Anbieterlimits gelten weiterhin.",
    groqKeyError: "Konnte diesen Schlüssel nicht speichern — versuch es noch mal.",
    chromeControlTitle: "Chrome-Steuerung",
    chromeControlHint: "Erlaubt Karvix, Ihr Chrome zu steuern. Es legt einen Starter in Ihrem eigenen Ordner an, damit Chrome immer steuerbar startet. Ausschalten macht es rückgängig.",
    chromeControlOn: "Karvix darf Chrome steuern",
    inputPermTitle: "Tastatur- und Maussteuerung",
    inputPermHint: "Ihr Computer fragt einmal, ob Karvix für Sie tippen und klicken darf. Drücken Sie die Taste und erlauben Sie es im Dialog.",
    inputPermButton: "Tastatur- und Maussteuerung erlauben",
    screenPermTitle: "Bildschirmzugriff",
    screenPermHint: "Optional. Wenn der Zugriff aktiviert ist, bittet Karvix vor der Bildschirmnutzung bei jeder neuen Aufgabe um Ihre mündliche Zustimmung. Während einer genehmigten Aufgabe kann Karvix mehrere Bildschirmfotos an eine KI in der Cloud senden. Diese Einstellung gilt für alle Karvix-Konten auf diesem Gerät, bis Sie den Zugriff in den Einstellungen deaktivieren. Andere Werkzeuge funktionieren unabhängig davon.",
    permissionError: "Bildschirmzugriff konnte nicht überprüft werden. Versuchen Sie es erneut.",
    retryPermission: "Erneut versuchen",
    screenPermOn: "Karvix erlauben, meinen Bildschirm zu nutzen",
    pcAgentTitle: "Karvix 2 PC-Agent (Beta)",
    pcAgentHint: "Karvix kann mehrstufige Aufgaben über Dateien, Apps und Fenster planen und ausführen. Standardmäßig an; die Bildschirmaufgaben, die Sie schon nutzen, funktionieren weiter.",
    pcAgentOn: "Beta einschalten",
    browserLinked: "Mit deinem Browser verbunden. Karvix kann Seiten öffnen und lesen, auf denen du schon angemeldet bist. Der Text der Seiten, auf denen es arbeitet, geht an das KI-Modell.",
    browserNotLinked: "Damit Karvix deinen Browser benutzen kann, füge die Erweiterung hinzu: Öffne chrome://extensions, schalte den Entwicklermodus ein, wähle Entpackte Erweiterung laden und dann den Ordner der Karvix-Erweiterung.",
    browserFolder: "Ordner der Erweiterung anzeigen",
    plannerTitle: "Modell für die Computersteuerung",
    plannerHint: "Optional für Karvix 2 Beta. Dieser Anbieter erhält den Kontext der PC-Aufgabe und kann Gebühren berechnen. Sprache und Chat bleiben bei Groq. Bei Fehlern wechselt Karvix den Anbieter nicht.",
    plannerProviderLabel: "Anbieter",
    plannerModelLabel: "Modell-ID",
    plannerKeyLabel: "API-Schlüssel",
    plannerSave: "Speichern",
    plannerSaved: "Modell gespeichert. Der Zugriff wird bei der ersten Aufgabe geprüft.",
    plannerError: "Konnte nicht speichern. Prüfe die Angaben und versuch es noch mal.",
    plannerReset: "Wieder Karvix-Standard verwenden",
    plannerUsing: "Aktuell verwendet:",
    plannerDefault: "Aktuell wird der Karvix-Standard verwendet.",
    myAppsTitle: "Meine Apps",
    myAppsHint: 'Apps, die du Karvix hinzufügen lassen hast (z. B. "füge Photoshop als App hinzu, die ich öffnen kann"). Nur auf diesem Gerät.',
    remove: "Entfernen",
    noneAddedYet: "Noch keine hinzugefügt.",
    privacyPolicyLink: "Datenschutzerklärung",
    close: "Schließen",
  },
  help: {
    heading: "Was kann Karvix?",
    introBeforeHotkey: "Drück ",
    introAfterHotkey: " von überall — du musst nicht zu diesem Fenster wechseln — sag, was du möchtest, und drück sie noch mal, um zu stoppen.",
    confirmsFirst: "Fragt zuerst nach",
    footerHint:
      "Momentan nur unter Windows. Screenshots erfassen nur deinen Hauptmonitor. Erinnerungen und gemerkte Fakten werden noch nicht geräteübergreifend synchronisiert.",
    close: "Schließen",
    groups: [
      {
        title: "Apps",
        items: [
          {
            examples: ['"Öffne Chrome"', '"Öffne die Kamera"', '"Öffne den Explorer"'],
            description:
              "Startet eine App aus einer festen, sicheren Liste — Browser, Editoren, Office, Medien, Chat-Apps und gängige Systemwerkzeuge.",
          },
          {
            examples: ['"Schließe Chrome"', '"Schließe Spotify"'],
            description: 'Beendet eine laufende App aus dieser Liste zwangsweise — sag beim nächsten Mal "ja", um sie wirklich zu schließen.',
            confirms: true,
          },
          {
            examples: ['"Füge Photoshop als App hinzu, die ich öffnen kann"'],
            description:
              "Prüft zuerst deine installierten Apps (funktioniert auch für Microsoft-Store-Apps) oder öffnet eine Dateiauswahl, wenn keine eindeutige Übereinstimmung gefunden wird — nichts wird hinzugefügt, ohne dass du bestätigst oder auswählst. Store-Apps können nur so geöffnet, aber nicht geschlossen werden. Verwalte deine hinzugefügten Apps in den Einstellungen.",
            confirms: true,
          },
        ],
      },
      {
        title: "Medien & Erinnerungen",
        items: [
          {
            examples: ['"Pausier die Musik"', '"Mach lauter"', '"Überspring den Song"'],
            description: "Steuert, was gerade läuft, egal welche App gerade im Fokus ist.",
          },
          {
            examples: ['"Erinnere mich in 20 Minuten daran, Mama anzurufen"'],
            description:
              'Kommt nach dieser Zeit als Desktop-Benachrichtigung. Bisher nur relative Zeitangaben ("in 20 Minuten"), keine Uhrzeiten ("um 18 Uhr") — und die App muss dafür laufen.',
          },
        ],
      },
      {
        title: "Web",
        items: [
          { examples: ['"Suche nach der besten Pizza in Ahmedabad"'], description: "Öffnet eine Websuche in deinem Standardbrowser." },
          { examples: ['"Öffne example.com"'], description: "Öffnet eine bestimmte URL in deinem Standardbrowser." },
        ],
      },
      {
        title: "Datenschutzsensibel",
        items: [
          {
            examples: ['"Was ist in meiner Zwischenablage?"'],
            description: "Liest den aktuellen Text aus deiner Zwischenablage und teilt ihn mit dem Assistenten.",
            confirms: true,
          },
          {
            examples: ['"Was steht in dieser Fehlermeldung?"', '"Beschreib, was auf meinem Bildschirm ist"'],
            description: "Macht einen Screenshot deines Hauptmonitors und beschreibt ihn dir — das Sensibelste, worauf Karvix zugreifen kann.",
            confirms: true,
          },
        ],
      },
      {
        title: "Gedächtnis",
        items: [
          {
            examples: ['"Ich mag Chrome lieber als Edge"', '"Ich wohne in Ahmedabad"'],
            description:
              "Merkt sich möglicherweise etwas, das du sagst, als dauerhaften Fakt und bringt es später zur Sprache — nur wenn es das eindeutig für sinnvoll hält, nicht durch passives Mitschneiden.",
          },
        ],
      },
    ],
  },
  portal: {
    cards: [
      {
        title: "Apps",
        examples: '"Öffne Chrome" · "Schließe Spotify"',
        description: "Startet freigegebene Apps. Schließen oder Hinzufügen einer neuen App wird vorher bestätigt.",
      },
      {
        title: "Medien & Erinnerungen",
        examples: '"Pausier die Musik" · "Erinnere mich in 20 Min."',
        description: "Systemweite Wiedergabesteuerung und lokale Desktop-Benachrichtigungen.",
      },
      {
        title: "Kontextbewusst",
        examples: '"Beschreib meinen Bildschirm"',
        description: "Liest deine Zwischenablage oder analysiert deinen Hauptmonitor — fragt vorher um Bestätigung.",
      },
      {
        title: "Suche & Gedächtnis",
        examples: '"Suche nach Pizza" · "Ich mag Ubuntu"',
        description: "Öffnet Websuchen in deinem Browser und merkt sich dauerhafte Fakten, die du ihm erzählst.",
      },
    ],
  },
  automation: {
    heading: "Wird erledigt",
    starting: "Schaut sich deinen Bildschirm an…",
    stop: "Stopp",
  },
};
