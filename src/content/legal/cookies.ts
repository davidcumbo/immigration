import { COOKIES_UPDATED } from './dates';
import type { Lang, SitePage } from './types';

const pt: SitePage = {
  slug: 'cookies',
  layout: 'legal',
  lang: 'pt',
  nav: 'Política de Cookies',
  navDescription: 'O que guardamos no seu dispositivo e como o gerir.',
  kicker: 'Legal',
  title: 'Política de Cookies',
  intro: 'Esta página explica o que a HIMMIH guarda no seu navegador e no seu dispositivo, para quê e como pode apagar ou bloquear. Em immitrip.com não usamos cookies de publicidade nem de análise.',
  seo: {
    title: 'Política de Cookies | HIMMIH',
    description: 'O que a HIMMIH guarda no seu navegador: sessão, idioma e tema. Sem cookies de publicidade nem de análise de terceiros. Como gerir e apagar.',
  },
  updated: COOKIES_UPDATED,
  summary: {
    title: 'Em resumo',
    points: [
      'Guardamos apenas o necessário: a sessão, o idioma, o tema e uma cache para a aplicação abrir mais depressa.',
      'Não usamos cookies de publicidade, cookies de redes sociais nem ferramentas de análise de terceiros.',
      'Os cookies que definimos existem só nos portais HIMMIH Ads e HIMMIH Business, duram 12 horas e os scripts da página não os conseguem ler.',
      'Terminar a sessão apaga neste dispositivo a cache de dados, a conversa com o Panfilo.ai e a fila de publicações.',
      'Pode apagar ou bloquear tudo nas definições do navegador. Sem sessão guardada, terá de iniciar sessão de cada vez.',
    ],
  },
  sections: [
    {
      id: 'what',
      heading: 'O que são cookies e armazenamento local',
      blocks: [
        { type: 'p', text: 'Os cookies são pequenos ficheiros de texto que um site guarda no navegador. O armazenamento local (localStorage), a base de dados do navegador (IndexedDB) e a cache da aplicação fazem um trabalho parecido: guardam dados no seu dispositivo. Nesta política, «cookies» refere-se a todos estes.' },
        { type: 'p', text: 'Usamo-los para o site funcionar, manter a sua sessão iniciada e lembrar as suas escolhas. Não os usamos para o seguir noutros sites.' },
      ],
    },
    {
      id: 'used',
      heading: 'O que guardamos no seu dispositivo',
      blocks: [
        { type: 'p', text: 'Este é o resumo do que a HIMMIH guarda.' },
        {
          type: 'table',
          caption: 'Cookies e armazenamento usados pela HIMMIH',
          head: ['Nome', 'Tipo', 'Para quê', 'Duração'],
          rows: [
            ['edx-immigration-auth-token', 'Armazenamento local', 'Manter a sessão iniciada.', 'Até terminar a sessão'],
            ['language, theme e outras preferências de interface', 'Armazenamento local', 'Lembrar o idioma, o tema e outras escolhas que fez.', 'Até as apagar'],
            ['panfilo_chat_messages, panfilo_chat_mode, panfilo_chat_role', 'Armazenamento local', 'Guardar a conversa com o Panfilo.ai e as suas escolhas, só neste dispositivo.', 'Até terminar a sessão'],
            ['Cache de dados e fila de publicações', 'IndexedDB', 'Mostrar os ecrãs mais depressa e retomar o envio de vídeos interrompido.', 'Até terminar a sessão'],
            ['Service worker e cache da aplicação', 'Cache do navegador', 'Abrir a aplicação mais depressa e mostrar uma página quando não tem ligação.', 'Até as apagar ou a aplicação ser atualizada'],
            ['__Host-himmih_ads', 'Cookie, só em ads.immitrip.com', 'Manter a sessão no portal de anunciantes. HttpOnly, Secure e SameSite=Strict.', '12 horas'],
            ['__Host-himmih_business', 'Cookie, só em business.immitrip.com', 'Manter a sessão no portal de organizações. HttpOnly, Secure e SameSite=Strict.', '12 horas'],
            ['Cookie técnico da Cloudflare', 'Cookie, se existir', 'A Cloudflare, que protege o site, pode definir um cookie técnico de segurança para distinguir pessoas de robôs, por exemplo na verificação Turnstile. Não o identifica nem o segue.', 'Definida pela Cloudflare'],
          ],
        },
      ],
    },
    {
      id: 'not-used',
      heading: 'O que não usamos',
      blocks: [
        {
          type: 'ul',
          items: [
            'Cookies de publicidade ou de rastreamento entre sites.',
            'Ferramentas de análise de terceiros, como o Google Analytics ou os pixéis de redes sociais.',
            'Envio de medições de desempenho do seu navegador para terceiros.',
          ],
        },
      ],
    },
    {
      id: 'third-party',
      heading: 'Conteúdos de terceiros',
      blocks: [
        { type: 'p', text: 'Algumas páginas carregam conteúdos de terceiros: vídeos do YouTube, mapas (OpenStreetMap e MapTiler), bandeiras (FlagCDN), tipos de letra (Google Fonts) e a verificação anti-robô (Cloudflare Turnstile). Ao carregar um conteúdo, o fornecedor recebe o seu endereço IP e pode guardar os seus próprios cookies, segundo as suas políticas. Não controlamos esses cookies.' },
        { type: 'p', text: 'Quando paga por cartão, sai da HIMMIH para a página de pagamento da HandyPay e da Stripe, que podem definir os seus próprios cookies, segundo as suas políticas.' },
        { type: 'p', text: 'Veja a lista de prestadores na [Política de Privacidade](/privacy#sharing).' },
      ],
    },
    {
      id: 'consent',
      heading: 'Consentimento',
      blocks: [
        { type: 'p', text: 'O armazenamento que usamos é necessário para prestar o serviço que pediu ou para guardar as escolhas que faz. Por isso, nos termos das regras europeias sobre privacidade nas comunicações eletrónicas, não exige o seu consentimento prévio. Se vier a usar cookies não essenciais, pedimos o seu consentimento antes de os ativar e atualizamos esta página.' },
      ],
    },
    {
      id: 'manage',
      heading: 'Como apagar ou bloquear',
      blocks: [
        {
          type: 'ul',
          items: [
            'Terminar a sessão apaga neste dispositivo a cache de dados, a conversa com o Panfilo.ai e a fila de publicações.',
            'Nas definições do navegador pode ver, apagar ou bloquear os cookies e os dados do site de immitrip.com. Se bloquear o armazenamento local, não conseguirá manter a sessão iniciada.',
            'Pode mudar o idioma e o tema nas [Definições](/settings).',
            'Para remover o service worker e a cache da aplicação, apague os «dados do site» no navegador ou desinstale a aplicação.',
          ],
        },
      ],
    },
    {
      id: 'changes',
      heading: 'Alterações a esta política',
      blocks: [
        { type: 'p', text: 'Atualizamos esta página quando mudamos o que guardamos no seu dispositivo. A data da última atualização está no topo. Para saber como tratamos os dados pessoais em geral, leia a [Política de Privacidade](/privacy).' },
      ],
    },
    {
      id: 'contact',
      heading: 'Contacto',
      blocks: [{ type: 'contact', topic: 'privacy' }],
    },
  ],
};

