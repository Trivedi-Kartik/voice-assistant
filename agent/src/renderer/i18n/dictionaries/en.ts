import type { Dictionary } from "../types";

// Canonical dictionary — every string here is the exact copy that shipped
// before multi-language support existed, moved out of components verbatim.
// This is also the type-checked source of truth every other language
// dictionary is validated against (see i18n/index.ts).
export const en: Dictionary = {
  app: {
    loading: "Loading…",
    whatCanIAsk: "What can I ask?",
    settingsLink: "Settings",
    micBlocked: "Microphone access is blocked.",
    openMicSettings: "Open Windows mic settings",
    continuousSessionHint: "Session active — press hotkey to end",
  },
  orbLabels: {
    idle: "Press Ctrl+Shift+Space to talk",
    listening: "Listening…",
    thinking: "Thinking…",
    speaking: "Speaking…",
  },
  micButton: {
    startTalking: "Start talking",
    stopTalking: "Stop talking",
  },
  statusIndicator: {
    idle: "Not connected",
    connecting: "Connecting…",
    connected: "Connected",
    reconnecting: "Reconnecting…",
    error: "Connection lost",
    retryConnection: "Retry connection",
  },
  login: {
    subtitle: "Sign in to talk to your assistant.",
    logInTab: "Log in",
    signUpTab: "Sign up",
    emailLabel: "Email",
    emailPlaceholder: "you@example.com",
    passwordLabel: "Password",
    passwordPlaceholder: "Min 8 characters",
    wrongCredentials: "Wrong email or password.",
    emailTaken: "That email is already registered. Try logging in.",
    checkDetails: "Please check the email and password (the password needs at least 8 characters).",
    tooManyAttempts: "Too many attempts. Please wait a few minutes and try again.",
    genericError: "Something went wrong — try again.",
    connecting: "Connecting to Karvix. This can take up to a minute.",
    unreachable: "I can't reach Karvix right now. Check your internet connection and try again.",
    pleaseWait: "Please wait…",
    needAccount: "Need an account? ",
    alreadyHaveAccount: "Already have an account? ",
  },
  consent: {
    heading: "Before you start",
    bullets: [
      "Karvix sends your voice to our server and Groq for transcription. We save transcripts in your chat history. Avoid sharing private information.",
      "Karvix can open apps, click and type. It asks before actions such as reading your clipboard. To add an app, confirm and choose its file yourself. Text from the pages it works on goes to the AI model.",
      "This beta can misunderstand you or click the wrong thing. Watch automated tasks and press Stop if needed.",
    ],
    accept: "I understand, continue",
    privacyPolicyLink: "Read our Privacy Policy",
  },
  settings: {
    heading: "Settings",
    languageTitle: "Language",
    languageHint:
      "Sets the language Karvix listens in, speaks in, and shows this app in. Limited to the languages our AI model is officially validated on — a wider list would risk silently misunderstanding what you ask.",
    languageLabel: "Language",
    languageError: "Couldn't save that — try again.",
    groqKeyTitle: "Groq API key",
    groqKeyHint: "Optional. Your Groq key covers transcription, chat and default PC planning. Groq limits and charges may apply.",
    groqKeyLabel: "API key",
    saving: "Saving…",
    saveKey: "Save key",
    groqKeySaved: "Groq key saved. Provider limits still apply.",
    groqKeyError: "Couldn't save that key — try again.",
    chromeControlTitle: "Chrome control",
    chromeControlHint: "Lets Karvix control your Chrome. It adds a launcher in your own folder so Chrome always starts ready to be controlled. Switch it off to undo.",
    chromeControlOn: "Let Karvix control Chrome",
    inputPermTitle: "Keyboard and mouse control",
    inputPermHint: "Your computer asks once whether Karvix may type and click for you. Press the button, then allow it in the dialog.",
    inputPermButton: "Allow keyboard and mouse control",
    screenPermTitle: "Screen access",
    screenPermHint: "Optional. When enabled, Karvix asks for your spoken approval before using the screen in each new task. It can send multiple screenshots to cloud AI during an approved task. This setting applies to all Karvix accounts on this device until you turn it off in Settings. Other tools work independently.",
    permissionError: "Couldn’t verify screen access. Try again.",
    retryPermission: "Retry",
    screenPermOn: "Allow Karvix to use my screen",
    pcAgentTitle: "Karvix 2 PC agent (beta)",
    pcAgentHint: "Lets Karvix plan and carry out multi-step tasks across files, apps and windows. On by default; the screen tasks you already use keep working either way.",
    pcAgentOn: "Turn on the beta",
    browserLinked: "Connected to your browser. Karvix can open and read pages where you are already signed in. Text from the pages it works on goes to the AI model.",
    browserNotLinked: "To let Karvix use your own browser, add its extension: open chrome://extensions, turn on Developer mode, choose Load unpacked and pick the Karvix extension folder.",
    browserFolder: "Show the extension folder",
    plannerTitle: "Computer-control model",
    plannerHint: "Optional for Karvix 2 beta. This provider receives PC task context and may charge you. Voice and chat still use Groq. Karvix won’t switch providers on errors.",
    plannerProviderLabel: "Provider",
    plannerModelLabel: "Model ID",
    plannerKeyLabel: "API key",
    plannerSave: "Save",
    plannerSaved: "PC model saved. The first task will test access.",
    plannerError: "Couldn't save that — check the details and try again.",
    plannerReset: "Use Karvix's default again",
    plannerUsing: "Currently using:",
    plannerDefault: "Currently using Karvix's default.",
    myAppsTitle: "My apps",
    myAppsHint: 'Apps you\'ve added by asking Karvix (e.g. "add Photoshop as an app I can open"). Only on this device.',
    remove: "Remove",
    noneAddedYet: "None added yet.",
    privacyPolicyLink: "Privacy Policy",
    close: "Close",
  },
  help: {
    heading: "What can Karvix do?",
    introBeforeHotkey: "Press ",
    introAfterHotkey: " from anywhere — no need to switch to this window — say what you want, then press it again to stop.",
    confirmsFirst: "Confirms first",
    footerHint:
      "Windows only for now. Screenshots only see your primary monitor. Reminders and remembered facts don't sync across devices yet.",
    close: "Close",
    groups: [
      {
        title: "Apps",
        items: [
          {
            examples: ['"Open Chrome"', '"Open the camera"', '"Open file explorer"'],
            description:
              "Launches an app from a fixed, safe list — browsers, editors, Office, media, chat apps, and common system tools.",
          },
          {
            examples: ['"Close Chrome"', '"Close Spotify"'],
            description: 'Force-closes a running app from that list — say "yes" on your next turn to actually close it.',
            confirms: true,
          },
          {
            examples: ['"Add Photoshop as an app I can open"'],
            description:
              "Checks your installed apps first (works for Microsoft Store apps too), or opens a file picker if it can't find a clear match — nothing is ever added without you confirming or selecting it. Store apps can only be opened this way, not closed. Manage what you've added in Settings.",
            confirms: true,
          },
        ],
      },
      {
        title: "Media & reminders",
        items: [
          {
            examples: ['"Pause the music"', '"Turn the volume up"', '"Skip this song"'],
            description: "Controls whatever's currently playing, no matter which app has focus.",
          },
          {
            examples: ['"Remind me to call mom in 20 minutes"'],
            description:
              'Fires as a desktop notification after that delay. Only relative delays ("in 20 minutes"), not clock times ("at 6pm") yet — and needs the app running to go off.',
          },
        ],
      },
      {
        title: "Web",
        items: [
          { examples: ['"Search for the best pizza in Ahmedabad"'], description: "Opens a web search in your default browser." },
          { examples: ['"Open example.com"'], description: "Opens a specific URL in your default browser." },
        ],
      },
      {
        title: "Privacy-sensitive",
        items: [
          {
            examples: ['"What\'s on my clipboard?"'],
            description: "Reads your current clipboard text and shares it with the assistant.",
            confirms: true,
          },
          {
            examples: ['"What does this error say?"', '"Describe what\'s on my screen"'],
            description: "Screenshots your primary monitor and describes it back — the most sensitive thing Karvix can access.",
            confirms: true,
          },
        ],
      },
      {
        title: "Memory",
        items: [
          {
            examples: ['"I prefer Chrome over Edge"', '"I live in Ahmedabad"'],
            description:
              "May remember something you say as a lasting fact and bring it up later — only when it decides it's clearly worth it, not a passive transcript scan.",
          },
        ],
      },
    ],
  },
  portal: {
    cards: [
      {
        title: "Apps",
        examples: '"Open Chrome" · "Close Spotify"',
        description: "Launches whitelisted apps. Closing or adding a new one confirms with you first.",
      },
      {
        title: "Media & reminders",
        examples: '"Pause the music" · "Remind me in 20m"',
        description: "System-wide playback controls and local desktop notifications.",
      },
      {
        title: "Context aware",
        examples: '"Describe my screen"',
        description: "Reads your clipboard or analyzes your primary monitor — asks to confirm first.",
      },
      {
        title: "Search & memory",
        examples: '"Search for pizza" · "I like Ubuntu"',
        description: "Opens web searches in your browser and remembers durable facts you tell it.",
      },
    ],
  },
  automation: {
    heading: "Working on it",
    starting: "Taking a look at your screen…",
    stop: "Stop",
  },
};
