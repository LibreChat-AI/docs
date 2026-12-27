import type { UIStrings } from '@/lib/ui-i18n'
import { RECOMMENDED_NODE_LABEL } from '@/lib/versions'

export const nl: UIStrings = {
  nav: {
    docs: 'Documentatie',
    blog: 'Blog',
    changelog: 'Wijzigingslogboek',
    discord: 'Discord',
    joinDiscord: 'Word lid van Discord',
  },
  pageActions: {
    copyMarkdown: 'Markdown kopiëren',
    copying: 'Kopiëren...',
    copied: 'Gekopieerd!',
    copyFailed: 'Kopiëren mislukt',
    copyMarkdownAria: 'Pagina als Markdown kopiëren',
    open: 'Openen',
    openAria: 'Pagina openen in externe tools',
    openInGitHub: 'Openen in GitHub',
    openInLibreChat: 'Openen in LibreChat',
    openInChatGPT: 'Openen in ChatGPT',
    openInClaude: 'Openen in Claude',
    openInGemini: 'Openen in Gemini',
    openInPerplexity: 'Openen in Perplexity',
    openInCursor: 'Openen in Cursor',
  },
  feedback: {
    question: 'Hoe is deze gids?',
    good: 'Goed',
    bad: 'Slecht',
    thanks: 'Bedankt voor je feedback!',
    submitAgain: 'Opnieuw verzenden',
    placeholder: 'Nog aanvullende feedback? (optioneel)',
    submit: 'Verzenden',
    additionalAria: 'Aanvullende feedback',
  },
  version: {
    label: 'Versie',
    aria: 'Documentatieversie selecteren',
  },
  logoMenu: {
    openNewTab: 'Openen in nieuw tabblad',
    logoPng: 'Logo (png)',
    logoSvg: 'Logo (svg)',
    docsLogoPng: 'Documentatielogo (png)',
    docsLogoSvg: 'Documentatielogo (svg)',
  },
  common: {
    learnMore: 'Meer informatie',
    getStarted: 'Aan de slag',
    readDocs: 'Lees de documentatie',
    viewFullGuide: 'Volledige gids bekijken',
    recommended: 'Aanbevolen',
    prerequisites: 'Vereisten',
    commands: 'Opdrachten',
    explore: 'Verkennen',
    resources: 'Bronnen',
  },
  resources: {
    changelog: { title: 'Wijzigingslogboek', description: 'Nieuwste releases' },
    roadmap: { title: 'Roadmap 2026', description: 'Wat er gepland staat' },
    discord: { title: 'Discord', description: 'Hulp krijgen' },
  },
  docsHub: {
    sections: {
      deploy: 'Deployen',
      configure: 'Configureren',
      use: 'Gebruiken',
      contribute: 'Bijdragen',
    },
    items: {
      quickStart: {
        title: 'Snelstart',
        description: 'Stel LibreChat in met Docker, npm of Railway',
      },
      local: { title: 'Lokale installatie', description: 'Docker, npm en Helm Chart' },
      remote: { title: 'Remote hosting', description: 'DigitalOcean, Railway en meer' },
      configuration: {
        title: 'Configuratie',
        description: 'Omgevingsvariabelen, YAML en authenticatie',
      },
      customEndpoints: {
        title: 'Aangepaste endpoints',
        description: 'Verbind Ollama, Deepseek, Groq en meer',
      },
      features: { title: 'Functies', description: 'MCP, agents, Code Interpreter, artefacten' },
      userGuides: {
        title: 'Gebruikersgidsen',
        description: 'Presets, tips en best practices',
      },
      development: {
        title: 'Ontwikkeling',
        description: 'Bijdragen, architectuur en debugging',
      },
    },
  },
  quickStartHub: {
    ariaLabel: 'Snelstartgidsen',
    methods: {
      docker: {
        tag: 'Aanbevolen',
        description: 'Alles inbegrepen — MongoDB, MeiliSearch en RAG API draaien automatisch.',
        steps: [
          'Clone de repository',
          'Kopieer .env.example naar .env',
          'Voer docker compose up uit',
          'Open localhost:3080 en registreer',
        ],
        prereqs: ['Docker Desktop'],
      },
      npm: {
        tag: '',
        description:
          'Handmatige installatie met Node.js. Vereist aparte MongoDB- en MeiliSearch-instanties.',
        steps: [
          'Clone en installeer afhankelijkheden',
          'Configureer .env en start MongoDB',
          'Voer npm run backend uit',
          'Open localhost:3080 en registreer',
        ],
        prereqs: [RECOMMENDED_NODE_LABEL, 'MongoDB-instantie'],
      },
      railway: {
        tag: 'Eén klik',
        description:
          'Deploy direct naar de cloud. Geen lokale installatie, geen Docker, geen servers om te beheren.',
        steps: ['Klik op de deployknop', 'Verbind je GitHub', 'Stel omgevingsvariabelen in'],
        prereqs: ['Railway-account', 'GitHub-account'],
      },
    },
    tryDemo: {
      title: 'Wil je het gewoon proberen?',
      description:
        'Chat in de gratis gehoste demo op chat.librechat.ai. Geen installatie nodig. Alleen voor evaluatie, niet voor productiegebruik.',
      newTab: '(opent in een nieuw tabblad)',
    },
    afterInstallationHeading: 'Na installatie',
    connectProviders: {
      title: 'AI-providers verbinden',
      description:
        'Voeg OpenRouter, Ollama, Deepseek, Groq en andere OpenAI-compatibele services toe',
    },
    exploreFeatures: {
      title: 'Functies',
      description: 'Agents, MCP, webzoekfunctie, RAG, artefacten, beeldgeneratie en meer',
    },
    exploreUserGuides: {
      title: 'Gebruikersgidsen',
      description: 'Leer presets en AI-providers gebruiken en door de interface navigeren',
    },
  },
  featuresHub: {
    ariaLabel: 'Functienavigatie',
    featuredHeading: 'Uitgelicht',
  },
  localInstallHub: {
    bundledHeading: 'Meegeleverd met Docker',
    bundledNote:
      'Docker Compose beheert alle afhankelijkheden. Met npm of Helm installeer en configureer je deze services afzonderlijk.',
    chooseMethodHeading: 'Kies een methode',
    difficulty: {
      Beginner: 'Beginner',
      Intermediate: 'Gemiddeld',
      Advanced: 'Geavanceerd',
    },
    externalServicesRequired: 'Externe services vereist',
    methods: {
      docker: {
        description:
          'Alles draait in containers. MongoDB, MeiliSearch, RAG API en Vector DB zijn automatisch inbegrepen.',
      },
      npm: {
        description:
          'Voer LibreChat rechtstreeks uit met Node.js. Je beheert externe services zoals MongoDB en MeiliSearch zelf.',
      },
      helm: {
        description:
          'Deploy op Kubernetes met Helm. Het beste voor productieclusters en infrastructure-as-code-workflows.',
      },
    },
    notRunningLocallyHeading: 'Draai je niet lokaal?',
    remoteHosting: {
      title: 'Remote hosting',
      description: 'DigitalOcean, Railway, Azure en meer',
    },
    envConfig: {
      title: '.env-configuratie',
      description: 'Diepgaande gids voor omgevingsvariabelen',
    },
  },
  footer: {
    headings: {
      about: 'Over',
      resources: 'Bronnen',
      documentation: 'Documentatie',
      blog: 'Blog',
      newsletter: 'Nieuwsbrief',
      legal: 'Juridisch',
    },
    items: {
      about: 'Over',
      contactUs: 'Neem contact op',
      features: 'Functies',
      changelog: 'Wijzigingslogboek',
      roadmap: 'Roadmap',
      demo: 'Demo',
      status: 'Status',
      getStarted: 'Aan de slag',
      localInstall: 'Lokale installatie',
      remoteInstall: 'Remote installatie',
      blog: 'Blog',
      blogAuthors: 'Blogauteurs',
      subscribe: 'Abonneren',
      unsubscribe: 'Afmelden',
      termsOfService: 'Servicevoorwaarden',
      privacyPolicy: 'Privacybeleid',
      cookiePolicy: 'Cookiebeleid',
    },
  },
  toolkit: {
    credentials: {
      generate: 'Referenties genereren',
      regenerate: 'Opnieuw genereren',
      generateAria: 'Nieuwe referenties genereren',
      regenerateAria: 'Referenties opnieuw genereren',
      regionAria: 'Gegenereerde referenties',
      copy: 'Kopiëren',
      copying: 'Kopiëren...',
      copied: 'Gekopieerd',
      copyFailed: 'Kopiëren mislukt',
      copyAria: '{label} kopiëren',
      valueAria: '{label}-waarde',
      copyAll: 'Alles kopiëren als .env',
      copiedAll: 'Gekopieerd naar klembord!',
      copyAllAria: 'Alle referenties kopiëren als .env-blok',
      allCopiedStatus: 'Alle 5 referenties gekopieerd als KEY=value-formaat',
      allCopyFailedStatus:
        'Kopiëren naar klembord mislukt. Selecteer en kopieer de waarden handmatig.',
      emptyPrefix:
        'Klik op de knop hierboven om veilige willekeurige referenties te genereren voor je',
      emptySuffix: 'bestand.',
      hints: {
        CREDS_KEY: 'Versleutelingssleutel voor opgeslagen referenties',
        CREDS_IV: 'Initialisatievector voor versleuteling',
        JWT_SECRET: 'Geheim voor het ondertekenen van toegangstokens',
        JWT_REFRESH_SECRET: 'Geheim voor het ondertekenen van vernieuwingstokens',
        MEILI_KEY: 'MeiliSearch-mastersleutel',
      },
    },
    yaml: {
      dropFile: 'Zet YAML-bestand hier neer',
      placeholder: 'Plak hier je librechat.yaml-inhoud, of sleep een bestand hierheen...',
      empty: 'Validatieresultaten verschijnen hier zodra je YAML plakt of neerzet.',
      valid: 'YAML is geldig!',
      clear: 'Wissen',
      clearAria: 'Editor wissen',
      badIndentation:
        'Onjuiste inspringing op regel {line}. Elke YAML-vermelding moet correct ingesprongen zijn.',
      errorAtLine: '{reason} op regel {line}',
      unknownError: 'Onbekende YAML-fout',
    },
  },
  home: {
    metaTitle: 'LibreChat: open-source, zelfgehost alternatief voor ChatGPT',
    metaDescription:
      'Draai je eigen AI-chat met OpenAI, Anthropic, Google en lokale modellen. LibreChat is gratis, open source en zelfgehost, met agents, MCP en single sign-on.',
    starOnGitHub: 'Ster geven op GitHub',
    starAria: 'Geef LibreChat een ster op GitHub — {count} sterren',
    heroTitleTop: 'Het open-source',
    heroTitleBottom: 'AI-platform',
    heroSubtitle:
      'LibreChat brengt al je AI-gesprekken samen in één uniforme, aanpasbare interface',
    getStarted: 'Aan de slag',
    getStartedAria: 'Aan de slag met de LibreChat-documentatie',
    tryDemo: 'Demo proberen',
    tryDemoAria: 'Probeer de LibreChat-demo',
    desktopLightAlt: 'LibreChat desktopinterface in lichte modus',
    desktopDarkAlt: 'LibreChat desktopinterface in donkere modus',
    mobileLightAlt: 'LibreChat mobiele interface in lichte modus',
    mobileDarkAlt: 'LibreChat mobiele interface in donkere modus',
    trustedBy: 'Vertrouwd door bedrijven wereldwijd',
    featuresHeading: 'Alles wat je nodig hebt',
    featuresSubtitle: 'Van alledaagse vragen tot ambitieuze projecten, alles in één werkruimte.',
    primaryActionsAria: 'Primaire acties',
    features: {
      agents: {
        title: 'Agents',
        description:
          'Bouw gespecialiseerde agents met je bestanden, tools, herbruikbare vaardigheden en gedelegeerde subtaken.',
      },
      codeInterpreter: {
        title: 'Code Interpreter',
        description: 'Voer code in meerdere talen uit in een geïsoleerde omgeving',
      },
      models: {
        title: 'Modellen',
        description:
          'Breng toonaangevende AI-aanbieders en lokale modellen samen in één werkruimte.',
      },
      artifacts: {
        title: 'Artefacten',
        description: 'Zet gesprekken om in interactieve apps, diagrammen en documenten.',
      },
      search: {
        title: 'Berichten zoeken',
        description: 'Vind berichten en onderwerpen in je gespreksgeschiedenis.',
      },
      mcp: {
        title: 'MCP',
        description:
          'Verbind met elke tool of service met ondersteuning voor Model Context Protocol',
      },
      memory: {
        title: 'Geheugen',
        description: 'Persistente context tussen gesprekken, zodat je AI jou onthoudt',
      },
      webSearch: {
        title: 'Webzoekfunctie',
        description: 'Geef elk model live internettoegang met ingebouwde zoekfunctie en reranking',
      },
      authentication: {
        title: 'Authenticatie',
        description: 'Enterprise-ready SSO met OAuth, SAML, LDAP en tweefactorauthenticatie',
      },
      projects: {
        title: 'Projecten',
        description: 'Organiseer gerelateerde gesprekken in persoonlijke projectwerkruimtes.',
      },
      skills: {
        title: 'Vaardigheden',
        description: 'Geef agents herbruikbare instructies, referenties en workflows.',
      },
      subagents: {
        title: 'Subagents',
        description: 'Delegeer gerichte taken aan gespecialiseerde agents met hun eigen context.',
      },
    },
    learnMore: 'Meer informatie',
    communityHeading: 'Open source, community-gedreven',
    communitySubtitle:
      'Sluit je aan bij duizenden ontwikkelaars en organisaties die bouwen met LibreChat',
    githubStars: 'GitHub-sterren',
    dockerPulls: 'Containerdownloads',
    contributors: 'Bijdragers',
    communityLinksAria: 'Communitylinks',
    githubAria: 'LibreChat op GitHub',
    discordAria: 'LibreChat op Discord',
    ctaHeading: 'Begin met bouwen met LibreChat',
    ctaSubtitle: 'Ga aan de slag met onze snelstartgids',
    quickstartGuide: 'Snelstartgids',
    quickstartAria: 'Lees de snelstartgids',
  },
}