const en: SitePage = {
  slug: 'cookies',
  layout: 'legal',
  lang: 'en',
  nav: 'Cookie Policy',
  navDescription: 'What we store on your device and how to manage it.',
  kicker: 'Legal',
  title: 'Cookie Policy',
  intro: 'This page explains what HIMMIH stores in your browser and on your device, why, and how you can delete or block it. On immitrip.com we use no advertising or analytics cookies.',
  seo: {
    title: 'Cookie Policy | HIMMIH',
    description: 'What HIMMIH stores in your browser: session, language and theme. No advertising or third-party analytics cookies. How to manage and delete it.',
  },
  updated: COOKIES_UPDATED,
  summary: {
    title: 'In short',
    points: [
      'We store only what is needed: your session, language, theme and a cache so the app opens faster.',
      'We use no advertising cookies, no social-media cookies and no third-party analytics tools.',
      'The cookies we set exist only on the HIMMIH Ads and HIMMIH Business portals, last 12 hours and cannot be read by scripts on the page.',
      'Signing out deletes the data cache, the Panfilo.ai conversation and the publishing queue from this device.',
      'You can delete or block everything in your browser settings. Without a stored session you will have to sign in each time.',
    ],
  },
  sections: [
    {
      id: 'what',
      heading: 'What cookies and local storage are',
      blocks: [
        { type: 'p', text: 'Cookies are small text files that a website stores in your browser. Local storage (localStorage), the browser database (IndexedDB) and the app cache do a similar job: they keep data on your device. In this policy, “cookies” means all of these.' },
        { type: 'p', text: 'We use them so the site works, to keep you signed in and to remember your choices. We do not use them to follow you on other sites.' },
      ],
    },
    {
      id: 'used',
      heading: 'What we store on your device',
      blocks: [
        { type: 'p', text: 'This is a summary of what HIMMIH stores.' },
        {
          type: 'table',
          caption: 'Cookies and storage used by HIMMIH',
          head: ['Name', 'Type', 'What for', 'Duration'],
          rows: [
            ['edx-immigration-auth-token', 'Local storage', 'Keep you signed in.', 'Until you sign out'],
            ['language, theme and other interface preferences', 'Local storage', 'Remember your language, theme and other choices.', 'Until you delete them'],
            ['panfilo_chat_messages, panfilo_chat_mode, panfilo_chat_role', 'Local storage', 'Keep the Panfilo.ai conversation and your choices, on this device only.', 'Until you sign out'],
            ['Data cache and publishing queue', 'IndexedDB', 'Show screens faster and resume interrupted video uploads.', 'Until you sign out'],
            ['Service worker and app cache', 'Browser cache', 'Open the app faster and show a page when you are offline.', 'Until you delete them or the app is updated'],
            ['__Host-himmih_ads', 'Cookie, only on ads.immitrip.com', 'Keep the session on the advertiser portal. HttpOnly, Secure and SameSite=Strict.', '12 hours'],
            ['__Host-himmih_business', 'Cookie, only on business.immitrip.com', 'Keep the session on the organization portal. HttpOnly, Secure and SameSite=Strict.', '12 hours'],
            ['Cloudflare technical cookie', 'Cookie, if present', 'Cloudflare, which protects the site, may set a technical security cookie to tell people from bots, for example in the Turnstile check. It does not identify or follow you.', 'Set by Cloudflare'],
          ],
        },
      ],
    },
    {
      id: 'not-used',
      heading: 'What we do not use',
      blocks: [
        {
          type: 'ul',
          items: [
            'Advertising or cross-site tracking cookies.',
            'Third-party analytics tools, such as Google Analytics or social-media pixels.',
            'Sending performance measurements from your browser to third parties.',
          ],
        },
      ],
    },
    {
      id: 'third-party',
      heading: 'Third-party content',
      blocks: [
        { type: 'p', text: 'Some pages load third-party content: YouTube videos, maps (OpenStreetMap and MapTiler), flags (FlagCDN), fonts (Google Fonts) and the anti-bot check (Cloudflare Turnstile). When content loads, the provider receives your IP address and may store its own cookies, under its own policies. We do not control those cookies.' },
        { type: 'p', text: 'When you pay by card you leave HIMMIH for the payment page of HandyPay and Stripe, which may set their own cookies under their own policies.' },
        { type: 'p', text: 'See the list of providers in the [Privacy Policy](/privacy#sharing).' },
      ],
    },
    {
      id: 'consent',
      heading: 'Consent',
      blocks: [
        { type: 'p', text: 'The storage we use is needed to provide the service you asked for or to keep the choices you make. For that reason, under the European rules on privacy in electronic communications, it does not require your prior consent. If we start using non-essential cookies, we will ask for your consent before turning them on and update this page.' },
      ],
    },
    {
      id: 'manage',
      heading: 'How to delete or block',
      blocks: [
        {
          type: 'ul',
          items: [
            'Signing out deletes the data cache, the Panfilo.ai conversation and the publishing queue from this device.',
            'In your browser settings you can see, delete or block the cookies and site data of immitrip.com. If you block local storage, you will not be able to stay signed in.',
            'You can change the language and theme in [Settings](/settings).',
            'To remove the service worker and the app cache, delete the “site data” in your browser or uninstall the app.',
          ],
        },
      ],
    },
    {
      id: 'changes',
      heading: 'Changes to this policy',
      blocks: [
        { type: 'p', text: 'We update this page when we change what we store on your device. The date of the last update is at the top. To learn how we handle personal data in general, read the [Privacy Policy](/privacy).' },
      ],
    },
    {
      id: 'contact',
      heading: 'Contact',
      blocks: [{ type: 'contact', topic: 'privacy' }],
    },
  ],
};

