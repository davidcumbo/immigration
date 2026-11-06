import { ACCESSIBILITY_UPDATED } from './dates';
import type { Lang, SitePage } from './types';

const pt: SitePage = {
  slug: 'accessibility',
  layout: 'legal',
  lang: 'pt',
  nav: 'Acessibilidade',
  navDescription: 'O que fazemos para que todas as pessoas usem a HIMMIH TRIP.',
  kicker: 'Legal',
  title: 'Declaração de Acessibilidade',
  intro: 'A HIMMIH TRIP existe para ajudar pessoas a mudar de país, e isso não pode depender das capacidades de ninguém. Aqui dizemos o que já fazemos, o que ainda não está bem e como nos pode ajudar a melhorar.',
  seo: {
    title: 'Declaração de Acessibilidade | HIMMIH TRIP',
    description: 'O compromisso da HIMMIH TRIP com a acessibilidade: o que já fazemos, as limitações conhecidas e como pedir ajuda ou comunicar uma barreira.',
  },
  updated: ACCESSIBILITY_UPDATED,
  summary: {
    title: 'Em resumo',
    points: [
      'O nosso objetivo é cumprir as Diretrizes de Acessibilidade para o Conteúdo da Web (WCAG) 2.1, nível AA.',
      'Ainda não fizemos uma auditoria externa independente, por isso não declaramos conformidade total.',
      'Temos texto que pode ir até 200%, contraste alto, foco visível no teclado, menos animação quando a pede e cinco idiomas.',
      'Há limitações conhecidas, listadas abaixo. Se encontrar uma barreira, diga-nos: responde-lhe uma pessoa.',
    ],
  },
  sections: [
    {
      id: 'commitment',
      heading: 'O nosso compromisso',
      blocks: [
        { type: 'p', text: 'Queremos que a HIMMIH TRIP seja utilizável por todas as pessoas, independentemente das suas capacidades visuais, auditivas, motoras ou cognitivas, do dispositivo que usam ou da qualidade da sua ligação. Trabalhamos para alinhar o site e as aplicações com as WCAG 2.1, nível AA.' },
        { type: 'note', tone: 'info', title: 'Estado de conformidade', text: 'A HIMMIH TRIP está **parcialmente conforme** com as WCAG 2.1 AA. Fazemos verificações internas e corrigimos o que encontramos, mas não encomendámos ainda uma auditoria externa independente. As exceções que conhecemos estão na secção «Limitações conhecidas».' },
      ],
    },
    {
      id: 'features',
      heading: 'O que já fazemos',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Tamanho do texto', text: 'Em Definições › Acessibilidade, o texto pode ir de 100% a 200% sem mudar o resto do ecrã, e o espaço de leitura abre linhas, letras e palavras.' },
            { title: 'Contraste', text: 'Texto claro sobre fundos escuros e texto escuro sobre os botões, escolhidos para uma leitura nítida. Há um contraste alto em Definições › Acessibilidade, que também se liga quando o dispositivo pede mais contraste, e quatro aspetos em Aparência: escuro, claro, Pink e preto e branco.' },
            { title: 'Teclado', text: 'A maior parte das ações pode ser feita com Tab, Shift+Tab, Enter, Espaço e Esc, com um contorno de foco visível nos elementos interativos.' },
            { title: 'Leitores de ecrã', text: 'Usamos HTML semântico, etiquetas nos campos de formulário e regiões ARIA que anunciam estados e erros, como mensagens de sucesso ou de falha.' },
            { title: 'Menos movimento', text: 'Respeitamos a definição do sistema que pede menos animação, e há um interruptor próprio em Definições › Acessibilidade.' },
            { title: 'Idioma', text: 'O site está em português, inglês, francês, espanhol e suaíli, e o idioma da página é declarado para os leitores de ecrã.' },
          ],
        },
      ],
    },
    {
      id: 'limitations',
      heading: 'Limitações conhecidas',
      blocks: [
        { type: 'p', text: 'Estas são as barreiras que conhecemos hoje. Trabalhamos para as reduzir.' },
        {
          type: 'ul',
          items: [
            'Em alguns dispositivos móveis, o zoom por gesto de pinça está limitado; em alternativa, o texto pode ir até 200% em Definições › Acessibilidade.',
            'As fotografias e os vídeos publicados por membros podem não ter descrição alternativa nem legendas. Os vídeos curtos e as sessões de vídeo em direto não têm legendas automáticas.',
            'Os mapas e algumas funções visuais, como a escolha de uma localização, dependem do rato ou do toque e podem não ser totalmente utilizáveis só com o teclado.',
            'Os documentos carregados por membros e organizações, como ficheiros PDF, podem não ser acessíveis.',
            'O conteúdo de terceiros incorporado, como os vídeos do YouTube, segue a acessibilidade desses fornecedores.',
          ],
        },
      ],
    },
    {
      id: 'technical',
      heading: 'Especificações técnicas',
      blocks: [
        { type: 'p', text: 'A acessibilidade da HIMMIH TRIP depende de HTML, CSS, JavaScript e WAI-ARIA. Estas tecnologias são necessárias para a conformidade com as WCAG e funcionam com os navegadores atuais e as tecnologias de apoio mais comuns.' },
      ],
    },
    {
      id: 'feedback',
      heading: 'Encontrou uma barreira? Fale connosco',
      blocks: [
        { type: 'p', text: 'Se não conseguir usar uma página ou uma função, ou se precisar de uma informação noutro formato, escreva-nos. Para podermos ajudar depressa, diga-nos:' },
        {
          type: 'ul',
          items: [
            'a página ou a função em que teve dificuldade;',
            'o que aconteceu e o que esperava que acontecesse;',
            'o dispositivo, o navegador e a tecnologia de apoio que usa, se quiser indicar.',
          ],
        },
        { type: 'contact', topic: 'accessibility' },
        { type: 'p', text: 'Respondemos o mais depressa possível. Se não conseguirmos resolver de imediato, indicamos uma alternativa para obter a informação ou o serviço. Se não ficar satisfeito com a resposta, pode contactar a entidade responsável pela acessibilidade digital no seu país.' },
      ],
    },
  ],
};

