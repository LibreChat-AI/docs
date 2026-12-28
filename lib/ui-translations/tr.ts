import type { UIStrings } from '@/lib/ui-i18n'
import { RECOMMENDED_NODE_LABEL } from '@/lib/versions'

export const tr: UIStrings = {
  nav: {
    docs: 'Dokümantasyon',
    blog: 'Blog',
    changelog: 'Değişiklik günlüğü',
    discord: 'Discord',
    joinDiscord: "Discord'a katıl",
  },
  pageActions: {
    copyMarkdown: "Markdown'ı kopyala",
    copying: 'Kopyalanıyor...',
    copied: 'Kopyalandı!',
    copyFailed: 'Kopyalama başarısız',
    copyMarkdownAria: 'Sayfayı Markdown olarak kopyala',
    open: 'Aç',
    openAria: 'Sayfayı harici araçlarda aç',
    openInGitHub: "GitHub'da aç",
    openInLibreChat: "LibreChat'te aç",
    openInChatGPT: "ChatGPT'de aç",
    openInClaude: "Claude'da aç",
    openInGemini: "Gemini'de aç",
    openInPerplexity: "Perplexity'de aç",
    openInCursor: "Cursor'da aç",
  },
  feedback: {
    question: 'Bu rehber nasıl?',
    good: 'İyi',
    bad: 'Kötü',
    thanks: 'Geri bildiriminiz için teşekkürler!',
    submitAgain: 'Tekrar gönder',
    placeholder: 'Ek geri bildirim var mı? (isteğe bağlı)',
    submit: 'Gönder',
    additionalAria: 'Ek geri bildirim',
  },
  version: {
    label: 'Sürüm',
    aria: 'Dokümantasyon sürümünü seç',
  },
  logoMenu: {
    openNewTab: 'Yeni sekmede aç',
    logoPng: 'Logo (png)',
    logoSvg: 'Logo (svg)',
    docsLogoPng: 'Dokümantasyon logosu (png)',
    docsLogoSvg: 'Dokümantasyon logosu (svg)',
  },
  common: {
    learnMore: 'Daha fazla bilgi',
    getStarted: 'Başla',
    readDocs: 'Dokümantasyonu oku',
    viewFullGuide: 'Tam rehberi görüntüle',
    recommended: 'Önerilen',
    prerequisites: 'Ön koşullar',
    commands: 'Komutlar',
    explore: 'Keşfet',
    resources: 'Kaynaklar',
  },
  resources: {
    changelog: { title: 'Değişiklik günlüğü', description: 'En son sürümler' },
    roadmap: { title: '2026 Yol Haritası', description: 'Planlananlar' },
    discord: { title: 'Discord', description: 'Yardım al' },
  },
  docsHub: {
    sections: {
      deploy: 'Dağıt',
      configure: 'Yapılandır',
      use: 'Kullan',
      contribute: 'Katkıda bulun',
    },
    items: {
      quickStart: {
        title: 'Hızlı Başlangıç',
        description: 'Docker, npm veya Railway ile LibreChat kurulumu',
      },
      local: { title: 'Yerel Kurulum', description: 'Docker, npm ve Helm Chart' },
      remote: { title: 'Uzak Hosting', description: 'DigitalOcean, Railway ve daha fazlası' },
      configuration: {
        title: 'Yapılandırma',
        description: 'Ortam değişkenleri, YAML ve kimlik doğrulama',
      },
      customEndpoints: {
        title: 'Özel Endpointler',
        description: 'Ollama, Deepseek, Groq ve daha fazlasını bağla',
      },
      features: { title: 'Özellikler', description: 'MCP, ajanlar, Code Interpreter, artifactler' },
      userGuides: {
        title: 'Kullanıcı Rehberleri',
        description: 'Presetler, ipuçları ve iyi uygulamalar',
      },
      development: {
        title: 'Geliştirme',
        description: 'Katkı, mimari ve hata ayıklama',
      },
    },
  },
  quickStartHub: {
    ariaLabel: 'Hızlı başlangıç rehberleri',
    methods: {
      docker: {
        tag: 'Önerilen',
        description: 'Her şey dahil — MongoDB, MeiliSearch ve RAG API otomatik olarak çalışır.',
        steps: [
          "Repository'yi klonla",
          ".env.example'ı .env olarak kopyala",
          'docker compose up çalıştır',
          'localhost:3080 adresini açın ve kaydolun',
        ],
        prereqs: ['Docker Desktop'],
      },
      npm: {
        tag: '',
        description: 'Node.js ile manuel kurulum. Ayrı MongoDB ve MeiliSearch örnekleri gerekir.',
        steps: [
          'Klonla ve bağımlılıkları yükle',
          ".env'yi yapılandır ve MongoDB'yi başlat",
          'npm run backend çalıştır',
          'localhost:3080 adresini açın ve kaydolun',
        ],
        prereqs: [RECOMMENDED_NODE_LABEL, 'MongoDB örneği'],
      },
      railway: {
        tag: 'Tek tık',
        description:
          'Anında buluta dağıtın. Yerel kurulum yok, Docker yok, yönetilecek sunucu yok.',
        steps: ['Dağıtım düğmesine tıkla', "GitHub'ını bağla", 'Ortam değişkenlerini ayarla'],
        prereqs: ['Railway hesabı', 'GitHub hesabı'],
      },
    },
    tryDemo: {
      title: 'Sadece denemek mi istiyorsunuz?',
      description:
        'chat.librechat.ai adresindeki ücretsiz barındırılan demoda sohbet edin. Kurulum gerekmez. Yalnızca değerlendirme amaçlıdır, üretim kullanımı için değildir.',
      newTab: '(yeni sekmede açılır)',
    },
    afterInstallationHeading: 'Kurulumdan sonra',
    connectProviders: {
      title: 'AI sağlayıcılarını bağla',
      description: 'OpenRouter, Ollama, Deepseek, Groq ve diğer OpenAI uyumlu servisleri ekle',
    },
    exploreFeatures: {
      title: 'Özellikler',
      description: 'Ajanlar, MCP, web arama, RAG, artifactler, görsel üretimi ve daha fazlası',
    },
    exploreUserGuides: {
      title: 'Kullanıcı Rehberleri',
      description:
        'Presetleri, AI sağlayıcılarını ve arayüzde gezinmeyi nasıl kullanacağınızı öğrenin',
    },
  },
  featuresHub: {
    ariaLabel: 'Özellik navigasyonu',
    featuredHeading: 'Öne çıkan',
  },
  localInstallHub: {
    bundledHeading: 'Docker ile birlikte',
    bundledNote:
      'Docker Compose tüm bağımlılıkları yönetir. npm veya Helm ile bu servisleri ayrı olarak kurar ve yapılandırırsınız.',
    chooseMethodHeading: 'Bir yöntem seçin',
    difficulty: {
      Beginner: 'Başlangıç',
      Intermediate: 'Orta',
      Advanced: 'İleri',
    },
    externalServicesRequired: 'Harici servisler gerekli',
    methods: {
      docker: {
        description:
          'Her şey containerlarda çalışır. MongoDB, MeiliSearch, RAG API ve Vector DB otomatik olarak dahildir.',
      },
      npm: {
        description:
          'LibreChat’i doğrudan Node.js ile çalıştırın. MongoDB ve MeiliSearch gibi harici servisleri siz yönetirsiniz.',
      },
      helm: {
        description:
          'Helm kullanarak Kubernetes üzerinde dağıtın. Üretim clusterları ve infrastructure-as-code iş akışları için en iyisi.',
      },
    },
    notRunningLocallyHeading: 'Yerelde çalıştırmıyor musunuz?',
    remoteHosting: {
      title: 'Uzak hosting',
      description: 'DigitalOcean, Railway, Azure ve daha fazlası',
    },
    envConfig: {
      title: '.env yapılandırması',
      description: 'Ortam değişkenleri için ayrıntılı rehber',
    },
  },
  footer: {
    headings: {
      about: 'Hakkında',
      resources: 'Kaynaklar',
      documentation: 'Dokümantasyon',
      blog: 'Blog',
      newsletter: 'Bülten',
      legal: 'Yasal',
    },
    items: {
      about: 'Hakkında',
      contactUs: 'Bize ulaşın',
      features: 'Özellikler',
      changelog: 'Değişiklik günlüğü',
      roadmap: 'Yol haritası',
      demo: 'Demo',
      status: 'Durum',
      getStarted: 'Başla',
      localInstall: 'Yerel kurulum',
      remoteInstall: 'Uzak kurulum',
      blog: 'Blog',
      blogAuthors: 'Blog yazarları',
      subscribe: 'Abone ol',
      unsubscribe: 'Abonelikten çık',
      termsOfService: 'Hizmet şartları',
      privacyPolicy: 'Gizlilik politikası',
      cookiePolicy: 'Çerez politikası',
    },
  },
  toolkit: {
    credentials: {
      generate: 'Kimlik bilgileri oluştur',
      regenerate: 'Yeniden oluştur',
      generateAria: 'Yeni kimlik bilgileri oluştur',
      regenerateAria: 'Kimlik bilgilerini yeniden oluştur',
      regionAria: 'Oluşturulan kimlik bilgileri',
      copy: 'Kopyala',
      copying: 'Kopyalanıyor...',
      copied: 'Kopyalandı',
      copyFailed: 'Kopyalama başarısız',
      copyAria: '{label} kopyala',
      valueAria: '{label} değeri',
      copyAll: 'Tümünü .env olarak kopyala',
      copiedAll: 'Panoya kopyalandı!',
      copyAllAria: 'Tüm kimlik bilgilerini .env bloğu olarak kopyala',
      allCopiedStatus: '5 kimlik bilgisinin tamamı KEY=value formatında kopyalandı',
      allCopyFailedStatus: 'Panoya kopyalama başarısız oldu. Değerleri seçip elle kopyalayın.',
      emptyPrefix:
        'Şunun için güvenli rastgele kimlik bilgileri oluşturmak üzere yukarıdaki düğmeye tıklayın:',
      emptySuffix: 'dosyası.',
      hints: {
        CREDS_KEY: 'Saklanan kimlik bilgileri için şifreleme anahtarı',
        CREDS_IV: 'Şifreleme için başlatma vektörü',
        JWT_SECRET: 'Erişim tokenlarını imzalama sırrı',
        JWT_REFRESH_SECRET: 'Yenileme tokenlarını imzalama sırrı',
        MEILI_KEY: 'MeiliSearch ana anahtarı',
      },
    },
    yaml: {
      dropFile: 'YAML dosyasını buraya bırakın',
      placeholder:
        'librechat.yaml içeriğini buraya yapıştırın veya bir dosyayı sürükleyip bırakın...',
      empty: 'YAML yapıştırdığınızda veya bıraktığınızda doğrulama sonuçları burada görünecek.',
      valid: 'YAML geçerli!',
      clear: 'Temizle',
      clearAria: 'Editörü temizle',
      badIndentation:
        '{line}. satırda hatalı girinti. YAML’deki her giriş düzgün girintilenmelidir.',
      errorAtLine: '{line}. satırda {reason}',
      unknownError: 'Bilinmeyen YAML hatası',
    },
  },
  home: {
    metaTitle: 'LibreChat: açık kaynaklı, kendi sunucunuzda ChatGPT alternatifi',
    metaDescription:
      'OpenAI, Anthropic, Google ve yerel modellerle kendi yapay zeka sohbetinizi çalıştırın. LibreChat ücretsiz, açık kaynaklı ve kendi sunucunuzda çalışır; ajanlar, MCP ve tek oturum açma sunar.',
    starOnGitHub: "GitHub'da yıldız ver",
    starAria: "GitHub'da LibreChat'e yıldız ver — {count} yıldız",
    heroTitleTop: 'Open-source',
    heroTitleBottom: 'AI platformu',
    heroSubtitle:
      'LibreChat, tüm AI konuşmalarınızı tek, birleşik ve özelleştirilebilir bir arayüzde toplar',
    getStarted: 'Başla',
    getStartedAria: 'LibreChat dokümantasyonu ile başla',
    tryDemo: 'Demoyu dene',
    tryDemoAria: 'LibreChat demosunu dene',
    desktopLightAlt: 'Açık modda LibreChat masaüstü arayüzü',
    desktopDarkAlt: 'Koyu modda LibreChat masaüstü arayüzü',
    mobileLightAlt: 'Açık modda LibreChat mobil arayüzü',
    mobileDarkAlt: 'Koyu modda LibreChat mobil arayüzü',
    trustedBy: 'Dünya genelindeki şirketler tarafından güveniliyor',
    featuresHeading: 'İhtiyacınız olan her şey',
    featuresSubtitle: 'Günlük sorulardan iddialı projelere, hepsi tek bir çalışma alanında.',
    primaryActionsAria: 'Birincil eylemler',
    features: {
      agents: {
        title: 'Ajanlar',
        description:
          'Dosyalarınız, araçlarınız, yeniden kullanılabilir yetenekleriniz ve devredilen alt görevlerle uzman temsilciler oluşturun.',
      },
      codeInterpreter: {
        title: 'Code Interpreter',
        description: 'Yalıtılmış bir ortamda birden fazla dilde kod çalıştırın',
      },
      models: {
        title: 'Modeller',
        description:
          'Önde gelen yapay zekâ sağlayıcılarını ve yerel modelleri tek bir çalışma alanında birleştirin.',
      },
      artifacts: {
        title: 'Artifactler',
        description: 'Sohbetleri etkileşimli uygulamalara, diyagramlara ve belgelere dönüştürün.',
      },
      search: {
        title: 'Mesaj Arama',
        description: 'Sohbet geçmişinizdeki mesajları ve konuları bulun.',
      },
      mcp: {
        title: 'MCP',
        description: 'Model Context Protocol desteği olan herhangi bir araç veya servise bağlanın',
      },
      memory: {
        title: 'Bellek',
        description: "AI'nızın sizi hatırlaması için konuşmalar arasında kalıcı bağlam",
      },
      webSearch: {
        title: 'Web arama',
        description:
          'Yerleşik arama ve reranking ile herhangi bir modele canlı internet erişimi verin',
      },
      authentication: {
        title: 'Kimlik doğrulama',
        description: 'OAuth, SAML, LDAP ve iki faktörlü kimlik doğrulama ile kurumsal SSO',
      },
      projects: {
        title: 'Projeler',
        description: 'İlgili sohbetleri kişisel proje çalışma alanlarında düzenleyin.',
      },
      skills: {
        title: 'Yetenekler',
        description:
          'Temsilcilere yeniden kullanılabilir talimatlar, referanslar ve iş akışları sağlayın.',
      },
      subagents: {
        title: 'Alt Temsilciler',
        description: 'Belirli görevleri kendi bağlamına sahip uzman temsilcilere devredin.',
      },
    },
    learnMore: 'Daha fazla bilgi',
    communityHeading: 'Open source, topluluk odaklı',
    communitySubtitle: 'LibreChat ile geliştiren binlerce geliştirici ve kuruluşa katılın',
    githubStars: 'GitHub yıldızları',
    dockerPulls: 'Konteyner İndirmeleri',
    contributors: 'Katkıda bulunanlar',
    communityLinksAria: 'Topluluk bağlantıları',
    githubAria: "GitHub'da LibreChat",
    discordAria: "Discord'da LibreChat",
    ctaHeading: 'LibreChat ile geliştirmeye başlayın',
    ctaSubtitle: 'Hızlı başlangıç rehberimizle kurulumu tamamlayın',
    quickstartGuide: 'Hızlı başlangıç rehberi',
    quickstartAria: 'Hızlı başlangıç rehberini oku',
  },
}
