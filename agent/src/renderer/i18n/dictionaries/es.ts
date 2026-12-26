import type { Dictionary } from "../types";

export const es: Dictionary = {
  app: {
    loading: "Cargando…",
    whatCanIAsk: "¿Qué puedo preguntar?",
    settingsLink: "Configuración",
    micBlocked: "El acceso al micrófono está bloqueado.",
    openMicSettings: "Abrir la configuración de micrófono de Windows",
    continuousSessionHint: "Sesión activa — pulsa la tecla rápida para terminar",
  },
  orbLabels: {
    idle: "Presiona Ctrl+Shift+Espacio para hablar",
    listening: "Escuchando…",
    thinking: "Pensando…",
    speaking: "Hablando…",
  },
  micButton: {
    startTalking: "Empezar a hablar",
    stopTalking: "Dejar de hablar",
  },
  statusIndicator: {
    idle: "Sin conexión",
    connecting: "Conectando…",
    connected: "Conectado",
    reconnecting: "Reconectando…",
    error: "Se perdió la conexión",
    retryConnection: "Reintentar conexión",
  },
  login: {
    subtitle: "Inicia sesión para hablar con tu asistente.",
    logInTab: "Iniciar sesión",
    signUpTab: "Registrarse",
    emailLabel: "Correo electrónico",
    emailPlaceholder: "tu@ejemplo.com",
    passwordLabel: "Contraseña",
    passwordPlaceholder: "Mínimo 8 caracteres",
    wrongCredentials: "Correo o contraseña incorrectos.",
    emailTaken: "Ese correo ya está registrado. Prueba a iniciar sesión.",
    checkDetails: "Revisa el correo y la contraseña (la contraseña necesita al menos 8 caracteres).",
    tooManyAttempts: "Demasiados intentos. Espera unos minutos y vuelve a intentarlo.",
    genericError: "Algo salió mal — inténtalo de nuevo.",
    connecting: "Conectando con Karvix. Puede tardar hasta un minuto.",
    unreachable: "No puedo conectar con Karvix ahora. Comprueba tu conexión a internet e inténtalo de nuevo.",
    pleaseWait: "Un momento…",
    needAccount: "¿No tienes una cuenta? ",
    alreadyHaveAccount: "¿Ya tienes una cuenta? ",
  },
  consent: {
    heading: "Antes de empezar",
    bullets: [
      "Karvix envía tu voz a nuestro servidor y a Groq para transcribirla. Guardamos las transcripciones en tu historial de chat. Evita compartir datos privados.",
      "Karvix puede abrir aplicaciones, hacer clic y escribir. Pide permiso antes de acciones como leer el portapapeles. Para añadir una aplicación, confirma y elige su archivo. El texto de las páginas en las que trabaja se envía al modelo de IA.",
      "Esta versión beta puede entenderte mal o hacer clic por error. Supervisa las tareas automáticas y pulsa Detener si es necesario.",
    ],
    accept: "Entendido, continuar",
    privacyPolicyLink: "Lee nuestra Política de Privacidad",
  },
  settings: {
    heading: "Configuración",
    languageTitle: "Idioma",
    languageHint:
      "Define el idioma en el que Karvix escucha, habla y muestra esta app. Está limitado a los idiomas en los que nuestro modelo de IA está oficialmente validado — una lista más amplia arriesgaría malentender en silencio lo que pides.",
    languageLabel: "Idioma",
    languageError: "No se pudo guardar eso — inténtalo de nuevo.",
    groqKeyTitle: "Clave de API de Groq",
    groqKeyHint:
      "Opcional. Tu clave de Groq cubre la transcripción, el chat y la planificación predeterminada del PC. Groq puede aplicar límites y cargos.",
    groqKeyLabel: "Clave de API",
    saving: "Guardando…",
    saveKey: "Guardar clave",
    groqKeySaved: "Clave Groq guardada. Se aplican los límites del proveedor.",
    groqKeyError: "No se pudo guardar esa clave — inténtalo de nuevo.",
    chromeControlTitle: "Control de Chrome",
    chromeControlHint: "Permite que Karvix controle tu Chrome. Añade un lanzador en tu propia carpeta para que Chrome siempre se inicie listo para controlarse. Desactívalo para deshacerlo.",
    chromeControlOn: "Permitir que Karvix controle Chrome",
    inputPermTitle: "Control del teclado y el ratón",
    inputPermHint: "Tu equipo pregunta una vez si Karvix puede escribir y hacer clic por ti. Pulsa el botón y permítelo en el cuadro de diálogo.",
    inputPermButton: "Permitir control de teclado y ratón",
    screenPermTitle: "Acceso a la pantalla",
    screenPermHint: "Opcional. Si lo activas, Karvix te pedirá aprobación por voz antes de usar la pantalla en cada tarea nueva. Durante una tarea aprobada, puede enviar varias capturas de pantalla a una IA en la nube. Esta opción se aplica a todas las cuentas de Karvix en este dispositivo hasta que la desactives en Configuración. Las demás herramientas funcionan por separado.",
    permissionError: "No se pudo verificar el acceso a la pantalla. Inténtalo de nuevo.",
    retryPermission: "Reintentar",
    screenPermOn: "Permitir que Karvix use mi pantalla",
    pcAgentTitle: "Agente de PC de Karvix 2 (beta)",
    pcAgentHint: "Permite que Karvix planifique y realice tareas de varios pasos entre archivos, apps y ventanas. Activado por defecto; las tareas de pantalla que ya usas siguen funcionando.",
    pcAgentOn: "Activar la beta",
    browserLinked: "Conectado a tu navegador. Karvix puede abrir y leer páginas donde ya has iniciado sesión. El texto de las páginas en las que trabaja se envía al modelo de IA.",
    browserNotLinked: "Para que Karvix use tu navegador, añade su extensión: abre chrome://extensions, activa el modo de desarrollador, elige Cargar descomprimida y selecciona la carpeta de la extensión de Karvix.",
    browserFolder: "Mostrar la carpeta de la extensión",
    plannerTitle: "Modelo para controlar el ordenador",
    plannerHint: "Opcional para Karvix 2 beta. El proveedor recibe el contexto de la tarea y puede cobrarte. La voz y el chat siguen en Groq. No se cambia de proveedor si hay errores.",
    plannerProviderLabel: "Proveedor",
    plannerModelLabel: "ID del modelo",
    plannerKeyLabel: "Clave de API",
    plannerSave: "Guardar",
    plannerSaved: "Modelo guardado. El acceso se comprobará en la primera tarea.",
    plannerError: "No se pudo guardar. Revisa los datos e inténtalo de nuevo.",
    plannerReset: "Volver a usar el predeterminado de Karvix",
    plannerUsing: "Usando actualmente:",
    plannerDefault: "Usando actualmente el predeterminado de Karvix.",
    myAppsTitle: "Mis apps",
    myAppsHint:
      'Apps que agregaste pidiéndoselo a Karvix (por ejemplo, "agrega Photoshop como una app que pueda abrir"). Solo en este dispositivo.',
    remove: "Quitar",
    noneAddedYet: "Todavía no has agregado ninguna.",
    privacyPolicyLink: "Política de Privacidad",
    close: "Cerrar",
  },
  help: {
    heading: "¿Qué puede hacer Karvix?",
    introBeforeHotkey: "Presiona ",
    introAfterHotkey:
      " desde cualquier lugar — sin necesidad de cambiar a esta ventana — di lo que quieres, y presiónala de nuevo para detenerte.",
    confirmsFirst: "Pide confirmación antes",
    footerHint:
      "Por ahora solo en Windows. Las capturas de pantalla solo ven tu monitor principal. Los recordatorios y los datos recordados todavía no se sincronizan entre dispositivos.",
    close: "Cerrar",
    groups: [
      {
        title: "Apps",
        items: [
          {
            examples: ['"Abre Chrome"', '"Abre la cámara"', '"Abre el explorador de archivos"'],
            description:
              "Abre una app de una lista fija y segura — navegadores, editores, Office, aplicaciones multimedia, apps de chat y herramientas comunes del sistema.",
          },
          {
            examples: ['"Cierra Chrome"', '"Cierra Spotify"'],
            description:
              'Fuerza el cierre de una app en ejecución de esa lista — di "sí" en tu siguiente turno para cerrarla de verdad.',
            confirms: true,
          },
          {
            examples: ['"Agrega Photoshop como una app que pueda abrir"'],
            description:
              "Primero revisa tus apps instaladas (también funciona con apps de Microsoft Store), o abre un selector de archivos si no encuentra una coincidencia clara — nunca se agrega nada sin que lo confirmes o lo selecciones tú. Las apps de la tienda solo se pueden abrir así, no cerrar. Administra lo que has agregado en Configuración.",
            confirms: true,
          },
        ],
      },
      {
        title: "Multimedia y recordatorios",
        items: [
          {
            examples: ['"Pausa la música"', '"Sube el volumen"', '"Salta esta canción"'],
            description: "Controla lo que sea que esté sonando en ese momento, sin importar qué app tenga el foco.",
          },
          {
            examples: ['"Recuérdame llamar a mamá en 20 minutos"'],
            description:
              'Aparece como una notificación de escritorio después de ese tiempo. Por ahora solo admite plazos relativos ("en 20 minutos"), no horas exactas ("a las 6pm") — y necesita que la app esté abierta para activarse.',
          },
        ],
      },
      {
        title: "Web",
        items: [
          {
            examples: ['"Busca la mejor pizza en Ahmedabad"'],
            description: "Abre una búsqueda web en tu navegador predeterminado.",
          },
          { examples: ['"Abre ejemplo.com"'], description: "Abre una URL específica en tu navegador predeterminado." },
        ],
      },
      {
        title: "Datos sensibles",
        items: [
          {
            examples: ['"¿Qué tengo copiado?"'],
            description: "Lee el texto que tienes copiado en el portapapeles y lo comparte con el asistente.",
            confirms: true,
          },
          {
            examples: ['"¿Qué dice este error?"', '"Describe lo que hay en mi pantalla"'],
            description:
              "Toma una captura de tu monitor principal y te la describe — lo más sensible a lo que Karvix puede acceder.",
            confirms: true,
          },
        ],
      },
      {
        title: "Memoria",
        items: [
          {
            examples: ['"Prefiero Chrome antes que Edge"', '"Vivo en Ahmedabad"'],
            description:
              "Puede recordar algo que dices como un dato duradero y mencionarlo más adelante — solo cuando decide que claramente vale la pena, no como un escaneo pasivo de todo lo que dices.",
          },
        ],
      },
    ],
  },
  portal: {
    cards: [
      {
        title: "Apps",
        examples: '"Abre Chrome" · "Cierra Spotify"',
        description: "Abre apps de la lista permitida. Cerrar o agregar una nueva siempre te lo confirma antes.",
      },
      {
        title: "Multimedia y recordatorios",
        examples: '"Pausa la música" · "Recuérdame en 20m"',
        description: "Controles de reproducción para todo el sistema y notificaciones locales de escritorio.",
      },
      {
        title: "Consciente del contexto",
        examples: '"Describe mi pantalla"',
        description: "Lee tu portapapeles o analiza tu monitor principal — siempre pide confirmación antes.",
      },
      {
        title: "Búsqueda y memoria",
        examples: '"Busca pizza" · "Me gusta Ubuntu"',
        description: "Abre búsquedas web en tu navegador y recuerda los datos duraderos que le cuentes.",
      },
    ],
  },
  automation: {
    heading: "Trabajando en ello",
    starting: "Echando un vistazo a tu pantalla…",
    stop: "Detener",
  },
};