const en: SitePage = {
  slug: 'accessibility',
  layout: 'legal',
  lang: 'en',
  nav: 'Accessibility',
  navDescription: 'What we do so that everyone can use HIMMIH TRIP.',
  kicker: 'Legal',
  title: 'Accessibility Statement',
  intro: 'HIMMIH TRIP exists to help people move countries, and that cannot depend on anyone’s abilities. Here we say what we already do, what is not right yet and how you can help us improve.',
  seo: {
    title: 'Accessibility Statement | HIMMIH TRIP',
    description: 'HIMMIH TRIP’s commitment to accessibility: what we already do, the known limitations and how to ask for help or report a barrier.',
  },
  updated: ACCESSIBILITY_UPDATED,
  summary: {
    title: 'In short',
    points: [
      'Our goal is to meet the Web Content Accessibility Guidelines (WCAG) 2.1, level AA.',
      'We have not yet had an independent external audit, so we do not claim full conformance.',
      'We have text that can go up to 200%, high contrast, visible keyboard focus, less animation when you ask for it and five languages.',
      'There are known limitations, listed below. If you find a barrier, tell us: a person will answer.',
    ],
  },
  sections: [
    {
      id: 'commitment',
      heading: 'Our commitment',
      blocks: [
        { type: 'p', text: 'We want HIMMIH TRIP to be usable by everyone, whatever their visual, hearing, motor or cognitive abilities, the device they use or the quality of their connection. We work to align the website and apps with WCAG 2.1, level AA.' },
        { type: 'note', tone: 'info', title: 'Conformance status', text: 'HIMMIH TRIP is **partially conformant** with WCAG 2.1 AA. We run internal checks and fix what we find, but we have not yet commissioned an independent external audit. The exceptions we know about are in the “Known limitations” section.' },
      ],
    },
    {
      id: 'features',
      heading: 'What we already do',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Text size', text: 'In Settings › Accessibility, text can go from 100% to 200% without changing the rest of the screen, and reading spacing opens up lines, letters and words.' },
            { title: 'Contrast', text: 'Light text on dark backgrounds and dark text on the buttons, chosen for crisp reading. There is a high contrast setting in Settings › Accessibility, which also turns on when your device asks for more contrast, and four looks in Appearance: dark, light, Pink and black and white.' },
            { title: 'Keyboard', text: 'Most actions can be done with Tab, Shift+Tab, Enter, Space and Esc, with a visible focus outline on interactive elements.' },
            { title: 'Screen readers', text: 'We use semantic HTML, labels on form fields and ARIA regions that announce states and errors, such as success or failure messages.' },
            { title: 'Less motion', text: 'We respect the system setting that asks for less animation, and there is a switch of our own in Settings › Accessibility.' },
            { title: 'Language', text: 'The site is in Portuguese, English, French, Spanish and Swahili, and the page language is declared for screen readers.' },
          ],
        },
      ],
    },
    {
      id: 'limitations',
      heading: 'Known limitations',
      blocks: [
        { type: 'p', text: 'These are the barriers we know about today. We are working to reduce them.' },
        {
          type: 'ul',
          items: [
            'On some mobile devices, pinch-to-zoom is limited; instead, text can go up to 200% in Settings › Accessibility.',
            'Photos and videos posted by members may have no text alternative or captions. Short videos and live video sessions have no automatic captions.',
            'Maps and some visual features, such as choosing a location, rely on a mouse or touch and may not be fully usable with a keyboard alone.',
            'Documents uploaded by members and organizations, such as PDF files, may not be accessible.',
            'Embedded third-party content, such as YouTube videos, follows those providers’ accessibility.',
          ],
        },
      ],
    },
    {
      id: 'technical',
      heading: 'Technical specifications',
      blocks: [
        { type: 'p', text: 'HIMMIH TRIP’s accessibility relies on HTML, CSS, JavaScript and WAI-ARIA. These technologies are required for WCAG conformance and work with current browsers and the most common assistive technologies.' },
      ],
    },
    {
      id: 'feedback',
      heading: 'Found a barrier? Talk to us',
      blocks: [
        { type: 'p', text: 'If you cannot use a page or a feature, or you need information in another format, write to us. To help us act quickly, tell us:' },
        {
          type: 'ul',
          items: [
            'the page or feature where you had difficulty;',
            'what happened and what you expected to happen;',
            'the device, browser and assistive technology you use, if you wish to say.',
          ],
        },
        { type: 'contact', topic: 'accessibility' },
        { type: 'p', text: 'We reply as quickly as we can. If we cannot fix something straight away, we suggest an alternative way to get the information or service. If you are not satisfied with the answer, you can contact the body responsible for digital accessibility in your country.' },
      ],
    },
  ],
};

