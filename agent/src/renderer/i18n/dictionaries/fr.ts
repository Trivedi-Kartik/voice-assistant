import type { Dictionary } from "../types";

export const fr: Dictionary = {
  app: {
    loading: "Chargement…",
    whatCanIAsk: "Qu'est-ce que je peux demander ?",
    settingsLink: "Paramètres",
    micBlocked: "L'accès au micro est bloqué.",
    openMicSettings: "Ouvrir les paramètres micro de Windows",
    continuousSessionHint: "Session active — appuie sur le raccourci pour terminer",
  },
  orbLabels: {
    idle: "Appuie sur Ctrl+Shift+Espace pour parler",
    listening: "Écoute…",
    thinking: "Réflexion…",
    speaking: "Je parle…",
  },
  micButton: {
    startTalking: "Commencer à parler",
    stopTalking: "Arrêter de parler",
  },
  statusIndicator: {
    idle: "Non connecté",
    connecting: "Connexion…",
    connected: "Connecté",
    reconnecting: "Reconnexion…",
    error: "Connexion perdue",
    retryConnection: "Réessayer la connexion",
  },
  login: {
    subtitle: "Connecte-toi pour parler à ton assistant.",
    logInTab: "Connexion",
    signUpTab: "Inscription",
    emailLabel: "E-mail",
    emailPlaceholder: "toi@exemple.com",
    passwordLabel: "Mot de passe",
    passwordPlaceholder: "8 caractères minimum",
    wrongCredentials: "E-mail ou mot de passe incorrect.",
    emailTaken: "Cette adresse e-mail est déjà inscrite. Essayez de vous connecter.",
    checkDetails: "Vérifiez l'e-mail et le mot de passe (au moins 8 caractères pour le mot de passe).",
    tooManyAttempts: "Trop de tentatives. Patientez quelques minutes puis réessayez.",
    genericError: "Une erreur s'est produite — réessaie.",
    connecting: "Connexion à Karvix. Cela peut prendre jusqu’à une minute.",
    unreachable: "Impossible de joindre Karvix pour le moment. Vérifiez votre connexion internet et réessayez.",
    pleaseWait: "Patiente…",
    needAccount: "Besoin d'un compte ? ",
    alreadyHaveAccount: "Tu as déjà un compte ? ",
  },
  consent: {
    heading: "Avant de commencer",
    bullets: [
      "Karvix envoie votre voix à notre serveur et à Groq pour la transcrire. Nous conservons les transcriptions dans votre historique de conversation. Évitez de divulguer des données privées.",
      "Karvix peut ouvrir des applications, cliquer et saisir du texte. Il demande votre accord avant certaines actions, comme la lecture du presse-papiers. Pour ajouter une application, confirmez et choisissez son fichier. Le texte des pages sur lesquelles il travaille est envoyé au modèle d'IA.",
      "Cette version bêta peut mal vous comprendre ou cliquer au mauvais endroit. Surveillez les tâches automatiques et cliquez sur Arrêter si nécessaire.",
    ],
    accept: "J'ai compris, continuer",
    privacyPolicyLink: "Lire notre politique de confidentialité",
  },
  settings: {
    heading: "Paramètres",
    languageTitle: "Langue",
    languageHint:
      "Définit la langue dans laquelle Karvix t'écoute, te parle et affiche cette appli. Limité aux langues sur lesquelles notre modèle d'IA est officiellement validé — une liste plus large risquerait de mal comprendre silencieusement ce que tu demandes.",
    languageLabel: "Langue",
    languageError: "Impossible d'enregistrer — réessaie.",
    groqKeyTitle: "Clé API Groq",
    groqKeyHint: "Facultatif. Votre clé Groq sert à la transcription, au chat et à la planification PC par défaut. Des limites et frais peuvent s’appliquer.",
    groqKeyLabel: "Clé API",
    saving: "Enregistrement…",
    saveKey: "Enregistrer la clé",
    groqKeySaved: "Clé Groq enregistrée. Les limites du fournisseur restent applicables.",
    groqKeyError: "Impossible d'enregistrer cette clé — réessaie.",
    chromeControlTitle: "Contrôle de Chrome",
    chromeControlHint: "Permet à Karvix de contrôler votre Chrome. Un lanceur est ajouté dans votre propre dossier pour que Chrome démarre toujours prêt à être contrôlé. Désactivez pour annuler.",
    chromeControlOn: "Autoriser Karvix à contrôler Chrome",
    inputPermTitle: "Contrôle du clavier et de la souris",
    inputPermHint: "Votre ordinateur demande une seule fois si Karvix peut taper et cliquer pour vous. Appuyez sur le bouton puis autorisez dans la boîte de dialogue.",
    inputPermButton: "Autoriser le clavier et la souris",
    screenPermTitle: "Accès à l'écran",
    screenPermHint: "Facultatif. Si cet accès est activé, Karvix vous demande votre accord oral avant d’utiliser l’écran pour chaque nouvelle tâche. Pendant une tâche approuvée, Karvix peut envoyer plusieurs captures d’écran à une IA dans le cloud. Ce réglage s’applique à tous les comptes Karvix de cet appareil jusqu’à sa désactivation dans les Paramètres. Les autres outils fonctionnent indépendamment.",
    permissionError: "Impossible de vérifier l’accès à l’écran. Réessayez.",
    retryPermission: "Réessayer",
    screenPermOn: "Autoriser Karvix à utiliser mon écran",
    pcAgentTitle: "Agent PC Karvix 2 (bêta)",
    pcAgentHint: "Permet à Karvix de planifier et d'effectuer des tâches en plusieurs étapes entre fichiers, applications et fenêtres. Activé par défaut ; les tâches à l'écran que vous utilisez déjà continuent de fonctionner.",
    pcAgentOn: "Activer la bêta",
    browserLinked: "Connecté à votre navigateur. Karvix peut ouvrir et lire les pages où vous êtes déjà connecté. Le texte des pages sur lesquelles il travaille est envoyé au modèle d'IA.",
    browserNotLinked: "Pour que Karvix utilise votre navigateur, ajoutez son extension : ouvrez chrome://extensions, activez le mode développeur, choisissez Charger l'extension non empaquetée et sélectionnez le dossier de l'extension Karvix.",
    browserFolder: "Afficher le dossier de l'extension",
    plannerTitle: "Modèle de contrôle de l'ordinateur",
    plannerHint: "Facultatif pour Karvix 2 bêta. Ce fournisseur reçoit le contexte des tâches PC et peut facturer leur traitement. La voix et le chat restent sur Groq. Aucun changement de fournisseur en cas d’erreur.",
    plannerProviderLabel: "Fournisseur",
    plannerModelLabel: "Identifiant du modèle",
    plannerKeyLabel: "Clé d'API",
    plannerSave: "Enregistrer",
    plannerSaved: "Modèle enregistré. L’accès sera vérifié à la première tâche.",
    plannerError: "Impossible d'enregistrer. Vérifiez les informations et réessayez.",
    plannerReset: "Revenir au modèle par défaut de Karvix",
    plannerUsing: "Utilisé actuellement :",
    plannerDefault: "Le modèle par défaut de Karvix est utilisé.",
    myAppsTitle: "Mes applis",
    myAppsHint: 'Applis que tu as ajoutées en le demandant à Karvix (par ex. "ajoute Photoshop aux applis que je peux ouvrir"). Seulement sur cet appareil.',
    remove: "Supprimer",
    noneAddedYet: "Aucune ajoutée pour l'instant.",
    privacyPolicyLink: "Politique de confidentialité",
    close: "Fermer",
  },
  help: {
    heading: "Que peut faire Karvix ?",
    introBeforeHotkey: "Appuie sur ",
    introAfterHotkey: " depuis n'importe où — pas besoin de revenir sur cette fenêtre — dis ce que tu veux, puis appuie de nouveau dessus pour arrêter.",
    confirmsFirst: "Confirme d'abord",
    footerHint:
      "Windows uniquement pour l'instant. Les captures d'écran ne voient que ton moniteur principal. Les rappels et les faits mémorisés ne se synchronisent pas encore entre appareils.",
    close: "Fermer",
    groups: [
      {
        title: "Applis",
        items: [
          {
            examples: ['"Ouvre Chrome"', '"Ouvre la caméra"', '"Ouvre l\'explorateur de fichiers"'],
            description:
              "Lance une appli depuis une liste fixe et sûre — navigateurs, éditeurs, Office, médias, applis de messagerie et outils système courants.",
          },
          {
            examples: ['"Ferme Chrome"', '"Ferme Spotify"'],
            description: 'Force la fermeture d\'une appli en cours d\'exécution dans cette liste — dis "oui" au tour suivant pour vraiment la fermer.',
            confirms: true,
          },
          {
            examples: ['"Ajoute Photoshop aux applis que je peux ouvrir"'],
            description:
              "Vérifie d'abord tes applis installées (ça marche aussi pour les applis du Microsoft Store), ou ouvre un sélecteur de fichiers s'il ne trouve pas de correspondance claire — rien n'est jamais ajouté sans que tu confirmes ou sélectionnes toi-même. Les applis du Store ne peuvent être ouvertes que de cette façon, pas fermées. Gère ce que tu as ajouté dans les Paramètres.",
            confirms: true,
          },
        ],
      },
      {
        title: "Médias et rappels",
        items: [
          {
            examples: ['"Mets la musique en pause"', '"Monte le volume"', '"Passe à la chanson suivante"'],
            description: "Contrôle ce qui est en train de jouer, quelle que soit l'appli active.",
          },
          {
            examples: ['"Rappelle-moi d\'appeler maman dans 20 minutes"'],
            description:
              'Se déclenche comme une notification sur le bureau après ce délai. Seulement des délais relatifs ("dans 20 minutes"), pas encore d\'heures précises ("à 18h") — et l\'appli doit être ouverte pour que ça se déclenche.',
          },
        ],
      },
      {
        title: "Web",
        items: [
          { examples: ['"Cherche la meilleure pizza à Ahmedabad"'], description: "Ouvre une recherche web dans ton navigateur par défaut." },
          { examples: ['"Ouvre example.com"'], description: "Ouvre une URL précise dans ton navigateur par défaut." },
        ],
      },
      {
        title: "Sensible à la vie privée",
        items: [
          {
            examples: ['"Qu\'est-ce qu\'il y a dans mon presse-papiers ?"'],
            description: "Lit le texte actuellement dans ton presse-papiers et le partage avec l'assistant.",
            confirms: true,
          },
          {
            examples: ['"Que dit ce message d\'erreur ?"', '"Décris ce qu\'il y a sur mon écran"'],
            description: "Prend une capture de ton moniteur principal et te la décrit — la chose la plus sensible à laquelle Karvix peut accéder.",
            confirms: true,
          },
        ],
      },
      {
        title: "Mémoire",
        items: [
          {
            examples: ['"Je préfère Chrome à Edge"', '"J\'habite à Ahmedabad"'],
            description:
              "Peut retenir ce que tu dis comme un fait durable et le ressortir plus tard — seulement quand il juge que ça en vaut clairement la peine, pas par une lecture passive de la transcription.",
          },
        ],
      },
    ],
  },
  portal: {
    cards: [
      {
        title: "Applis",
        examples: '"Ouvre Chrome" · "Ferme Spotify"',
        description: "Lance des applis autorisées. Fermer ou en ajouter une nouvelle te demande d'abord confirmation.",
      },
      {
        title: "Médias et rappels",
        examples: '"Mets la musique en pause" · "Rappelle-moi dans 20 min"',
        description: "Contrôles de lecture à l'échelle du système et notifications locales sur le bureau.",
      },
      {
        title: "Sensible au contexte",
        examples: '"Décris mon écran"',
        description: "Lit ton presse-papiers ou analyse ton moniteur principal — demande confirmation d'abord.",
      },
      {
        title: "Recherche et mémoire",
        examples: '"Cherche des pizzas" · "J\'aime bien Ubuntu"',
        description: "Ouvre des recherches web dans ton navigateur et retient les faits durables que tu lui dis.",
      },
    ],
  },
  automation: {
    heading: "En cours",
    starting: "Je regarde ton écran…",
    stop: "Arrêter",
  },
};