const fr: SitePage = {
  slug: 'cookies',
  layout: 'legal',
  lang: 'fr',
  nav: 'Politique de cookies',
  navDescription: 'Ce que nous conservons sur votre appareil et comment le gérer.',
  kicker: 'Mentions légales',
  title: 'Politique de cookies',
  intro: "Cette page explique ce que HIMMIH conserve dans votre navigateur et sur votre appareil, pourquoi, et comment le supprimer ou le bloquer. Sur immitrip.com, nous n'utilisons ni cookies publicitaires ni cookies d'analyse.",
  seo: {
    title: 'Politique de cookies | HIMMIH',
    description: "Ce que HIMMIH conserve dans votre navigateur : session, langue et thème. Aucun cookie publicitaire ni d'analyse tiers. Comment le gérer et le supprimer.",
  },
  updated: COOKIES_UPDATED,
  summary: {
    title: 'En bref',
    points: [
      "Nous ne conservons que le nécessaire : la session, la langue, le thème et un cache pour que l'application s'ouvre plus vite.",
      "Nous n'utilisons ni cookies publicitaires, ni cookies de réseaux sociaux, ni outils d'analyse tiers.",
      "Les cookies que nous définissons n'existent que sur les portails HIMMIH Ads et HIMMIH Business, durent 12 heures et ne peuvent pas être lus par les scripts de la page.",
      "Se déconnecter supprime de cet appareil le cache de données, la conversation avec Panfilo.ai et la file de publication.",
      "Vous pouvez tout supprimer ou bloquer dans les paramètres du navigateur. Sans session conservée, vous devrez vous connecter à chaque fois.",
    ],
  },
  sections: [
    {
      id: 'what',
      heading: 'Ce que sont les cookies et le stockage local',
      blocks: [
        { type: 'p', text: "Les cookies sont de petits fichiers texte qu'un site conserve dans le navigateur. Le stockage local (localStorage), la base de données du navigateur (IndexedDB) et le cache de l'application jouent un rôle semblable : ils conservent des données sur votre appareil. Dans cette politique, « cookies » désigne tous ces éléments." },
        { type: 'p', text: "Nous les utilisons pour que le site fonctionne, pour maintenir votre session et retenir vos choix. Nous ne les utilisons pas pour vous suivre sur d'autres sites." },
      ],
    },
    {
      id: 'used',
      heading: 'Ce que nous conservons sur votre appareil',
      blocks: [
        { type: 'p', text: 'Voici le résumé de ce que HIMMIH conserve.' },
        {
          type: 'table',
          caption: 'Cookies et stockage utilisés par HIMMIH',
          head: ['Nom', 'Type', 'Pour quoi', 'Durée'],
          rows: [
            ['edx-immigration-auth-token', 'Stockage local', 'Maintenir la session ouverte.', "Jusqu'à la déconnexion"],
            ['language, theme et autres préférences d\'interface', 'Stockage local', 'Retenir la langue, le thème et les autres choix que vous avez faits.', "Jusqu'à leur suppression"],
            ['panfilo_chat_messages, panfilo_chat_mode, panfilo_chat_role', 'Stockage local', 'Conserver la conversation avec Panfilo.ai et vos choix, sur cet appareil uniquement.', "Jusqu'à la déconnexion"],
            ["Cache de données et file de publication", 'IndexedDB', "Afficher les écrans plus vite et reprendre l'envoi de vidéos interrompu.", "Jusqu'à la déconnexion"],
            ["Service worker et cache de l'application", 'Cache du navigateur', "Ouvrir l'application plus vite et afficher une page hors connexion.", "Jusqu'à leur suppression ou à la mise à jour de l'application"],
            ['__Host-himmih_ads', 'Cookie, uniquement sur ads.immitrip.com', 'Maintenir la session sur le portail des annonceurs. HttpOnly, Secure et SameSite=Strict.', '12 heures'],
            ['__Host-himmih_business', 'Cookie, uniquement sur business.immitrip.com', 'Maintenir la session sur le portail des organisations. HttpOnly, Secure et SameSite=Strict.', '12 heures'],
            ['Cookie technique de Cloudflare', 'Cookie, le cas échéant', "Cloudflare, qui protège le site, peut définir un cookie technique de sécurité pour distinguer les personnes des robots, par exemple lors de la vérification Turnstile. Il ne vous identifie pas et ne vous suit pas.", 'Définie par Cloudflare'],
          ],
        },
      ],
    },
    {
      id: 'not-used',
      heading: 'Ce que nous n\'utilisons pas',
      blocks: [
        {
          type: 'ul',
          items: [
            'Les cookies publicitaires ou de suivi entre sites.',
            "Les outils d'analyse tiers, comme Google Analytics ou les pixels de réseaux sociaux.",
            "L'envoi à des tiers de mesures de performance de votre navigateur.",
          ],
        },
      ],
    },
    {
      id: 'third-party',
      heading: 'Contenus de tiers',
      blocks: [
        { type: 'p', text: "Certaines pages chargent des contenus de tiers : vidéos YouTube, cartes (OpenStreetMap et MapTiler), drapeaux (FlagCDN), polices (Google Fonts) et la vérification anti-robot (Cloudflare Turnstile). Au chargement d'un contenu, le fournisseur reçoit votre adresse IP et peut conserver ses propres cookies, selon ses politiques. Nous ne contrôlons pas ces cookies." },
        { type: 'p', text: "Lorsque vous payez par carte, vous quittez HIMMIH pour la page de paiement de HandyPay et de Stripe, qui peuvent définir leurs propres cookies, selon leurs politiques." },
        { type: 'p', text: 'Consultez la liste des prestataires dans la [Politique de confidentialité](/privacy#sharing).' },
      ],
    },
    {
      id: 'consent',
      heading: 'Consentement',
      blocks: [
        { type: 'p', text: "Le stockage que nous utilisons est nécessaire pour fournir le service demandé ou pour conserver les choix que vous faites. C'est pourquoi, selon les règles européennes sur la vie privée dans les communications électroniques, il ne requiert pas votre consentement préalable. Si nous venons à utiliser des cookies non essentiels, nous demanderons votre consentement avant de les activer et mettrons cette page à jour." },
      ],
    },
    {
      id: 'manage',
      heading: 'Comment supprimer ou bloquer',
      blocks: [
        {
          type: 'ul',
          items: [
            'Se déconnecter supprime de cet appareil le cache de données, la conversation avec Panfilo.ai et la file de publication.',
            "Dans les paramètres du navigateur, vous pouvez voir, supprimer ou bloquer les cookies et les données du site d'immitrip.com. Si vous bloquez le stockage local, vous ne pourrez pas rester connecté.",
            'Vous pouvez changer la langue et le thème dans les [Paramètres](/settings).',
            "Pour retirer le service worker et le cache de l'application, supprimez les « données du site » dans le navigateur ou désinstallez l'application.",
          ],
        },
      ],
    },
    {
      id: 'changes',
      heading: 'Modifications de cette politique',
      blocks: [
        { type: 'p', text: "Nous mettons cette page à jour lorsque nous changeons ce que nous conservons sur votre appareil. La date de la dernière mise à jour figure en haut. Pour savoir comment nous traitons les données personnelles en général, lisez la [Politique de confidentialité](/privacy)." },
      ],
    },
    {
      id: 'contact',
      heading: 'Contact',
      blocks: [{ type: 'contact', topic: 'privacy' }],
    },
  ],
};