const fr: SitePage = {
  slug: 'accessibility',
  layout: 'legal',
  lang: 'fr',
  nav: 'Accessibilité',
  navDescription: "Ce que nous faisons pour que tout le monde puisse utiliser HIMMIH TRIP.",
  kicker: 'Mentions légales',
  title: "Déclaration d'accessibilité",
  intro: "HIMMIH TRIP existe pour aider les personnes à changer de pays, et cela ne peut dépendre des capacités de personne. Nous disons ici ce que nous faisons déjà, ce qui n'est pas encore bien et comment vous pouvez nous aider à nous améliorer.",
  seo: {
    title: "Déclaration d'accessibilité | HIMMIH TRIP",
    description: "L'engagement de HIMMIH TRIP en matière d'accessibilité : ce que nous faisons déjà, les limites connues et comment demander de l'aide ou signaler un obstacle.",
  },
  updated: ACCESSIBILITY_UPDATED,
  summary: {
    title: 'En bref',
    points: [
      "Notre objectif est de respecter les Règles pour l'accessibilité des contenus Web (WCAG) 2.1, niveau AA.",
      "Nous n'avons pas encore fait réaliser d'audit externe indépendant : nous ne déclarons donc pas de conformité totale.",
      "Nous avons un texte qui peut aller jusqu'à 200 %, un contraste élevé, un focus visible au clavier, moins d'animation quand vous le demandez et cinq langues.",
      "Il existe des limites connues, listées ci-dessous. Si vous rencontrez un obstacle, dites-le-nous : une personne vous répondra.",
    ],
  },
  sections: [
    {
      id: 'commitment',
      heading: 'Notre engagement',
      blocks: [
        { type: 'p', text: "Nous voulons que HIMMIH TRIP soit utilisable par tout le monde, quelles que soient les capacités visuelles, auditives, motrices ou cognitives, l'appareil utilisé ou la qualité de la connexion. Nous travaillons à aligner le site et les applications sur les WCAG 2.1, niveau AA." },
        { type: 'note', tone: 'info', title: 'État de conformité', text: "HIMMIH TRIP est **partiellement conforme** aux WCAG 2.1 AA. Nous effectuons des vérifications internes et corrigeons ce que nous trouvons, mais nous n'avons pas encore commandé d'audit externe indépendant. Les exceptions que nous connaissons figurent dans la section « Limites connues »." },
      ],
    },
    {
      id: 'features',
      heading: 'Ce que nous faisons déjà',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Taille du texte', text: 'Dans Paramètres › Accessibilité, le texte peut aller de 100 % à 200 % sans changer le reste de l\'écran, et l\'espacement de lecture aère les lignes, les lettres et les mots.' },
            { title: 'Contraste', text: 'Texte clair sur fond sombre et texte sombre sur les boutons, choisis pour une lecture nette. Un contraste élevé est disponible dans Paramètres › Accessibilité, qui s\'active aussi quand l\'appareil demande plus de contraste, et quatre apparences dans Apparence : sombre, clair, Pink et noir et blanc.' },
            { title: 'Clavier', text: "La plupart des actions peuvent se faire avec Tab, Maj+Tab, Entrée, Espace et Échap, avec un contour de focus visible sur les éléments interactifs." },
            { title: "Lecteurs d'écran", text: "Nous utilisons du HTML sémantique, des étiquettes sur les champs de formulaire et des régions ARIA qui annoncent les états et les erreurs, comme les messages de réussite ou d'échec." },
            { title: 'Moins de mouvement', text: 'Nous respectons le réglage du système qui demande moins d\'animation, et un interrupteur dédié se trouve dans Paramètres › Accessibilité.' },
            { title: 'Langue', text: "Le site est en portugais, anglais, français, espagnol et swahili, et la langue de la page est déclarée aux lecteurs d'écran." },
          ],
        },
      ],
    },
    {
      id: 'limitations',
      heading: 'Limites connues',
      blocks: [
        { type: 'p', text: "Voici les obstacles que nous connaissons aujourd'hui. Nous travaillons à les réduire." },
        {
          type: 'ul',
          items: [
            'Sur certains appareils mobiles, le zoom par pincement est limité ; à la place, le texte peut aller jusqu\'à 200 % dans Paramètres › Accessibilité.',
            "Les photos et vidéos publiées par des membres peuvent n'avoir ni alternative textuelle ni sous-titres. Les vidéos courtes et les sessions vidéo en direct n'ont pas de sous-titres automatiques.",
            "Les cartes et certaines fonctions visuelles, comme le choix d'un lieu, reposent sur la souris ou le toucher et peuvent ne pas être entièrement utilisables au clavier seul.",
            "Les documents téléversés par des membres et des organisations, comme les fichiers PDF, peuvent ne pas être accessibles.",
            "Les contenus de tiers intégrés, comme les vidéos YouTube, suivent l'accessibilité de ces fournisseurs.",
          ],
        },
      ],
    },
    {
      id: 'technical',
      heading: 'Spécifications techniques',
      blocks: [
        { type: 'p', text: "L'accessibilité de HIMMIH TRIP repose sur HTML, CSS, JavaScript et WAI-ARIA. Ces technologies sont nécessaires à la conformité aux WCAG et fonctionnent avec les navigateurs actuels et les technologies d'assistance les plus courantes." },
      ],
    },
    {
      id: 'feedback',
      heading: 'Un obstacle ? Parlez-nous-en',
      blocks: [
        { type: 'p', text: "Si vous ne parvenez pas à utiliser une page ou une fonction, ou si vous avez besoin d'une information dans un autre format, écrivez-nous. Pour que nous agissions vite, indiquez-nous :" },
        {
          type: 'ul',
          items: [
            'la page ou la fonction où vous avez eu une difficulté ;',
            "ce qui s'est passé et ce que vous attendiez ;",
            "l'appareil, le navigateur et la technologie d'assistance que vous utilisez, si vous le souhaitez.",
          ],
        },
        { type: 'contact', topic: 'accessibility' },
        { type: 'p', text: "Nous répondons aussi vite que possible. Si nous ne pouvons pas corriger tout de suite, nous proposons une autre façon d'obtenir l'information ou le service. Si la réponse ne vous satisfait pas, vous pouvez contacter l'organisme chargé de l'accessibilité numérique dans votre pays." },
      ],
    },
  ],
};

