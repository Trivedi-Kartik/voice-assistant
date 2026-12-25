import type { Dictionary } from "../types";

export const pt: Dictionary = {
  app: {
    loading: "Carregando…",
    whatCanIAsk: "O que posso perguntar?",
    settingsLink: "Configurações",
    micBlocked: "O acesso ao microfone está bloqueado.",
    openMicSettings: "Abrir configurações de microfone do Windows",
    continuousSessionHint: "Sessão ativa — pressione a tecla de atalho para encerrar",
  },
  orbLabels: {
    idle: "Pressione Ctrl+Shift+Space para falar",
    listening: "Ouvindo…",
    thinking: "Pensando…",
    speaking: "Falando…",
  },
  micButton: {
    startTalking: "Começar a falar",
    stopTalking: "Parar de falar",
  },
  statusIndicator: {
    idle: "Não conectado",
    connecting: "Conectando…",
    connected: "Conectado",
    reconnecting: "Reconectando…",
    error: "Conexão perdida",
    retryConnection: "Tentar novamente",
  },
  login: {
    subtitle: "Entre para falar com seu assistente.",
    logInTab: "Entrar",
    signUpTab: "Cadastrar-se",
    emailLabel: "E-mail",
    emailPlaceholder: "voce@exemplo.com",
    passwordLabel: "Senha",
    passwordPlaceholder: "Mínimo de 8 caracteres",
    wrongCredentials: "E-mail ou senha incorretos.",
    emailTaken: "Este e-mail já está cadastrado. Tente entrar.",
    checkDetails: "Verifique o e-mail e a senha (a senha precisa ter pelo menos 8 caracteres).",
    tooManyAttempts: "Muitas tentativas. Aguarde alguns minutos e tente novamente.",
    genericError: "Algo deu errado — tente novamente.",
    connecting: "Conectando ao Karvix. Pode levar até um minuto.",
    unreachable: "Não consigo acessar o Karvix agora. Verifique sua internet e tente novamente.",
    pleaseWait: "Aguarde…",
    needAccount: "Não tem uma conta? ",
    alreadyHaveAccount: "Já tem uma conta? ",
  },
  consent: {
    heading: "Antes de começar",
    bullets: [
      "O Karvix envia sua voz ao nosso servidor e à Groq para transcrição. Salvamos as transcrições no histórico de conversas. Evite compartilhar dados privados.",
      "O Karvix pode abrir apps, clicar e digitar. Ele pede confirmação antes de ações como ler a área de transferência. Para adicionar um app, confirme e escolha o arquivo. O texto das páginas em que ele trabalha é enviado ao modelo de IA.",
      "Esta versão beta pode entender você mal ou clicar no lugar errado. Acompanhe as tarefas automáticas e pressione Parar se necessário.",
    ],
    accept: "Entendi, continuar",
    privacyPolicyLink: "Leia nossa Política de Privacidade",
  },
  settings: {
    heading: "Configurações",
    languageTitle: "Idioma",
    languageHint:
      "Define o idioma em que o Karvix ouve, fala e exibe este app. Limitado aos idiomas em que nosso modelo de IA é oficialmente validado — uma lista mais ampla poderia entender errado o que você pede, sem perceber.",
    languageLabel: "Idioma",
    languageError: "Não foi possível salvar isso — tente novamente.",
    groqKeyTitle: "Chave de API do Groq",
    groqKeyHint: "Opcional. Sua chave Groq cobre transcrição, chat e planejamento padrão do PC. A Groq pode aplicar limites e cobranças.",
    groqKeyLabel: "Chave de API",
    saving: "Salvando…",
    saveKey: "Salvar chave",
    groqKeySaved: "Chave Groq salva. Os limites do provedor continuam valendo.",
    groqKeyError: "Não foi possível salvar essa chave — tente novamente.",
    chromeControlTitle: "Controle do Chrome",
    chromeControlHint: "Permite que o Karvix controle seu Chrome. Adiciona um atalho na sua própria pasta para que o Chrome sempre inicie pronto para ser controlado. Desligue para desfazer.",
    chromeControlOn: "Permitir que o Karvix controle o Chrome",
    inputPermTitle: "Controle de teclado e mouse",
    inputPermHint: "Seu computador pergunta uma vez se o Karvix pode digitar e clicar por você. Pressione o botão e permita na caixa de diálogo.",
    inputPermButton: "Permitir controle de teclado e mouse",
    screenPermTitle: "Acesso à tela",
    screenPermHint: "Opcional. Se você ativar esta opção, o Karvix pedirá sua aprovação por voz antes de usar a tela em cada nova tarefa. Durante uma tarefa aprovada, ele pode enviar várias capturas de tela a uma IA na nuvem. Esta opção vale para todas as contas Karvix neste dispositivo até você desativá-la em Configurações. As outras ferramentas funcionam de forma independente.",
    permissionError: "Não foi possível verificar o acesso à tela. Tente novamente.",
    retryPermission: "Tentar novamente",
    screenPermOn: "Permitir que o Karvix use minha tela",
    pcAgentTitle: "Agente de PC do Karvix 2 (beta)",
    pcAgentHint: "Permite ao Karvix planejar e executar tarefas em várias etapas entre arquivos, apps e janelas. Ligado por padrão; as tarefas de tela que você já usa continuam funcionando.",
    pcAgentOn: "Ativar a beta",
    browserLinked: "Conectado ao seu navegador. O Karvix pode abrir e ler páginas em que você já entrou. O texto das páginas em que ele trabalha é enviado ao modelo de IA.",
    browserNotLinked: "Para o Karvix usar o seu navegador, adicione a extensão: abra chrome://extensions, ative o modo do desenvolvedor, escolha Carregar sem compactação e selecione a pasta da extensão Karvix.",
    browserFolder: "Mostrar a pasta da extensão",
    plannerTitle: "Modelo para controlar o computador",
    plannerHint: "Opcional na versão beta do Karvix 2. O provedor recebe o contexto da tarefa no PC e pode cobrar pelo uso. Voz e chat continuam na Groq. Em caso de erro não há troca de provedor.",
    plannerProviderLabel: "Provedor",
    plannerModelLabel: "ID do modelo",
    plannerKeyLabel: "Chave de API",
    plannerSave: "Salvar",
    plannerSaved: "Modelo salvo. O acesso será verificado na primeira tarefa.",
    plannerError: "Não foi possível salvar. Confira os dados e tente de novo.",
    plannerReset: "Voltar ao padrão do Karvix",
    plannerUsing: "Usando agora:",
    plannerDefault: "Usando agora o padrão do Karvix.",
    myAppsTitle: "Meus apps",
    myAppsHint: 'Apps que você adicionou pedindo ao Karvix (por exemplo, "adicionar o Photoshop como um app que eu posso abrir"). Somente neste dispositivo.',
    remove: "Remover",
    noneAddedYet: "Nenhum adicionado ainda.",
    privacyPolicyLink: "Política de Privacidade",
    close: "Fechar",
  },
  help: {
    heading: "O que o Karvix pode fazer?",
    introBeforeHotkey: "Pressione ",
    introAfterHotkey: " de qualquer lugar — sem precisar abrir esta janela — diga o que você quer, depois pressione de novo para parar.",
    confirmsFirst: "Confirma antes",
    footerHint:
      "Por enquanto, apenas no Windows. Os prints só capturam o monitor principal. Lembretes e fatos memorizados ainda não sincronizam entre dispositivos.",
    close: "Fechar",
    groups: [
      {
        title: "Apps",
        items: [
          {
            examples: ['"Abrir o Chrome"', '"Abrir a câmera"', '"Abrir o explorador de arquivos"'],
            description:
              "Abre um app de uma lista fixa e segura — navegadores, editores, Office, mídia, apps de chat e ferramentas comuns do sistema.",
          },
          {
            examples: ['"Fechar o Chrome"', '"Fechar o Spotify"'],
            description: 'Fecha à força um app em execução dessa lista — diga "sim" na sua próxima vez para realmente fechá-lo.',
            confirms: true,
          },
          {
            examples: ['"Adicionar o Photoshop como um app que eu posso abrir"'],
            description:
              "Primeiro verifica seus apps instalados (também funciona com apps da Microsoft Store), ou abre um seletor de arquivos se não encontrar uma correspondência clara — nada é adicionado sem que você confirme ou selecione. Apps da Store só podem ser abertos assim, não fechados. Gerencie o que você adicionou em Configurações.",
            confirms: true,
          },
        ],
      },
      {
        title: "Mídia e lembretes",
        items: [
          {
            examples: ['"Pausar a música"', '"Aumentar o volume"', '"Pular essa música"'],
            description: "Controla o que estiver tocando no momento, não importa qual app está em foco.",
          },
          {
            examples: ['"Me lembre de ligar para minha mãe daqui a 20 minutos"'],
            description:
              'Dispara como uma notificação na área de trabalho depois desse tempo. Por enquanto, só aceita tempos relativos ("daqui a 20 minutos"), não horários fixos ("às 18h") — e precisa que o app esteja aberto para funcionar.',
          },
        ],
      },
      {
        title: "Web",
        items: [
          { examples: ['"Pesquisar a melhor pizza em Ahmedabad"'], description: "Abre uma busca na web no seu navegador padrão." },
          { examples: ['"Abrir example.com"'], description: "Abre uma URL específica no seu navegador padrão." },
        ],
      },
      {
        title: "Sensível à privacidade",
        items: [
          {
            examples: ['"O que tem na minha área de transferência?"'],
            description: "Lê o texto atual da sua área de transferência e compartilha com o assistente.",
            confirms: true,
          },
          {
            examples: ['"O que esse erro diz?"', '"Descreva o que tem na minha tela"'],
            description: "Tira um print do seu monitor principal e descreve para você — a coisa mais sensível que o Karvix pode acessar.",
            confirms: true,
          },
        ],
      },
      {
        title: "Memória",
        items: [
          {
            examples: ['"Eu prefiro o Chrome ao Edge"', '"Eu moro em Ahmedabad"'],
            description:
              "Pode guardar algo que você disser como um fato duradouro e trazer isso de volta depois — só quando decide que realmente vale a pena, sem ficar analisando tudo o que você fala.",
          },
        ],
      },
    ],
  },
  portal: {
    cards: [
      {
        title: "Apps",
        examples: '"Abrir o Chrome" · "Fechar o Spotify"',
        description: "Abre apps liberados. Fechar ou adicionar um novo pede confirmação antes.",
      },
      {
        title: "Mídia e lembretes",
        examples: '"Pausar a música" · "Me lembre em 20 min"',
        description: "Controle de reprodução em todo o sistema e notificações locais na área de trabalho.",
      },
      {
        title: "Consciente do contexto",
        examples: '"Descreva minha tela"',
        description: "Lê sua área de transferência ou analisa seu monitor principal — pede confirmação antes.",
      },
      {
        title: "Busca e memória",
        examples: '"Pesquisar pizza" · "Eu gosto do Ubuntu"',
        description: "Abre buscas na web no seu navegador e guarda fatos duradouros que você conta a ele.",
      },
    ],
  },
  automation: {
    heading: "Trabalhando nisso",
    starting: "Dando uma olhada na sua tela…",
    stop: "Parar",
  },
};