const es: SitePage = {
  slug: 'cookies',
  layout: 'legal',
  lang: 'es',
  nav: 'Política de cookies',
  navDescription: 'Qué guardamos en su dispositivo y cómo gestionarlo.',
  kicker: 'Legal',
  title: 'Política de cookies',
  intro: 'Esta página explica qué guarda HIMMIH en su navegador y en su dispositivo, para qué y cómo puede borrarlo o bloquearlo. En immitrip.com no usamos cookies de publicidad ni de análisis.',
  seo: {
    title: 'Política de cookies | HIMMIH',
    description: 'Qué guarda HIMMIH en su navegador: sesión, idioma y tema. Sin cookies de publicidad ni de análisis de terceros. Cómo gestionarlo y borrarlo.',
  },
  updated: COOKIES_UPDATED,
  summary: {
    title: 'En resumen',
    points: [
      'Guardamos solo lo necesario: la sesión, el idioma, el tema y una caché para que la aplicación abra más rápido.',
      'No usamos cookies de publicidad, cookies de redes sociales ni herramientas de análisis de terceros.',
      'Las cookies que definimos existen solo en los portales HIMMIH Ads y HIMMIH Business, duran 12 horas y los scripts de la página no pueden leerlas.',
      'Cerrar sesión borra de este dispositivo la caché de datos, la conversación con Panfilo.ai y la cola de publicaciones.',
      'Puede borrar o bloquear todo en los ajustes del navegador. Sin sesión guardada, tendrá que iniciar sesión cada vez.',
    ],
  },
  sections: [
    {
      id: 'what',
      heading: 'Qué son las cookies y el almacenamiento local',
      blocks: [
        { type: 'p', text: 'Las cookies son pequeños archivos de texto que un sitio guarda en el navegador. El almacenamiento local (localStorage), la base de datos del navegador (IndexedDB) y la caché de la aplicación hacen un trabajo parecido: guardan datos en su dispositivo. En esta política, «cookies» se refiere a todos ellos.' },
        { type: 'p', text: 'Los usamos para que el sitio funcione, para mantener su sesión iniciada y para recordar sus elecciones. No los usamos para seguirle en otros sitios.' },
      ],
    },
    {
      id: 'used',
      heading: 'Qué guardamos en su dispositivo',
      blocks: [
        { type: 'p', text: 'Este es el resumen de lo que guarda HIMMIH.' },
        {
          type: 'table',
          caption: 'Cookies y almacenamiento que usa HIMMIH',
          head: ['Nombre', 'Tipo', 'Para qué', 'Duración'],
          rows: [
            ['edx-immigration-auth-token', 'Almacenamiento local', 'Mantener la sesión iniciada.', 'Hasta cerrar sesión'],
            ['language, theme y otras preferencias de interfaz', 'Almacenamiento local', 'Recordar el idioma, el tema y otras elecciones que haya hecho.', 'Hasta que las borre'],
            ['panfilo_chat_messages, panfilo_chat_mode, panfilo_chat_role', 'Almacenamiento local', 'Guardar la conversación con Panfilo.ai y sus elecciones, solo en este dispositivo.', 'Hasta cerrar sesión'],
            ['Caché de datos y cola de publicaciones', 'IndexedDB', 'Mostrar las pantallas más rápido y reanudar el envío de vídeos interrumpido.', 'Hasta cerrar sesión'],
            ['Service worker y caché de la aplicación', 'Caché del navegador', 'Abrir la aplicación más rápido y mostrar una página cuando no hay conexión.', 'Hasta que las borre o se actualice la aplicación'],
            ['__Host-himmih_ads', 'Cookie, solo en ads.immitrip.com', 'Mantener la sesión en el portal de anunciantes. HttpOnly, Secure y SameSite=Strict.', '12 horas'],
            ['__Host-himmih_business', 'Cookie, solo en business.immitrip.com', 'Mantener la sesión en el portal de organizaciones. HttpOnly, Secure y SameSite=Strict.', '12 horas'],
            ['Cookie técnica de Cloudflare', 'Cookie, si existe', 'Cloudflare, que protege el sitio, puede definir una cookie técnica de seguridad para distinguir personas de robots, por ejemplo en la verificación Turnstile. No le identifica ni le sigue.', 'La define Cloudflare'],
          ],
        },
      ],
    },
    {
      id: 'not-used',
      heading: 'Qué no usamos',
      blocks: [
        {
          type: 'ul',
          items: [
            'Cookies de publicidad o de seguimiento entre sitios.',
            'Herramientas de análisis de terceros, como Google Analytics o los píxeles de redes sociales.',
            'El envío a terceros de mediciones de rendimiento de su navegador.',
          ],
        },
      ],
    },
    {
      id: 'third-party',
      heading: 'Contenidos de terceros',
      blocks: [
        { type: 'p', text: 'Algunas páginas cargan contenidos de terceros: vídeos de YouTube, mapas (OpenStreetMap y MapTiler), banderas (FlagCDN), tipos de letra (Google Fonts) y la verificación antirrobot (Cloudflare Turnstile). Al cargar un contenido, el proveedor recibe su dirección IP y puede guardar sus propias cookies, según sus políticas. No controlamos esas cookies.' },
        { type: 'p', text: 'Cuando paga con tarjeta, sale de HIMMIH hacia la página de pago de HandyPay y de Stripe, que pueden definir sus propias cookies, según sus políticas.' },
        { type: 'p', text: 'Consulte la lista de proveedores en la [Política de privacidad](/privacy#sharing).' },
      ],
    },
    {
      id: 'consent',
      heading: 'Consentimiento',
      blocks: [
        { type: 'p', text: 'El almacenamiento que usamos es necesario para prestar el servicio que ha pedido o para guardar las elecciones que hace. Por ello, conforme a las normas europeas sobre privacidad en las comunicaciones electrónicas, no requiere su consentimiento previo. Si llegamos a usar cookies no esenciales, pediremos su consentimiento antes de activarlas y actualizaremos esta página.' },
      ],
    },
    {
      id: 'manage',
      heading: 'Cómo borrar o bloquear',
      blocks: [
        {
          type: 'ul',
          items: [
            'Cerrar sesión borra de este dispositivo la caché de datos, la conversación con Panfilo.ai y la cola de publicaciones.',
            'En los ajustes del navegador puede ver, borrar o bloquear las cookies y los datos del sitio de immitrip.com. Si bloquea el almacenamiento local, no podrá mantener la sesión iniciada.',
            'Puede cambiar el idioma y el tema en [Ajustes](/settings).',
            'Para quitar el service worker y la caché de la aplicación, borre los «datos del sitio» en el navegador o desinstale la aplicación.',
          ],
        },
      ],
    },
    {
      id: 'changes',
      heading: 'Cambios en esta política',
      blocks: [
        { type: 'p', text: 'Actualizamos esta página cuando cambiamos lo que guardamos en su dispositivo. La fecha de la última actualización figura arriba. Para saber cómo tratamos los datos personales en general, lea la [Política de privacidad](/privacy).' },
      ],
    },
    {
      id: 'contact',
      heading: 'Contacto',
      blocks: [{ type: 'contact', topic: 'privacy' }],
    },
  ],
};

export const COOKIES: Record<Lang, SitePage> = { pt, en, fr, es };