const es: SitePage = {
  slug: 'accessibility',
  layout: 'legal',
  lang: 'es',
  nav: 'Accesibilidad',
  navDescription: 'Lo que hacemos para que todas las personas puedan usar HIMMIH TRIP.',
  kicker: 'Legal',
  title: 'Declaración de accesibilidad',
  intro: 'HIMMIH TRIP existe para ayudar a las personas a cambiar de país, y eso no puede depender de las capacidades de nadie. Aquí decimos lo que ya hacemos, lo que aún no está bien y cómo puede ayudarnos a mejorar.',
  seo: {
    title: 'Declaración de accesibilidad | HIMMIH TRIP',
    description: 'El compromiso de HIMMIH TRIP con la accesibilidad: lo que ya hacemos, las limitaciones conocidas y cómo pedir ayuda o comunicar una barrera.',
  },
  updated: ACCESSIBILITY_UPDATED,
  summary: {
    title: 'En resumen',
    points: [
      'Nuestro objetivo es cumplir las Pautas de Accesibilidad para el Contenido Web (WCAG) 2.1, nivel AA.',
      'Aún no hemos encargado una auditoría externa independiente, por lo que no declaramos conformidad total.',
      'Tenemos texto que puede llegar al 200 %, contraste alto, foco visible con el teclado, menos animación cuando la pides y cinco idiomas.',
      'Hay limitaciones conocidas, indicadas abajo. Si encuentra una barrera, díganoslo: le responderá una persona.',
    ],
  },
  sections: [
    {
      id: 'commitment',
      heading: 'Nuestro compromiso',
      blocks: [
        { type: 'p', text: 'Queremos que HIMMIH TRIP pueda ser usada por todas las personas, sean cuales sean sus capacidades visuales, auditivas, motoras o cognitivas, el dispositivo que usen o la calidad de su conexión. Trabajamos para alinear el sitio y las aplicaciones con las WCAG 2.1, nivel AA.' },
        { type: 'note', tone: 'info', title: 'Estado de conformidad', text: 'HIMMIH TRIP es **parcialmente conforme** con las WCAG 2.1 AA. Hacemos comprobaciones internas y corregimos lo que encontramos, pero aún no hemos encargado una auditoría externa independiente. Las excepciones que conocemos están en la sección «Limitaciones conocidas».' },
      ],
    },
    {
      id: 'features',
      heading: 'Lo que ya hacemos',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Tamaño del texto', text: 'En Configuración › Accesibilidad, el texto puede ir del 100 % al 200 % sin cambiar el resto de la pantalla, y el espacio de lectura separa más las líneas, las letras y las palabras.' },
            { title: 'Contraste', text: 'Texto claro sobre fondos oscuros y texto oscuro sobre los botones, elegidos para una lectura nítida. Hay un contraste alto en Configuración › Accesibilidad, que también se activa cuando el dispositivo pide más contraste, y cuatro aspectos en Apariencia: oscuro, claro, Pink y blanco y negro.' },
            { title: 'Teclado', text: 'La mayoría de las acciones se pueden hacer con Tab, Mayús+Tab, Intro, Espacio y Esc, con un contorno de foco visible en los elementos interactivos.' },
            { title: 'Lectores de pantalla', text: 'Usamos HTML semántico, etiquetas en los campos de formulario y regiones ARIA que anuncian estados y errores, como los mensajes de éxito o de fallo.' },
            { title: 'Menos movimiento', text: 'Respetamos el ajuste del sistema que pide menos animación, y hay un interruptor propio en Configuración › Accesibilidad.' },
            { title: 'Idioma', text: 'El sitio está en portugués, inglés, francés, español y suajili, y el idioma de la página se declara para los lectores de pantalla.' },
          ],
        },
      ],
    },
    {
      id: 'limitations',
      heading: 'Limitaciones conocidas',
      blocks: [
        { type: 'p', text: 'Estas son las barreras que conocemos hoy. Trabajamos para reducirlas.' },
        {
          type: 'ul',
          items: [
            'En algunos dispositivos móviles, el zoom con el gesto de pellizco está limitado; en su lugar, el texto puede llegar al 200 % en Configuración › Accesibilidad.',
            'Las fotografías y los vídeos publicados por miembros pueden no tener descripción alternativa ni subtítulos. Los vídeos cortos y las sesiones de vídeo en directo no tienen subtítulos automáticos.',
            'Los mapas y algunas funciones visuales, como elegir una ubicación, dependen del ratón o del tacto y pueden no ser totalmente utilizables solo con el teclado.',
            'Los documentos subidos por miembros y organizaciones, como los archivos PDF, pueden no ser accesibles.',
            'El contenido de terceros incrustado, como los vídeos de YouTube, sigue la accesibilidad de esos proveedores.',
          ],
        },
      ],
    },
    {
      id: 'technical',
      heading: 'Especificaciones técnicas',
      blocks: [
        { type: 'p', text: 'La accesibilidad de HIMMIH TRIP depende de HTML, CSS, JavaScript y WAI-ARIA. Estas tecnologías son necesarias para la conformidad con las WCAG y funcionan con los navegadores actuales y las tecnologías de apoyo más comunes.' },
      ],
    },
    {
      id: 'feedback',
      heading: '¿Encontró una barrera? Háblenos',
      blocks: [
        { type: 'p', text: 'Si no puede usar una página o una función, o necesita una información en otro formato, escríbanos. Para que podamos actuar rápido, díganos:' },
        {
          type: 'ul',
          items: [
            'la página o la función en la que tuvo dificultad;',
            'qué pasó y qué esperaba que pasara;',
            'el dispositivo, el navegador y la tecnología de apoyo que usa, si quiere indicarlo.',
          ],
        },
        { type: 'contact', topic: 'accessibility' },
        { type: 'p', text: 'Respondemos lo antes posible. Si no podemos resolverlo de inmediato, proponemos una alternativa para obtener la información o el servicio. Si no queda satisfecho con la respuesta, puede dirigirse al organismo responsable de la accesibilidad digital en su país.' },
      ],
    },
  ],
};

