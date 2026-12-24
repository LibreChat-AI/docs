import type { UIStrings } from '@/lib/ui-i18n'

export const fr: UIStrings = {
  nav: {
    docs: 'Documentation',
    blog: 'Blog',
    changelog: 'Journal des modifications',
    discord: 'Discord',
    joinDiscord: 'Rejoindre Discord',
  },
  pageActions: {
    copyMarkdown: 'Copier le Markdown',
    copying: 'Copie...',
    copied: 'Copié !',
    copyFailed: 'Échec de la copie',
    copyMarkdownAria: 'Copier la page au format Markdown',
    open: 'Ouvrir',
    openAria: 'Ouvrir la page dans des outils externes',
    openInGitHub: 'Ouvrir dans GitHub',
    openInLibreChat: 'Ouvrir dans LibreChat',
    openInChatGPT: 'Ouvrir dans ChatGPT',
    openInClaude: 'Ouvrir dans Claude',
    openInGemini: 'Ouvrir dans Gemini',
    openInPerplexity: 'Ouvrir dans Perplexity',
    openInCursor: 'Ouvrir dans Cursor',
  },
  feedback: {
    question: 'Que pensez-vous de ce guide ?',
    good: 'Bien',
    bad: 'Mauvais',
    thanks: 'Merci pour votre retour !',
    submitAgain: 'Envoyer à nouveau',
    placeholder: 'Un commentaire supplémentaire ? (facultatif)',
    submit: 'Envoyer',
    additionalAria: 'Commentaire supplémentaire',
  },
  version: {
    label: 'Version',
    aria: 'Sélectionner la version de la documentation',
  },
  logoMenu: {
    openNewTab: 'Ouvrir dans un nouvel onglet',
    logoPng: 'Logo (png)',
    logoSvg: 'Logo (svg)',
    docsLogoPng: 'Logo de la documentation (png)',
    docsLogoSvg: 'Logo de la documentation (svg)',
  },
  common: {
    learnMore: 'En savoir plus',
    getStarted: 'Commencer',
    readDocs: 'Lire la documentation',
    viewFullGuide: 'Voir le guide complet',
    recommended: 'Recommandé',
    prerequisites: 'Prérequis',
    commands: 'Commandes',
    explore: 'Explorer',
    resources: 'Ressources',
  },
  // Shared resource cards used by both DocsHub and QuickStartHub.
  resources: {
    changelog: { title: 'Journal des modifications', description: 'Dernières versions' },
    roadmap: { title: 'Feuille de route 2026', description: 'Ce qui est prévu' },
    discord: { title: 'Discord', description: "Obtenir de l'aide" },
  },
  docsHub: {
    sections: {
      deploy: 'Déployer',
      configure: 'Configurer',
      use: 'Utiliser',
      contribute: 'Contribuer',
    },
    items: {
      quickStart: { title: 'Démarrage rapide', description: 'Installation Docker en 5 minutes' },
      local: { title: 'Installation locale', description: 'Docker, npm et Helm Chart' },
      remote: { title: 'Hébergement distant', description: 'DigitalOcean, Railway et plus encore' },
      configuration: {
        title: 'Configuration',
        description: "Variables d'environnement, YAML et authentification",
      },
      customEndpoints: {
        title: 'Points de terminaison personnalisés',
        description: 'Connecter Ollama, Deepseek, Groq et plus encore',
      },
      features: {
        title: 'Fonctionnalités',
        description: 'MCP, Agents, Interpréteur de code, Artefacts',
      },
      userGuides: {
        title: 'Guides utilisateur',
        description: 'Préréglages, astuces et bonnes pratiques',
      },
      development: {
        title: 'Développement',
        description: 'Contribution, architecture et débogage',
      },
    },
  },
  quickStartHub: {
    ariaLabel: 'Guides de démarrage rapide',
    methods: {
      docker: {
        tag: 'Recommandé',
        time: '~5 min',
        description:
          "Tout est inclus — MongoDB, MeiliSearch et RAG API s'exécutent automatiquement.",
        steps: [
          'Cloner le dépôt',
          'Copier .env.example vers .env',
          'Exécuter docker compose up',
          'Ouvrez localhost:3080 et inscrivez-vous',
        ],
        prereqs: ['Docker Desktop'],
      },
      npm: {
        tag: '',
        time: '~20 min',
        description:
          'Installation manuelle avec Node.js. Nécessite des instances distinctes de MongoDB et MeiliSearch.',
        steps: [
          'Cloner et installer les dépendances',
          'Configurer .env et démarrer MongoDB',
          'Exécuter npm run backend',
          'Ouvrez localhost:3080 et inscrivez-vous',
        ],
        prereqs: ['Node.js v24.22.1', 'Instance MongoDB'],
      },
      railway: {
        tag: 'En un clic',
        time: '~3 min',
        description:
          'Déployez dans le cloud instantanément. Aucune installation locale, aucun Docker, aucun serveur à gérer.',
        steps: [
          'Cliquer sur le bouton de déploiement',
          'Connecter votre GitHub',
          "Définir les variables d'environnement",
        ],
        prereqs: ['Compte Railway', 'Compte GitHub'],
      },
    },
    tryDemo: {
      title: "Vous voulez simplement l'essayer ?",
      description:
        "Discutez dans la démo hébergée gratuite sur chat.librechat.ai. Aucune installation requise. Réservée à l'évaluation, pas à la production.",
      newTab: "(s'ouvre dans un nouvel onglet)",
    },
    afterInstallationHeading: "Après l'installation",
    connectProviders: {
      title: 'Connecter des fournisseurs IA',
      description:
        'Ajoutez OpenRouter, Ollama, Deepseek, Groq et autres services compatibles OpenAI',
    },
    exploreFeatures: {
      title: 'Fonctionnalités',
      description: "Agents, MCP, recherche web, RAG, artefacts, génération d'images et plus encore",
    },
    exploreUserGuides: {
      title: 'Guides utilisateur',
      description:
        "Apprenez à utiliser les préréglages, les fournisseurs IA et à naviguer dans l'interface",
    },
  },
  featuresHub: {
    ariaLabel: 'Navigation des fonctionnalités',
    featuredHeading: 'À la une',
  },
  localInstallHub: {
    bundledHeading: 'Inclus avec Docker',
    bundledNote:
      'Docker Compose gère toutes les dépendances. Avec npm ou Helm, vous installez et configurez ces services séparément.',
    chooseMethodHeading: 'Choisir une méthode',
    difficulty: {
      Beginner: 'Débutant',
      Intermediate: 'Intermédiaire',
      Advanced: 'Avancé',
    },
    externalServicesRequired: 'Services externes requis',
    methods: {
      docker: {
        description:
          "Tout s'exécute dans des conteneurs. MongoDB, MeiliSearch, RAG API et Vector DB sont tous inclus automatiquement.",
      },
      npm: {
        description:
          'Exécutez LibreChat directement avec Node.js. Vous gérez vous-même les services externes comme MongoDB et MeiliSearch.',
      },
      helm: {
        description:
          'Déployez sur Kubernetes avec Helm. Idéal pour les clusters de production et les workflows infrastructure-as-code.',
      },
    },
    notRunningLocallyHeading: "Pas d'exécution en local ?",
    remoteHosting: {
      title: 'Hébergement distant',
      description: 'DigitalOcean, Railway, Azure et plus encore',
    },
    envConfig: {
      title: 'Configuration .env',
      description: "Guide détaillé pour les variables d'environnement",
    },
  },
  footer: {
    headings: {
      about: 'À propos',
      resources: 'Ressources',
      documentation: 'Documentation',
      blog: 'Blog',
      newsletter: 'Newsletter',
      legal: 'Mentions légales',
    },
    items: {
      about: 'À propos',
      contactUs: 'Nous contacter',
      features: 'Fonctionnalités',
      changelog: 'Journal des modifications',
      roadmap: 'Feuille de route',
      demo: 'Démo',
      status: 'Statut',
      getStarted: 'Commencer',
      localInstall: 'Installation locale',
      remoteInstall: 'Installation distante',
      blog: 'Blog',
      blogAuthors: 'Auteurs du blog',
      subscribe: "S'abonner",
      unsubscribe: 'Se désabonner',
      termsOfService: "Conditions d'utilisation",
      privacyPolicy: 'Politique de confidentialité',
      cookiePolicy: 'Politique relative aux cookies',
    },
  },
  toolkit: {
    credentials: {
      generate: 'Générer les identifiants',
      regenerate: 'Régénérer les identifiants',
      generateAria: 'Générer de nouveaux identifiants',
      regenerateAria: 'Régénérer les identifiants',
      regionAria: 'Identifiants générés',
      copy: 'Copier',
      copying: 'Copie...',
      copied: 'Copié',
      copyFailed: 'Échec de la copie',
      copyAria: 'Copier {label}',
      valueAria: 'Valeur de {label}',
      copyAll: 'Tout copier en .env',
      copiedAll: 'Copié dans le presse-papiers !',
      copyAllAria: 'Copier tous les identifiants sous forme de bloc .env',
      allCopiedStatus: 'Les 5 identifiants ont été copiés au format KEY=value',
      allCopyFailedStatus:
        'La copie dans le presse-papiers a échoué. Sélectionnez et copiez les valeurs manuellement.',
      emptyPrefix:
        'Cliquez sur le bouton ci-dessus pour générer des identifiants aléatoires sécurisés pour votre',
      emptySuffix: 'fichier.',
      hints: {
        CREDS_KEY: 'Clé de chiffrement des identifiants stockés',
        CREDS_IV: "Vecteur d'initialisation pour le chiffrement",
        JWT_SECRET: "Secret de signature des jetons d'accès",
        JWT_REFRESH_SECRET: "Secret de signature des jetons d'actualisation",
        MEILI_KEY: 'Clé maître MeiliSearch',
      },
    },
    yaml: {
      dropFile: 'Déposez le fichier YAML ici',
      placeholder: 'Collez le contenu de librechat.yaml ici, ou glissez-déposez un fichier...',
      empty:
        'Les résultats de validation apparaîtront ici dès que vous collerez ou déposerez du contenu YAML.',
      valid: 'Le YAML est valide !',
      clear: 'Effacer',
      clearAria: "Effacer l'éditeur",
      badIndentation:
        'Indentation incorrecte à la ligne {line}. Chaque entrée YAML doit être correctement indentée.',
      errorAtLine: '{reason} à la ligne {line}',
      unknownError: 'Erreur YAML inconnue',
    },
  },
  home: {
    metaTitle: 'LibreChat : l’alternative à ChatGPT open source et auto-hébergée',
    metaDescription:
      'Lancez votre propre chat IA avec OpenAI, Anthropic, Google et des modèles locaux. LibreChat est gratuit, open source et auto-hébergé, avec agents, MCP et authentification unique.',
    starOnGitHub: 'Mettre une étoile sur GitHub',
    starAria: 'Mettre une étoile à LibreChat sur GitHub — {count} étoiles',
    heroTitleTop: 'La plateforme IA',
    heroTitleBottom: 'open source',
    heroSubtitle:
      'LibreChat réunit toutes vos conversations IA dans une seule interface unifiée et personnalisable',
    getStarted: 'Commencer',
    getStartedAria: 'Commencer avec la documentation de LibreChat',
    tryDemo: 'Essayer la démo',
    tryDemoAria: 'Essayer la démo de LibreChat',
    desktopLightAlt: 'Interface bureau de LibreChat en mode clair',
    desktopDarkAlt: 'Interface bureau de LibreChat en mode sombre',
    mobileLightAlt: 'Interface mobile de LibreChat en mode clair',
    mobileDarkAlt: 'Interface mobile de LibreChat en mode sombre',
    trustedBy: 'Approuvé par des entreprises du monde entier',
    featuresHeading: 'Tout ce dont vous avez besoin',
    featuresSubtitle:
      'Des questions du quotidien aux projets ambitieux, tout dans un même espace de travail.',
    primaryActionsAria: 'Actions principales',
    features: {
      agents: {
        title: 'Agents',
        description:
          'Créez des agents spécialisés avec vos fichiers, outils, compétences réutilisables et sous-tâches déléguées.',
      },
      codeInterpreter: {
        title: 'Interpréteur de code',
        description: 'Exécutez du code dans plusieurs langages dans un environnement isolé',
      },
      models: {
        title: 'Modèles',
        description:
          'Réunissez les principaux fournisseurs d’IA et les modèles locaux dans un même espace de travail.',
      },
      artifacts: {
        title: 'Artefacts',
        description:
          'Transformez vos conversations en applications interactives, diagrammes et documents.',
      },
      search: {
        title: 'Recherche de messages',
        description: 'Retrouvez des messages et des sujets dans votre historique de conversations.',
      },
      mcp: {
        title: 'MCP',
        description:
          "Connectez-vous à n'importe quel outil ou service grâce à la prise en charge de Model Context Protocol",
      },
      memory: {
        title: 'Mémoire',
        description:
          'Contexte persistant entre les conversations pour que votre IA se souvienne de vous',
      },
      webSearch: {
        title: 'Recherche web',
        description:
          "Donnez à n'importe quel modèle un accès à Internet en temps réel avec recherche et reclassement intégrés",
      },
      authentication: {
        title: 'Authentification',
        description:
          "SSO prêt pour l'entreprise avec OAuth, SAML, LDAP et authentification à deux facteurs",
      },
      projects: {
        title: 'Projets',
        description: 'Organisez les conversations liées dans des espaces de projet personnels.',
      },
      skills: {
        title: 'Compétences',
        description:
          'Donnez aux agents des instructions, des références et des procédures réutilisables.',
      },
      subagents: {
        title: 'Sous-agents',
        description:
          'Déléguez des tâches ciblées à des agents spécialisés disposant de leur propre contexte.',
      },
    },
    learnMore: 'En savoir plus',
    communityHeading: 'Open source, porté par la communauté',
    communitySubtitle:
      "Rejoignez des milliers de développeurs et d'organisations qui construisent avec LibreChat",
    githubStars: 'Étoiles GitHub',
    dockerPulls: 'Téléchargements de conteneurs',
    contributors: 'Contributeurs',
    communityLinksAria: 'Liens de la communauté',
    githubAria: 'LibreChat sur GitHub',
    discordAria: 'LibreChat sur Discord',
    ctaHeading: 'Commencez à construire avec LibreChat',
    ctaSubtitle: 'Soyez opérationnel en quelques minutes grâce à notre guide de démarrage rapide',
    quickstartGuide: 'Guide de démarrage rapide',
    quickstartAria: 'Lire le guide de démarrage rapide',
  },
}
