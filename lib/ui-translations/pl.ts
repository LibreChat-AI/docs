import type { UIStrings } from '@/lib/ui-i18n'
import { RECOMMENDED_NODE_LABEL } from '@/lib/versions'

export const pl: UIStrings = {
  nav: {
    docs: 'Dokumentacja',
    blog: 'Blog',
    changelog: 'Dziennik zmian',
    discord: 'Discord',
    joinDiscord: 'Dołącz do Discorda',
  },
  pageActions: {
    copyMarkdown: 'Kopiuj Markdown',
    copying: 'Kopiowanie...',
    copied: 'Skopiowano!',
    copyFailed: 'Kopiowanie nie powiodło się',
    copyMarkdownAria: 'Kopiuj stronę jako Markdown',
    open: 'Otwórz',
    openAria: 'Otwórz stronę w zewnętrznych narzędziach',
    openInGitHub: 'Otwórz w GitHub',
    openInLibreChat: 'Otwórz w LibreChat',
    openInChatGPT: 'Otwórz w ChatGPT',
    openInClaude: 'Otwórz w Claude',
    openInGemini: 'Otwórz w Gemini',
    openInPerplexity: 'Otwórz w Perplexity',
    openInCursor: 'Otwórz w Cursor',
  },
  feedback: {
    question: 'Jaka jest ta instrukcja?',
    good: 'Dobra',
    bad: 'Słaba',
    thanks: 'Dziękujemy za opinię!',
    submitAgain: 'Wyślij ponownie',
    placeholder: 'Dodatkowe uwagi? (opcjonalnie)',
    submit: 'Wyślij',
    additionalAria: 'Dodatkowa opinia',
  },
  version: {
    label: 'Wersja',
    aria: 'Wybierz wersję dokumentacji',
  },
  logoMenu: {
    openNewTab: 'Otwórz w nowej karcie',
    logoPng: 'Logo (png)',
    logoSvg: 'Logo (svg)',
    docsLogoPng: 'Logo dokumentacji (png)',
    docsLogoSvg: 'Logo dokumentacji (svg)',
  },
  common: {
    learnMore: 'Dowiedz się więcej',
    getStarted: 'Zacznij',
    readDocs: 'Czytaj dokumentację',
    viewFullGuide: 'Zobacz pełny przewodnik',
    recommended: 'Zalecane',
    prerequisites: 'Wymagania wstępne',
    commands: 'Polecenia',
    explore: 'Odkrywaj',
    resources: 'Zasoby',
  },
  resources: {
    changelog: { title: 'Dziennik zmian', description: 'Najnowsze wydania' },
    roadmap: { title: 'Roadmap 2026', description: 'Co jest planowane' },
    discord: { title: 'Discord', description: 'Uzyskaj pomoc' },
  },
  docsHub: {
    sections: {
      deploy: 'Wdróż',
      configure: 'Skonfiguruj',
      use: 'Używaj',
      contribute: 'Współtwórz',
    },
    items: {
      quickStart: {
        title: 'Szybki start',
        description: 'Skonfiguruj LibreChat z Docker, npm lub Railway',
      },
      local: { title: 'Instalacja lokalna', description: 'Docker, npm i Helm Chart' },
      remote: { title: 'Hosting zdalny', description: 'DigitalOcean, Railway i więcej' },
      configuration: {
        title: 'Konfiguracja',
        description: 'Zmienne środowiskowe, YAML i uwierzytelnianie',
      },
      customEndpoints: {
        title: 'Niestandardowe endpointy',
        description: 'Połącz Ollama, Deepseek, Groq i więcej',
      },
      features: { title: 'Funkcje', description: 'MCP, agenci, Code Interpreter, artefakty' },
      userGuides: {
        title: 'Przewodniki użytkownika',
        description: 'Presety, wskazówki i dobre praktyki',
      },
      development: {
        title: 'Rozwój',
        description: 'Współtworzenie, architektura i debugowanie',
      },
    },
  },
  quickStartHub: {
    ariaLabel: 'Przewodniki szybkiego startu',
    methods: {
      docker: {
        tag: 'Zalecane',
        description:
          'Wszystko w zestawie — MongoDB, MeiliSearch i RAG API uruchamiają się automatycznie.',
        steps: [
          'Sklonuj repozytorium',
          'Skopiuj .env.example do .env',
          'Uruchom docker compose up',
          'Otwórz localhost:3080 i zarejestruj się',
        ],
        prereqs: ['Docker Desktop'],
      },
      npm: {
        tag: '',
        description:
          'Ręczna konfiguracja z Node.js. Wymaga osobnych instancji MongoDB i MeiliSearch.',
        steps: [
          'Sklonuj i zainstaluj zależności',
          'Skonfiguruj .env i uruchom MongoDB',
          'Uruchom npm run backend',
          'Otwórz localhost:3080 i zarejestruj się',
        ],
        prereqs: [RECOMMENDED_NODE_LABEL, 'Instancja MongoDB'],
      },
      railway: {
        tag: 'Jedno kliknięcie',
        description:
          'Wdróż natychmiast w chmurze. Bez konfiguracji lokalnej, bez Docker, bez serwerów do zarządzania.',
        steps: ['Kliknij przycisk wdrożenia', 'Połącz GitHub', 'Ustaw zmienne środowiskowe'],
        prereqs: ['Konto Railway', 'Konto GitHub'],
      },
    },
    tryDemo: {
      title: 'Chcesz tylko wypróbować?',
      description:
        'Rozmawiaj w bezpłatnym hostowanym demo na chat.librechat.ai. Bez instalacji. Tylko do oceny, nie do użytku produkcyjnego.',
      newTab: '(otwiera się w nowej karcie)',
    },
    afterInstallationHeading: 'Po instalacji',
    connectProviders: {
      title: 'Połącz dostawców AI',
      description: 'Dodaj OpenRouter, Ollama, Deepseek, Groq i inne usługi zgodne z OpenAI',
    },
    exploreFeatures: {
      title: 'Funkcje',
      description:
        'Agenci, MCP, wyszukiwanie w sieci, RAG, artefakty, generowanie obrazów i więcej',
    },
    exploreUserGuides: {
      title: 'Przewodniki użytkownika',
      description: 'Dowiedz się, jak używać presetów, dostawców AI i poruszać się po interfejsie',
    },
  },
  featuresHub: {
    ariaLabel: 'Nawigacja funkcji',
    featuredHeading: 'Wyróżnione',
  },
  localInstallHub: {
    bundledHeading: 'W pakiecie z Docker',
    bundledNote:
      'Docker Compose obsługuje wszystkie zależności. Z npm lub Helm instalujesz i konfigurujesz te usługi osobno.',
    chooseMethodHeading: 'Wybierz metodę',
    difficulty: {
      Beginner: 'Początkujący',
      Intermediate: 'Średni',
      Advanced: 'Zaawansowany',
    },
    externalServicesRequired: 'Wymagane usługi zewnętrzne',
    methods: {
      docker: {
        description:
          'Wszystko działa w kontenerach. MongoDB, MeiliSearch, RAG API i Vector DB są dołączone automatycznie.',
      },
      npm: {
        description:
          'Uruchom LibreChat bezpośrednio z Node.js. Samodzielnie zarządzasz usługami zewnętrznymi, takimi jak MongoDB i MeiliSearch.',
      },
      helm: {
        description:
          'Wdróż na Kubernetes za pomocą Helm. Najlepsze dla klastrów produkcyjnych i workflow infrastructure-as-code.',
      },
    },
    notRunningLocallyHeading: 'Nie uruchamiasz lokalnie?',
    remoteHosting: {
      title: 'Hosting zdalny',
      description: 'DigitalOcean, Railway, Azure i więcej',
    },
    envConfig: {
      title: 'Konfiguracja .env',
      description: 'Szczegółowy przewodnik po zmiennych środowiskowych',
    },
  },
  footer: {
    headings: {
      about: 'O projekcie',
      resources: 'Zasoby',
      documentation: 'Dokumentacja',
      blog: 'Blog',
      newsletter: 'Newsletter',
      legal: 'Informacje prawne',
    },
    items: {
      about: 'O projekcie',
      contactUs: 'Kontakt',
      features: 'Funkcje',
      changelog: 'Dziennik zmian',
      roadmap: 'Roadmap',
      demo: 'Demo',
      status: 'Status',
      getStarted: 'Zacznij',
      localInstall: 'Instalacja lokalna',
      remoteInstall: 'Instalacja zdalna',
      blog: 'Blog',
      blogAuthors: 'Autorzy bloga',
      subscribe: 'Subskrybuj',
      unsubscribe: 'Anuluj subskrypcję',
      termsOfService: 'Warunki korzystania',
      privacyPolicy: 'Polityka prywatności',
      cookiePolicy: 'Polityka plików cookie',
    },
  },
  toolkit: {
    credentials: {
      generate: 'Generuj dane uwierzytelniające',
      regenerate: 'Wygeneruj ponownie',
      generateAria: 'Generuj nowe dane uwierzytelniające',
      regenerateAria: 'Wygeneruj dane uwierzytelniające ponownie',
      regionAria: 'Wygenerowane dane uwierzytelniające',
      copy: 'Kopiuj',
      copying: 'Kopiowanie...',
      copied: 'Skopiowano',
      copyFailed: 'Kopiowanie nie powiodło się',
      copyAria: 'Kopiuj {label}',
      valueAria: 'Wartość {label}',
      copyAll: 'Kopiuj wszystko jako .env',
      copiedAll: 'Skopiowano do schowka!',
      copyAllAria: 'Kopiuj wszystkie dane uwierzytelniające jako blok .env',
      allCopiedStatus: 'Wszystkie 5 danych uwierzytelniających skopiowano w formacie KEY=value',
      allCopyFailedStatus:
        'Kopiowanie do schowka nie powiodło się. Zaznacz i skopiuj wartości ręcznie.',
      emptyPrefix:
        'Kliknij przycisk powyżej, aby wygenerować bezpieczne losowe dane uwierzytelniające dla',
      emptySuffix: 'pliku.',
      hints: {
        CREDS_KEY: 'Klucz szyfrowania zapisanych danych uwierzytelniających',
        CREDS_IV: 'Wektor inicjalizacyjny szyfrowania',
        JWT_SECRET: 'Sekret do podpisywania tokenów dostępu',
        JWT_REFRESH_SECRET: 'Sekret do podpisywania tokenów odświeżania',
        MEILI_KEY: 'Klucz główny MeiliSearch',
      },
    },
    yaml: {
      dropFile: 'Upuść plik YAML tutaj',
      placeholder: 'Wklej tutaj zawartość librechat.yaml albo przeciągnij i upuść plik...',
      empty: 'Wyniki walidacji pojawią się tutaj po wklejeniu lub upuszczeniu YAML.',
      valid: 'YAML jest poprawny!',
      clear: 'Wyczyść',
      clearAria: 'Wyczyść edytor',
      badIndentation:
        'Nieprawidłowe wcięcie w wierszu {line}. Każdy wpis YAML powinien być odpowiednio wcięty.',
      errorAtLine: '{reason} w wierszu {line}',
      unknownError: 'Nieznany błąd YAML',
    },
  },
  home: {
    metaTitle: 'LibreChat: otwartoźródłowa alternatywa dla ChatGPT na własnym serwerze',
    metaDescription:
      'Uruchom własny czat AI z OpenAI, Anthropic, Google i modelami lokalnymi. LibreChat jest darmowy, otwartoźródłowy i działa na Twoim serwerze, z agentami, MCP i logowaniem SSO.',
    starOnGitHub: 'Dodaj gwiazdkę na GitHub',
    starAria: 'Dodaj gwiazdkę LibreChat na GitHub — {count} gwiazdek',
    heroTitleTop: 'Open-source',
    heroTitleBottom: 'platforma AI',
    heroSubtitle:
      'LibreChat łączy wszystkie rozmowy AI w jednym ujednoliconym, konfigurowalnym interfejsie',
    getStarted: 'Zacznij',
    getStartedAria: 'Rozpocznij z dokumentacją LibreChat',
    tryDemo: 'Wypróbuj demo',
    tryDemoAria: 'Wypróbuj demo LibreChat',
    desktopLightAlt: 'Interfejs desktop LibreChat w trybie jasnym',
    desktopDarkAlt: 'Interfejs desktop LibreChat w trybie ciemnym',
    mobileLightAlt: 'Interfejs mobilny LibreChat w trybie jasnym',
    mobileDarkAlt: 'Interfejs mobilny LibreChat w trybie ciemnym',
    trustedBy: 'Zaufany przez firmy na całym świecie',
    featuresHeading: 'Wszystko, czego potrzebujesz',
    featuresSubtitle:
      'Od codziennych pytań po ambitne projekty, wszystko w jednej przestrzeni roboczej.',
    primaryActionsAria: 'Główne akcje',
    features: {
      agents: {
        title: 'Agenci',
        description:
          'Twórz wyspecjalizowanych agentów korzystających z Twoich plików, narzędzi, wielokrotnie używanych umiejętności i delegowanych podzadań.',
      },
      codeInterpreter: {
        title: 'Code Interpreter',
        description: 'Uruchamiaj kod w wielu językach w izolowanym środowisku',
      },
      models: {
        title: 'Modele',
        description:
          'Połącz wiodących dostawców AI i lokalne modele w jednej przestrzeni roboczej.',
      },
      artifacts: {
        title: 'Artefakty',
        description: 'Zamieniaj rozmowy w interaktywne aplikacje, diagramy i dokumenty.',
      },
      search: {
        title: 'Wyszukiwanie wiadomości',
        description: 'Znajduj wiadomości i tematy w całej historii rozmów.',
      },
      mcp: {
        title: 'MCP',
        description: 'Połącz dowolne narzędzie lub usługę z obsługą Model Context Protocol',
      },
      memory: {
        title: 'Pamięć',
        description: 'Trwały kontekst między rozmowami, aby AI pamiętała użytkownika',
      },
      webSearch: {
        title: 'Wyszukiwanie w sieci',
        description:
          'Daj dowolnemu modelowi dostęp do internetu na żywo z wbudowanym wyszukiwaniem i rerankingiem',
      },
      authentication: {
        title: 'Uwierzytelnianie',
        description: 'SSO gotowe dla firm z OAuth, SAML, LDAP i uwierzytelnianiem dwuskładnikowym',
      },
      projects: {
        title: 'Projekty',
        description: 'Organizuj powiązane rozmowy w osobistych przestrzeniach projektowych.',
      },
      skills: {
        title: 'Umiejętności',
        description:
          'Wyposaż agentów w instrukcje, materiały referencyjne i procesy do wielokrotnego użytku.',
      },
      subagents: {
        title: 'Podagenci',
        description: 'Deleguj konkretne zadania wyspecjalizowanym agentom z własnym kontekstem.',
      },
    },
    learnMore: 'Dowiedz się więcej',
    communityHeading: 'Open source, tworzone przez społeczność',
    communitySubtitle: 'Dołącz do tysięcy deweloperów i organizacji budujących z LibreChat',
    githubStars: 'Gwiazdki GitHub',
    dockerPulls: 'Pobrania kontenerów',
    contributors: 'Współtwórcy',
    communityLinksAria: 'Linki społeczności',
    githubAria: 'LibreChat na GitHub',
    discordAria: 'LibreChat na Discord',
    ctaHeading: 'Zacznij budować z LibreChat',
    ctaSubtitle: 'Uruchom LibreChat dzięki naszemu przewodnikowi szybkiego startu',
    quickstartGuide: 'Przewodnik szybkiego startu',
    quickstartAria: 'Przeczytaj przewodnik szybkiego startu',
  },
}