const sw: SitePage = {
  slug: 'accessibility',
  layout: 'legal',
  lang: 'sw',
  nav: 'Ufikivu',
  navDescription: 'Tunachofanya ili kila mtu aweze kutumia HIMMIH TRIP.',
  kicker: 'Kisheria',
  title: 'Taarifa ya Ufikivu',
  intro: 'HIMMIH TRIP ipo kusaidia watu kuhamia nchi nyingine, na hilo haliwezi kutegemea uwezo wa mtu yeyote. Hapa tunaeleza tunachokifanya tayari, kisichokaa sawa bado na jinsi unavyoweza kutusaidia kuboresha.',
  seo: {
    title: 'Taarifa ya Ufikivu | HIMMIH TRIP',
    description: 'Ahadi ya HIMMIH TRIP kuhusu ufikivu: tunachokifanya tayari, mapungufu yanayojulikana na jinsi ya kuomba msaada au kuripoti kizuizi.',
  },
  updated: ACCESSIBILITY_UPDATED,
  summary: {
    title: 'Kwa ufupi',
    points: [
      'Lengo letu ni kukidhi Miongozo ya Ufikivu wa Maudhui ya Wavuti (WCAG) 2.1, kiwango AA.',
      'Bado hatujafanyiwa ukaguzi huru wa nje, kwa hiyo hatudai kukidhi kikamilifu.',
      'Tuna maandishi yanayoweza kufikia 200%, utofautishaji wa juu, mwangaza wa kibodi unaoonekana, uhuishaji mdogo unapouomba na lugha tano.',
      'Kuna mapungufu yanayojulikana, yaliyoorodheshwa hapa chini. Ukikutana na kizuizi, tuambie: mtu atakujibu.',
    ],
  },
  sections: [
    {
      id: 'commitment',
      heading: 'Ahadi yetu',
      blocks: [
        { type: 'p', text: 'Tunataka HIMMIH TRIP iweze kutumiwa na kila mtu, bila kujali uwezo wake wa kuona, kusikia, kutembea au kufikiri, kifaa anachotumia au ubora wa muunganisho wake. Tunafanya kazi ili tovuti na programu ziendane na WCAG 2.1, kiwango AA.' },
        { type: 'note', tone: 'info', title: 'Hali ya ukidhi', text: 'HIMMIH TRIP **inakidhi kwa sehemu** WCAG 2.1 AA. Tunafanya ukaguzi wa ndani na kurekebisha tunachokipata, lakini bado hatujaagiza ukaguzi huru wa nje. Tofauti tunazozijua ziko katika sehemu ya “Mapungufu yanayojulikana”.' },
      ],
    },
    {
      id: 'features',
      heading: 'Tunachokifanya tayari',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Ukubwa wa maandishi', text: 'Katika Mipangilio › Ufikivu, maandishi yanaweza kuwa kati ya 100% na 200% bila kubadilisha sehemu nyingine ya skrini, na nafasi ya kusoma huongeza nafasi kati ya mistari, herufi na maneno.' },
            { title: 'Utofautishaji', text: 'Maandishi angavu juu ya mandharinyuma meusi na maandishi meusi juu ya vitufe, yaliyochaguliwa kwa usomaji ulio wazi. Kuna utofautishaji wa juu katika Mipangilio › Ufikivu, unaowashwa pia kifaa chako kinapoomba utofautishaji zaidi, na mionekano minne katika Mwonekano: giza, mwanga, Pink na nyeusi na nyeupe.' },
            { title: 'Kibodi', text: 'Vitendo vingi vinaweza kufanywa kwa Tab, Shift+Tab, Enter, Space na Esc, pamoja na mstari wa mwangaza unaoonekana kwenye vipengele shirikishi.' },
            { title: 'Visoma skrini', text: 'Tunatumia HTML yenye maana, lebo kwenye sehemu za fomu na maeneo ya ARIA yanayotangaza hali na makosa, kama vile ujumbe wa mafanikio au wa kushindwa.' },
            { title: 'Mwendo mdogo', text: 'Tunaheshimu mpangilio wa mfumo unaoomba uhuishaji mdogo, na kuna swichi yetu wenyewe katika Mipangilio › Ufikivu.' },
            { title: 'Lugha', text: 'Tovuti iko kwa Kireno, Kiingereza, Kifaransa, Kihispania na Kiswahili, na lugha ya ukurasa inatangazwa kwa visoma skrini.' },
          ],
        },
      ],
    },
    {
      id: 'limitations',
      heading: 'Mapungufu yanayojulikana',
      blocks: [
        { type: 'p', text: 'Hivi ndivyo vizuizi tunavyovijua leo. Tunafanya kazi kuvipunguza.' },
        {
          type: 'ul',
          items: [
            'Kwenye baadhi ya vifaa vya mkononi, kukuza kwa vidole viwili kumewekewa kikomo; badala yake, maandishi yanaweza kufikia 200% katika Mipangilio › Ufikivu.',
            'Picha na video zinazochapishwa na wanachama huenda zisiwe na maelezo mbadala ya maandishi wala manukuu. Video fupi na vipindi vya video vya moja kwa moja havina manukuu ya kiotomatiki.',
            'Ramani na baadhi ya vipengele vya kuona, kama kuchagua mahali, vinategemea kipanya au mguso na huenda visitumike kikamilifu kwa kibodi pekee.',
            'Nyaraka zinazopakiwa na wanachama na mashirika, kama faili za PDF, huenda zisifikike.',
            'Maudhui ya wahusika wengine yaliyopachikwa, kama video za YouTube, yanafuata ufikivu wa watoa huduma hao.',
          ],
        },
      ],
    },
    {
      id: 'technical',
      heading: 'Vipimo vya kiufundi',
      blocks: [
        { type: 'p', text: 'Ufikivu wa HIMMIH TRIP unategemea HTML, CSS, JavaScript na WAI-ARIA. Teknolojia hizi zinahitajika kwa ukidhi wa WCAG na zinafanya kazi na vivinjari vya sasa na teknolojia saidizi zinazotumika zaidi.' },
      ],
    },
    {
      id: 'feedback',
      heading: 'Umekutana na kizuizi? Zungumza nasi',
      blocks: [
        { type: 'p', text: 'Ikiwa huwezi kutumia ukurasa au kipengele, au unahitaji taarifa katika muundo mwingine, tuandikie. Ili kutusaidia kuchukua hatua haraka, tuambie:' },
        {
          type: 'ul',
          items: [
            'ukurasa au kipengele ulipopata shida;',
            'kilichotokea na ulichotarajia kitokee;',
            'kifaa, kivinjari na teknolojia saidizi unayotumia, ukipenda kusema.',
          ],
        },
        { type: 'contact', topic: 'accessibility' },
        { type: 'p', text: 'Tunajibu haraka kadiri tuwezavyo. Ikiwa hatuwezi kurekebisha kitu mara moja, tunapendekeza njia mbadala ya kupata taarifa au huduma. Ikiwa hujaridhika na jibu, unaweza kuwasiliana na chombo kinachohusika na ufikivu wa kidijitali katika nchi yako.' },
      ],
    },
  ],
};

export const ACCESSIBILITY: Record<Lang, SitePage> = { pt, en, fr, es, sw };
