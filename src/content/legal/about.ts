import { ABOUT_UPDATED } from './dates';
import type { Lang, SitePage } from './types';

const FOUNDER_PHOTO = '/people/david-cumbo.jpg';
const FOUNDER_PHOTO_SIZE = { width: 472, height: 591 } as const;

const pt: SitePage = {
  slug: 'about',
  layout: 'about',
  lang: 'pt',
  nav: 'Sobre nós',
  navDescription: 'Quem somos, o que fazemos e como protegemos a comunidade.',
  kicker: 'Quem somos',
  title: 'HIMMIH TRIP: a plataforma que acompanha quem muda de país',
  intro: 'A HIMMIH TRIP reúne num só lugar o que um migrante precisa para planear e viver a mudança: especialistas verificados, empregos publicados por organizações, alojamento, educação, um assistente de IA e uma comunidade de pessoas que já fizeram o mesmo caminho.',
  seo: {
    title: 'Sobre a HIMMIH TRIP | Plataforma de imigração e comunidade',
    description: 'A HIMMIH TRIP acompanha quem muda de país: especialistas verificados, empregos, alojamento, educação e uma comunidade de migrantes. Conheça a plataforma.',
  },
  updated: ABOUT_UPDATED,
  sections: [
    {
      id: 'what',
      heading: 'O que é a HIMMIH TRIP',
      blocks: [
        { type: 'p', text: 'A **HIMMIH TRIP** (também escrita HIMMIH TRIP e conhecida pelo endereço immitrip.com) é uma plataforma digital para quem planeia, ou já viveu, a mudança para outro país. Liga migrantes a especialistas em imigração, a organizações com vagas de emprego, a alojamento, a instituições de ensino e a comunidades de pessoas do mesmo país de origem e do mesmo destino.' },
        { type: 'p', text: 'A HIMMIH TRIP não é um escritório de advogados nem uma autoridade de imigração. Não presta aconselhamento jurídico nem garante vistos, empregos ou resultados. Ajuda a encontrar quem pode ajudar, a organizar o processo e a não o fazer sozinho.' },
      ],
    },
    {
      id: 'offer',
      heading: 'O que pode fazer na HIMMIH TRIP',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Comunidade', text: 'Perfis, histórias, vídeos curtos, mensagens diretas e comunidades por país de origem e de destino, para falar com quem já fez o mesmo caminho.' },
            { title: 'Especialistas', text: 'Um diretório de advogados, consultores, tradutores e outros profissionais independentes, com selo de verificação e marcação de consultas, incluindo por vídeo na própria plataforma.' },
            { title: 'Empregos', text: 'Vagas publicadas por organizações na própria plataforma (HIMMIH Talent). Não listamos anúncios de sites externos.' },
            { title: 'Alojamento e educação', text: 'Ofertas de alojamento, instituições de ensino, bolsas de estudo e mentoria para quem vai estudar ou viver fora.' },
            { title: 'Panfilo.ai e Painel de Relocação', text: 'Um assistente de IA e um painel com tarefas, orçamento, marcos e documentos, para saber o próximo passo. As respostas são informação geral, não aconselhamento jurídico.' },
            { title: 'Para organizações', text: 'O HIMMIH Business apoia organizações que contratam e que relocam colaboradores, e o HIMMIH Ads dá visibilidade a anunciantes.' },
          ],
        },
      ],
    },
    {
      id: 'how',
      heading: 'Como funciona',
      blocks: [
        {
          type: 'steps',
          items: [
            { title: 'Crie a sua conta', text: 'Indique o seu país de origem e o destino. Criar uma conta não custa nada e dá-lhe um perfil e um painel para o seu processo.' },
            { title: 'Planeie com apoio', text: 'Use o Painel de Relocação e o Panfilo.ai para organizar tarefas, documentos e orçamento e para saber o que fazer a seguir.' },
            { title: 'Ligue-se às pessoas certas', text: 'Encontre especialistas verificados, comunidades do seu destino, empregos e alojamento, e fale diretamente com eles.' },
            { title: 'Confirme nas fontes oficiais', text: 'Antes de decidir, confirme sempre junto das autoridades do país de destino. A HIMMIH TRIP orienta; o processo e a decisão são seus.' },
          ],
        },
      ],
    },
    {
      id: 'trust',
      heading: 'Como protegemos a comunidade',
      blocks: [
        {
          type: 'ul',
          items: [
            '**Selo de verificação.** A nossa equipa analisa os elementos que um especialista ou uma organização submete, como identificação legal, número de registo profissional, website e localização, antes de atribuir o selo. O selo não garante resultados: confirme sempre as credenciais.',
            '**Moderação e denúncias.** Pode denunciar conteúdos e bloquear contas. A equipa analisa os casos e remove o que viola as regras da comunidade.',
            '**Contra burlas.** A HIMMIH TRIP nunca lhe pede a palavra-passe nem códigos de verificação. Desconfie de pedidos de pagamento urgentes ou diferentes do combinado.',
            '**Só vagas da plataforma.** Os empregos que vê são publicados por organizações na HIMMIH TRIP. Não importamos anúncios de sites externos.',
            '**Privacidade.** Não vendemos os seus dados pessoais. Leia a [Política de Privacidade](/privacy).',
          ],
        },
      ],
    },
    {
      id: 'founder',
      heading: 'Quem está por trás',
      blocks: [
        {
          type: 'person',
          name: 'David Cumbo',
          role: 'Fundador e CEO',
          text: 'David Cumbo, conhecido na comunidade como D.C, criou a HIMMIH TRIP para transformar um processo burocrático e fragmentado num ambiente digital seguro, ágil e centrado nas pessoas.',
          quote: 'A HIMMIH TRIP nasceu do propósito de garantir que nenhum imigrante enfrente os desafios da expatriação sem apoio, clareza e dignidade. Criamos uma bússola segura para conectar pessoas a novas oportunidades.',
          image: { src: FOUNDER_PHOTO, alt: 'David Cumbo (D.C), fundador da HIMMIH TRIP', ...FOUNDER_PHOTO_SIZE },
        },
      ],
    },
    {
      id: 'mission',
      heading: 'Missão, visão e valores',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Missão', text: 'Simplificar e proteger cada etapa da mudança de país, com tecnologia transparente, especialistas verificados e o apoio de uma comunidade.' },
            { title: 'Visão', text: 'Ser o ponto de partida de confiança para qualquer pessoa que planeie viver, trabalhar ou estudar noutro país.' },
            { title: 'Confiança e rigor', text: 'Informação com fontes oficiais, processos claros, proteção dos dados e nenhuma promessa que não possamos cumprir.' },
            { title: 'Comunidade', text: 'Ajuda mútua entre migrantes, residentes e profissionais qualificados, com respeito por todas as pessoas.' },
          ],
        },
      ],
    },
    {
      id: 'timeline',
      heading: 'A nossa trajetória',
      blocks: [
        {
          type: 'timeline',
          items: [
            { year: '2024', title: 'Nasce a HIMMIH TRIP', text: 'David Cumbo funda a HIMMIH TRIP com a visão de humanizar a mudança de país e de ligar migrantes.' },
            { year: '2025', title: 'O ecossistema cresce', text: 'A plataforma junta alojamento, empregos, comunidades em tempo real e ligação a especialistas.' },
            { year: '2026', title: 'Relocação e organizações', text: 'O Painel de Relocação, o HIMMIH Business e o HIMMIH Ads alargam a plataforma a organizações e a anunciantes.' },
          ],
        },
      ],
    },
    {
      id: 'faq',
      heading: 'Perguntas frequentes',
      blocks: [
        {
          type: 'faq',
          items: [
            { q: 'O que é a HIMMIH TRIP?', a: 'A HIMMIH TRIP (também HIMMIH TRIP, em immitrip.com) é uma plataforma que acompanha quem muda de país. Liga migrantes a especialistas, empregos, alojamento, educação e comunidades.' },
            { q: 'A HIMMIH TRIP é gratuita?', a: 'Criar uma conta e usar a comunidade não tem custo. Algumas funções de IA têm limites de utilização ou consomem créditos. O preço das consultas combina-se diretamente com o especialista.' },
            { q: 'A HIMMIH TRIP dá aconselhamento jurídico ou garante vistos?', a: 'Não. A HIMMIH TRIP é uma plataforma de ligação e de informação geral: não presta aconselhamento jurídico, não é uma autoridade de imigração e não garante vistos, empregos nem resultados. Para decisões legais, fale com um profissional habilitado e confirme nas fontes oficiais.' },
            { q: 'Como sei que um especialista é de confiança?', a: 'Os especialistas com o selo de verificação foram analisados pela nossa equipa. O selo mostra que os elementos submetidos foram verificados, mas não garante resultados: confirme sempre as credenciais e combine o preço antes de pagar.' },
            { q: 'As vagas de emprego são reais?', a: 'As vagas são publicadas por organizações na própria plataforma (HIMMIH Talent). Não mostramos anúncios de sites externos. Desconfie de qualquer pedido de dinheiro para conseguir um emprego e denuncie-o.' },
            { q: 'Em que idiomas e países funciona?', a: 'A HIMMIH TRIP está disponível em português, inglês, francês, espanhol e suaíli, e a comunidade reúne pessoas de vários países de origem e de destino.' },
            { q: 'Posso eliminar a minha conta?', a: 'Sim. Escreva a partir do e-mail da conta para [privacy@immigration7.com](mailto:privacy@immigration7.com) e a equipa trata o pedido. Veja a [Política de Privacidade](/privacy).' },
          ],
        },
      ],
    },
    {
      id: 'contact',
      heading: 'Contacto',
      blocks: [
        { type: 'contact', topic: 'support' },
        { type: 'p', text: 'Para questões legais, de privacidade ou de acessibilidade, veja os contactos nos [Termos de Serviço](/terms), na [Política de Privacidade](/privacy) e na [Declaração de Acessibilidade](/accessibility).' },
      ],
    },
  ],
};

const en: SitePage = {
  slug: 'about',
  layout: 'about',
  lang: 'en',
  nav: 'About us',
  navDescription: 'Who we are, what we do and how we protect the community.',
  kicker: 'Who we are',
  title: 'HIMMIH TRIP: the platform that walks with you when you move country',
  intro: 'HIMMIH TRIP brings together in one place what a migrant needs to plan and live the move: verified specialists, jobs posted by organizations, housing, education, an AI assistant and a community of people who have walked the same path.',
  seo: {
    title: 'About HIMMIH TRIP | Immigration platform and community',
    description: 'HIMMIH TRIP walks with you when you move country: verified specialists, jobs, housing, education and a community of migrants. Get to know the platform.',
  },
  updated: ABOUT_UPDATED,
  sections: [
    {
      id: 'what',
      heading: 'What HIMMIH TRIP is',
      blocks: [
        { type: 'p', text: '**HIMMIH TRIP** (also written HIMMIH TRIP and known by its address, immitrip.com) is a digital platform for people who are planning, or have lived, a move to another country. It connects migrants with immigration specialists, organizations that post jobs, housing, schools and communities of people from the same home country and the same destination.' },
        { type: 'p', text: 'HIMMIH TRIP is not a law firm or an immigration authority. It does not give legal advice and does not guarantee visas, jobs or outcomes. It helps you find who can help, organize the process and not go through it alone.' },
      ],
    },
    {
      id: 'offer',
      heading: 'What you can do on HIMMIH TRIP',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Community', text: 'Profiles, stories, short videos, direct messages and communities by home country and destination, so you can talk to people who have walked the same path.' },
            { title: 'Specialists', text: 'A directory of lawyers, consultants, translators and other independent professionals, with a verification badge and consultation booking, including by video on the platform itself.' },
            { title: 'Jobs', text: 'Openings posted by organizations on the platform itself (HIMMIH Talent). We do not list ads from outside sites.' },
            { title: 'Housing and education', text: 'Housing offers, schools, scholarships and mentoring for people who are going to study or live abroad.' },
            { title: 'Panfilo.ai and the Relocation Dashboard', text: 'An AI assistant and a dashboard with tasks, budget, milestones and documents, so you know the next step. Answers are general information, not legal advice.' },
            { title: 'For organizations', text: 'HIMMIH Business supports organizations that hire and relocate employees, and HIMMIH Ads gives advertisers visibility.' },
          ],
        },
      ],
    },
    {
      id: 'how',
      heading: 'How it works',
      blocks: [
        {
          type: 'steps',
          items: [
            { title: 'Create your account', text: 'Tell us your home country and your destination. Creating an account costs nothing and gives you a profile and a dashboard for your process.' },
            { title: 'Plan with support', text: 'Use the Relocation Dashboard and Panfilo.ai to organize tasks, documents and budget and to know what to do next.' },
            { title: 'Connect with the right people', text: 'Find verified specialists, communities in your destination, jobs and housing, and talk to them directly.' },
            { title: 'Check with official sources', text: 'Before you decide, always confirm with the authorities of the destination country. HIMMIH TRIP guides; the process and the decision are yours.' },
          ],
        },
      ],
    },
    {
      id: 'trust',
      heading: 'How we protect the community',
      blocks: [
        {
          type: 'ul',
          items: [
            '**Verification badge.** Our team reviews what a specialist or organization submits, such as legal identification, professional registration number, website and location, before granting the badge. The badge does not guarantee outcomes: always check credentials.',
            '**Moderation and reports.** You can report content and block accounts. The team reviews cases and removes what breaks the community rules.',
            '**Against scams.** HIMMIH TRIP never asks for your password or verification codes. Be wary of urgent payment requests or ones that differ from what was agreed.',
            '**Only jobs from the platform.** The jobs you see are posted by organizations on HIMMIH TRIP. We do not import ads from outside sites.',
            '**Privacy.** We do not sell your personal data. Read the [Privacy Policy](/privacy).',
          ],
        },
      ],
    },
    {
      id: 'founder',
      heading: 'Who is behind it',
      blocks: [
        {
          type: 'person',
          name: 'David Cumbo',
          role: 'Founder & CEO',
          text: 'David Cumbo, known in the community as D.C, created HIMMIH TRIP to turn a bureaucratic, fragmented process into a secure, streamlined digital space centered on people.',
          quote: 'HIMMIH TRIP was born to ensure no migrant faces international relocation without clarity, safety, and dignity. We created a trustworthy compass to guide every journey.',
          image: { src: FOUNDER_PHOTO, alt: 'David Cumbo (D.C), founder of HIMMIH TRIP', ...FOUNDER_PHOTO_SIZE },
        },
      ],
    },
    {
      id: 'mission',
      heading: 'Mission, vision and values',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Mission', text: 'To simplify and protect every stage of moving country, with transparent technology, verified specialists and the support of a community.' },
            { title: 'Vision', text: 'To be the trusted starting point for anyone planning to live, work or study in another country.' },
            { title: 'Trust and rigor', text: 'Information backed by official sources, clear processes, data protection and no promise we cannot keep.' },
            { title: 'Community', text: 'Mutual help between migrants, residents and qualified professionals, with respect for everyone.' },
          ],
        },
      ],
    },
    {
      id: 'timeline',
      heading: 'Our story so far',
      blocks: [
        {
          type: 'timeline',
          items: [
            { year: '2024', title: 'HIMMIH TRIP is born', text: 'David Cumbo founds HIMMIH TRIP with the vision of humanizing the move to another country and connecting migrants.' },
            { year: '2025', title: 'The ecosystem grows', text: 'The platform brings together housing, jobs, real-time communities and access to specialists.' },
            { year: '2026', title: 'Relocation and organizations', text: 'The Relocation Dashboard, HIMMIH Business and HIMMIH Ads extend the platform to organizations and advertisers.' },
          ],
        },
      ],
    },
    {
      id: 'faq',
      heading: 'Frequently asked questions',
      blocks: [
        {
          type: 'faq',
          items: [
            { q: 'What is HIMMIH TRIP?', a: 'HIMMIH TRIP (also HIMMIH TRIP, at immitrip.com) is a platform that walks with people who move country. It connects migrants with specialists, jobs, housing, education and communities.' },
            { q: 'Is HIMMIH TRIP free?', a: 'Creating an account and using the community costs nothing. Some AI features have usage limits or use credits. The price of consultations is agreed directly with the specialist.' },
            { q: 'Does HIMMIH TRIP give legal advice or guarantee visas?', a: 'No. HIMMIH TRIP is a connection and general-information platform: it does not give legal advice, is not an immigration authority and does not guarantee visas, jobs or outcomes. For legal decisions, speak to a qualified professional and confirm with official sources.' },
            { q: 'How do I know a specialist can be trusted?', a: 'Specialists with the verification badge have been reviewed by our team. The badge shows that the submitted details were checked, but it does not guarantee outcomes: always check credentials and agree the price before you pay.' },
            { q: 'Are the job openings real?', a: 'Openings are posted by organizations on the platform itself (HIMMIH Talent). We do not show ads from outside sites. Be wary of any request for money to get a job, and report it.' },
            { q: 'In which languages and countries does it work?', a: 'HIMMIH TRIP is available in Portuguese, English, French, Spanish and Swahili, and the community brings together people from many home countries and destinations.' },
            { q: 'Can I delete my account?', a: 'Yes. Write from your account email to [privacy@immigration7.com](mailto:privacy@immigration7.com) and the team handles the request. See the [Privacy Policy](/privacy).' },
          ],
        },
      ],
    },
    {
      id: 'contact',
      heading: 'Contact',
      blocks: [
        { type: 'contact', topic: 'support' },
        { type: 'p', text: 'For legal, privacy or accessibility questions, see the contacts in the [Terms of Service](/terms), the [Privacy Policy](/privacy) and the [Accessibility Statement](/accessibility).' },
      ],
    },
  ],
};

const fr: SitePage = {
  slug: 'about',
  layout: 'about',
  lang: 'fr',
  nav: 'À propos',
  navDescription: 'Qui nous sommes, ce que nous faisons et comment nous protégeons la communauté.',
  kicker: 'Qui nous sommes',
  title: "HIMMIH TRIP : la plateforme qui accompagne ceux qui changent de pays",
  intro: "HIMMIH TRIP réunit au même endroit ce dont un migrant a besoin pour préparer et vivre son départ : des spécialistes vérifiés, des emplois publiés par des organisations, un logement, des études, un assistant d'IA et une communauté de personnes qui ont fait le même chemin.",
  seo: {
    title: 'À propos de HIMMIH TRIP | Plateforme d\'immigration et communauté',
    description: "HIMMIH TRIP accompagne ceux qui changent de pays : spécialistes vérifiés, emplois, logement, études et une communauté de migrants. Découvrez la plateforme.",
  },
  updated: ABOUT_UPDATED,
  sections: [
    {
      id: 'what',
      heading: "Ce qu'est HIMMIH TRIP",
      blocks: [
        { type: 'p', text: "**HIMMIH TRIP** (aussi écrit HIMMIH TRIP et connu par son adresse, immitrip.com) est une plateforme numérique pour celles et ceux qui préparent, ou ont vécu, un départ vers un autre pays. Elle met en relation les migrants avec des spécialistes de l'immigration, des organisations qui publient des emplois, des logements, des établissements d'enseignement et des communautés de personnes du même pays d'origine et de la même destination." },
        { type: 'p', text: "HIMMIH TRIP n'est ni un cabinet d'avocats ni une autorité d'immigration. Elle ne donne pas de conseil juridique et ne garantit ni visas, ni emplois, ni résultats. Elle aide à trouver qui peut aider, à organiser la démarche et à ne pas la traverser seul." },
      ],
    },
    {
      id: 'offer',
      heading: 'Ce que vous pouvez faire sur HIMMIH TRIP',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Communauté', text: "Profils, histoires, vidéos courtes, messages directs et communautés par pays d'origine et de destination, pour parler à ceux qui ont fait le même chemin." },
            { title: 'Spécialistes', text: "Un annuaire d'avocats, de consultants, de traducteurs et d'autres professionnels indépendants, avec badge de vérification et réservation de consultations, y compris en vidéo sur la plateforme." },
            { title: 'Emplois', text: "Des offres publiées par des organisations sur la plateforme elle-même (HIMMIH Talent). Nous ne listons pas d'annonces de sites externes." },
            { title: 'Logement et études', text: "Des offres de logement, des établissements d'enseignement, des bourses et du mentorat pour celles et ceux qui partent étudier ou vivre à l'étranger." },
            { title: 'Panfilo.ai et Tableau de relocalisation', text: "Un assistant d'IA et un tableau avec tâches, budget, étapes et documents, pour connaître la prochaine étape. Les réponses sont des informations générales, pas un conseil juridique." },
            { title: 'Pour les organisations', text: "HIMMIH Business accompagne les organisations qui recrutent et qui relocalisent des collaborateurs, et HIMMIH Ads donne de la visibilité aux annonceurs." },
          ],
        },
      ],
    },
    {
      id: 'how',
      heading: 'Comment ça marche',
      blocks: [
        {
          type: 'steps',
          items: [
            { title: 'Créez votre compte', text: "Indiquez votre pays d'origine et votre destination. Créer un compte ne coûte rien et vous donne un profil et un tableau pour votre démarche." },
            { title: 'Planifiez avec du soutien', text: "Utilisez le Tableau de relocalisation et Panfilo.ai pour organiser tâches, documents et budget et savoir quoi faire ensuite." },
            { title: 'Entrez en relation avec les bonnes personnes', text: "Trouvez des spécialistes vérifiés, des communautés dans votre destination, des emplois et un logement, et parlez-leur directement." },
            { title: 'Vérifiez auprès des sources officielles', text: "Avant de décider, confirmez toujours auprès des autorités du pays de destination. HIMMIH TRIP oriente ; la démarche et la décision vous appartiennent." },
          ],
        },
      ],
    },
    {
      id: 'trust',
      heading: 'Comment nous protégeons la communauté',
      blocks: [
        {
          type: 'ul',
          items: [
            "**Badge de vérification.** Notre équipe examine les éléments qu'un spécialiste ou une organisation soumet, comme l'identité légale, le numéro d'inscription professionnelle, le site web et la localisation, avant d'attribuer le badge. Le badge ne garantit pas de résultats : vérifiez toujours les références.",
            "**Modération et signalements.** Vous pouvez signaler des contenus et bloquer des comptes. L'équipe examine les cas et retire ce qui enfreint les règles de la communauté.",
            "**Contre les arnaques.** HIMMIH TRIP ne vous demande jamais votre mot de passe ni de codes de vérification. Méfiez-vous des demandes de paiement urgentes ou différentes de ce qui a été convenu.",
            "**Uniquement des emplois de la plateforme.** Les emplois que vous voyez sont publiés par des organisations sur HIMMIH TRIP. Nous n'importons pas d'annonces de sites externes.",
            "**Confidentialité.** Nous ne vendons pas vos données personnelles. Lisez la [Politique de confidentialité](/privacy).",
          ],
        },
      ],
    },
    {
      id: 'founder',
      heading: 'Qui est derrière HIMMIH TRIP',
      blocks: [
        {
          type: 'person',
          name: 'David Cumbo',
          role: 'Fondateur et PDG',
          text: "David Cumbo, connu dans la communauté sous le nom de D.C, a créé HIMMIH TRIP pour transformer une démarche bureaucratique et fragmentée en un espace numérique sûr, fluide et centré sur les personnes.",
          quote: "HIMMIH TRIP est née avec pour objectif de veiller à ce qu'aucun immigrant ne soit confronté seul aux défis de l'expatriation. Nous avons créé une boussole sûre pour guider chacun.",
          image: { src: FOUNDER_PHOTO, alt: 'David Cumbo (D.C), fondateur de HIMMIH TRIP', ...FOUNDER_PHOTO_SIZE },
        },
      ],
    },
    {
      id: 'mission',
      heading: 'Mission, vision et valeurs',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Mission', text: "Simplifier et protéger chaque étape du changement de pays, avec une technologie transparente, des spécialistes vérifiés et le soutien d'une communauté." },
            { title: 'Vision', text: "Être le point de départ de confiance pour toute personne qui prévoit de vivre, travailler ou étudier dans un autre pays." },
            { title: 'Confiance et rigueur', text: "Des informations appuyées sur les sources officielles, des processus clairs, la protection des données et aucune promesse que nous ne puissions tenir." },
            { title: 'Communauté', text: "Entraide entre migrants, résidents et professionnels qualifiés, dans le respect de chacun." },
          ],
        },
      ],
    },
    {
      id: 'timeline',
      heading: 'Notre parcours',
      blocks: [
        {
          type: 'timeline',
          items: [
            { year: '2024', title: 'Naissance de HIMMIH TRIP', text: "David Cumbo fonde HIMMIH TRIP avec la vision d'humaniser le changement de pays et de relier les migrants." },
            { year: '2025', title: "L'écosystème grandit", text: "La plateforme réunit logement, emplois, communautés en temps réel et mise en relation avec des spécialistes." },
            { year: '2026', title: 'Relocalisation et organisations', text: "Le Tableau de relocalisation, HIMMIH Business et HIMMIH Ads étendent la plateforme aux organisations et aux annonceurs." },
          ],
        },
      ],
    },
    {
      id: 'faq',
      heading: 'Questions fréquentes',
      blocks: [
        {
          type: 'faq',
          items: [
            { q: "Qu'est-ce que HIMMIH TRIP ?", a: "HIMMIH TRIP (aussi HIMMIH TRIP, sur immitrip.com) est une plateforme qui accompagne ceux qui changent de pays. Elle relie les migrants à des spécialistes, des emplois, des logements, des études et des communautés." },
            { q: 'HIMMIH TRIP est-elle gratuite ?', a: "Créer un compte et utiliser la communauté ne coûte rien. Certaines fonctions d'IA ont des limites d'utilisation ou consomment des crédits. Le prix des consultations se convient directement avec le spécialiste." },
            { q: "HIMMIH TRIP donne-t-elle des conseils juridiques ou garantit-elle des visas ?", a: "Non. HIMMIH TRIP est une plateforme de mise en relation et d'information générale : elle ne donne pas de conseil juridique, n'est pas une autorité d'immigration et ne garantit ni visas, ni emplois, ni résultats. Pour les décisions juridiques, parlez à un professionnel qualifié et vérifiez auprès des sources officielles." },
            { q: 'Comment savoir si un spécialiste est digne de confiance ?', a: "Les spécialistes qui ont le badge de vérification ont été examinés par notre équipe. Le badge montre que les éléments soumis ont été vérifiés, mais il ne garantit pas de résultats : vérifiez toujours les références et convenez du prix avant de payer." },
            { q: "Les offres d'emploi sont-elles réelles ?", a: "Les offres sont publiées par des organisations sur la plateforme elle-même (HIMMIH Talent). Nous n'affichons pas d'annonces de sites externes. Méfiez-vous de toute demande d'argent pour obtenir un emploi et signalez-la." },
            { q: 'Dans quelles langues et quels pays fonctionne-t-elle ?', a: "HIMMIH TRIP est disponible en portugais, anglais, français, espagnol et swahili, et la communauté réunit des personnes de nombreux pays d'origine et de destination." },
            { q: 'Puis-je supprimer mon compte ?', a: "Oui. Écrivez depuis l'e-mail du compte à [privacy@immigration7.com](mailto:privacy@immigration7.com) et l'équipe traite la demande. Consultez la [Politique de confidentialité](/privacy)." },
          ],
        },
      ],
    },
    {
      id: 'contact',
      heading: 'Contact',
      blocks: [
        { type: 'contact', topic: 'support' },
        { type: 'p', text: "Pour les questions juridiques, de confidentialité ou d'accessibilité, consultez les contacts dans les [Conditions d'utilisation](/terms), la [Politique de confidentialité](/privacy) et la [Déclaration d'accessibilité](/accessibility)." },
      ],
    },
  ],
};

const es: SitePage = {
  slug: 'about',
  layout: 'about',
  lang: 'es',
  nav: 'Sobre nosotros',
  navDescription: 'Quiénes somos, qué hacemos y cómo protegemos a la comunidad.',
  kicker: 'Quiénes somos',
  title: 'HIMMIH TRIP: la plataforma que acompaña a quien cambia de país',
  intro: 'HIMMIH TRIP reúne en un solo lugar lo que un migrante necesita para planear y vivir la mudanza: especialistas verificados, empleos publicados por organizaciones, alojamiento, educación, un asistente de IA y una comunidad de personas que han recorrido el mismo camino.',
  seo: {
    title: 'Sobre HIMMIH TRIP | Plataforma de inmigración y comunidad',
    description: 'HIMMIH TRIP acompaña a quien cambia de país: especialistas verificados, empleos, alojamiento, educación y una comunidad de migrantes. Conozca la plataforma.',
  },
  updated: ABOUT_UPDATED,
  sections: [
    {
      id: 'what',
      heading: 'Qué es HIMMIH TRIP',
      blocks: [
        { type: 'p', text: '**HIMMIH TRIP** (también escrita HIMMIH TRIP y conocida por su dirección, immitrip.com) es una plataforma digital para quienes planean, o ya han vivido, la mudanza a otro país. Conecta a migrantes con especialistas en inmigración, con organizaciones que publican empleos, con alojamiento, con centros de enseñanza y con comunidades de personas del mismo país de origen y del mismo destino.' },
        { type: 'p', text: 'HIMMIH TRIP no es un despacho de abogados ni una autoridad de inmigración. No presta asesoramiento jurídico ni garantiza visados, empleos o resultados. Ayuda a encontrar a quien puede ayudar, a organizar el proceso y a no hacerlo solo.' },
      ],
    },
    {
      id: 'offer',
      heading: 'Qué puede hacer en HIMMIH TRIP',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Comunidad', text: 'Perfiles, historias, vídeos cortos, mensajes directos y comunidades por país de origen y de destino, para hablar con quien ya hizo el mismo camino.' },
            { title: 'Especialistas', text: 'Un directorio de abogados, consultores, traductores y otros profesionales independientes, con insignia de verificación y reserva de consultas, incluso por vídeo en la propia plataforma.' },
            { title: 'Empleos', text: 'Ofertas publicadas por organizaciones en la propia plataforma (HIMMIH Talent). No listamos anuncios de sitios externos.' },
            { title: 'Alojamiento y educación', text: 'Ofertas de alojamiento, centros de enseñanza, becas y mentoría para quien va a estudiar o a vivir fuera.' },
            { title: 'Panfilo.ai y Panel de Reubicación', text: 'Un asistente de IA y un panel con tareas, presupuesto, hitos y documentos, para saber cuál es el siguiente paso. Las respuestas son información general, no asesoramiento jurídico.' },
            { title: 'Para organizaciones', text: 'HIMMIH Business apoya a las organizaciones que contratan y que reubican a empleados, y HIMMIH Ads da visibilidad a los anunciantes.' },
          ],
        },
      ],
    },
    {
      id: 'how',
      heading: 'Cómo funciona',
      blocks: [
        {
          type: 'steps',
          items: [
            { title: 'Cree su cuenta', text: 'Indique su país de origen y el destino. Crear una cuenta no cuesta nada y le da un perfil y un panel para su proceso.' },
            { title: 'Planee con apoyo', text: 'Use el Panel de Reubicación y Panfilo.ai para organizar tareas, documentos y presupuesto y saber qué hacer a continuación.' },
            { title: 'Conéctese con las personas adecuadas', text: 'Encuentre especialistas verificados, comunidades de su destino, empleos y alojamiento, y hable directamente con ellos.' },
            { title: 'Compruebe en las fuentes oficiales', text: 'Antes de decidir, confirme siempre con las autoridades del país de destino. HIMMIH TRIP orienta; el proceso y la decisión son suyos.' },
          ],
        },
      ],
    },
    {
      id: 'trust',
      heading: 'Cómo protegemos a la comunidad',
      blocks: [
        {
          type: 'ul',
          items: [
            '**Insignia de verificación.** Nuestro equipo revisa lo que un especialista o una organización envía, como identificación legal, número de colegiación profesional, sitio web y ubicación, antes de conceder la insignia. La insignia no garantiza resultados: compruebe siempre las credenciales.',
            '**Moderación y denuncias.** Puede denunciar contenidos y bloquear cuentas. El equipo revisa los casos y retira lo que incumple las reglas de la comunidad.',
            '**Contra las estafas.** HIMMIH TRIP nunca le pide la contraseña ni códigos de verificación. Desconfíe de las peticiones de pago urgentes o distintas de lo acordado.',
            '**Solo empleos de la plataforma.** Los empleos que ve los publican organizaciones en HIMMIH TRIP. No importamos anuncios de sitios externos.',
            '**Privacidad.** No vendemos sus datos personales. Lea la [Política de privacidad](/privacy).',
          ],
        },
      ],
    },
    {
      id: 'founder',
      heading: 'Quién está detrás',
      blocks: [
        {
          type: 'person',
          name: 'David Cumbo',
          role: 'Fundador y CEO',
          text: 'David Cumbo, conocido en la comunidad como D.C, creó HIMMIH TRIP para convertir un proceso burocrático y fragmentado en un espacio digital seguro, ágil y centrado en las personas.',
          quote: 'HIMMIH TRIP nació para garantizar que ningún inmigrante afronte los retos de la expatriación sin apoyo, claridad y dignidad. Creamos una brújula segura para conectar a las personas con nuevas oportunidades.',
          image: { src: FOUNDER_PHOTO, alt: 'David Cumbo (D.C), fundador de HIMMIH TRIP', ...FOUNDER_PHOTO_SIZE },
        },
      ],
    },
    {
      id: 'mission',
      heading: 'Misión, visión y valores',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Misión', text: 'Simplificar y proteger cada etapa del cambio de país, con tecnología transparente, especialistas verificados y el apoyo de una comunidad.' },
            { title: 'Visión', text: 'Ser el punto de partida de confianza para cualquier persona que planee vivir, trabajar o estudiar en otro país.' },
            { title: 'Confianza y rigor', text: 'Información respaldada por fuentes oficiales, procesos claros, protección de datos y ninguna promesa que no podamos cumplir.' },
            { title: 'Comunidad', text: 'Ayuda mutua entre migrantes, residentes y profesionales cualificados, con respeto por todas las personas.' },
          ],
        },
      ],
    },
    {
      id: 'timeline',
      heading: 'Nuestra trayectoria',
      blocks: [
        {
          type: 'timeline',
          items: [
            { year: '2024', title: 'Nace HIMMIH TRIP', text: 'David Cumbo funda HIMMIH TRIP con la visión de humanizar el cambio de país y de conectar a los migrantes.' },
            { year: '2025', title: 'El ecosistema crece', text: 'La plataforma reúne alojamiento, empleos, comunidades en tiempo real y conexión con especialistas.' },
            { year: '2026', title: 'Reubicación y organizaciones', text: 'El Panel de Reubicación, HIMMIH Business y HIMMIH Ads amplían la plataforma a organizaciones y anunciantes.' },
          ],
        },
      ],
    },
    {
      id: 'faq',
      heading: 'Preguntas frecuentes',
      blocks: [
        {
          type: 'faq',
          items: [
            { q: '¿Qué es HIMMIH TRIP?', a: 'HIMMIH TRIP (también HIMMIH TRIP, en immitrip.com) es una plataforma que acompaña a quien cambia de país. Conecta a migrantes con especialistas, empleos, alojamiento, educación y comunidades.' },
            { q: '¿HIMMIH TRIP es gratuita?', a: 'Crear una cuenta y usar la comunidad no cuesta nada. Algunas funciones de IA tienen límites de uso o consumen créditos. El precio de las consultas se acuerda directamente con el especialista.' },
            { q: '¿HIMMIH TRIP da asesoramiento jurídico o garantiza visados?', a: 'No. HIMMIH TRIP es una plataforma de conexión y de información general: no presta asesoramiento jurídico, no es una autoridad de inmigración y no garantiza visados, empleos ni resultados. Para decisiones legales, hable con un profesional habilitado y confirme en las fuentes oficiales.' },
            { q: '¿Cómo sé si un especialista es de confianza?', a: 'Los especialistas con la insignia de verificación han sido revisados por nuestro equipo. La insignia muestra que se comprobaron los datos enviados, pero no garantiza resultados: compruebe siempre las credenciales y acuerde el precio antes de pagar.' },
            { q: '¿Las ofertas de empleo son reales?', a: 'Las ofertas las publican organizaciones en la propia plataforma (HIMMIH Talent). No mostramos anuncios de sitios externos. Desconfíe de cualquier petición de dinero para conseguir un empleo y denúnciela.' },
            { q: '¿En qué idiomas y países funciona?', a: 'HIMMIH TRIP está disponible en portugués, inglés, francés, español y suajili, y la comunidad reúne a personas de muchos países de origen y de destino.' },
            { q: '¿Puedo eliminar mi cuenta?', a: 'Sí. Escriba desde el correo de la cuenta a [privacy@immigration7.com](mailto:privacy@immigration7.com) y el equipo tramita la solicitud. Vea la [Política de privacidad](/privacy).' },
          ],
        },
      ],
    },
    {
      id: 'contact',
      heading: 'Contacto',
      blocks: [
        { type: 'contact', topic: 'support' },
        { type: 'p', text: 'Para cuestiones legales, de privacidad o de accesibilidad, consulte los contactos en los [Términos de servicio](/terms), la [Política de privacidad](/privacy) y la [Declaración de accesibilidad](/accessibility).' },
      ],
    },
  ],
};

const sw: SitePage = {
  slug: 'about',
  layout: 'about',
  lang: 'sw',
  nav: 'Kuhusu sisi',
  navDescription: 'Sisi ni nani, tunachofanya na jinsi tunavyoilinda jumuiya.',
  kicker: 'Sisi ni nani',
  title: 'HIMMIH TRIP: jukwaa linalotembea pamoja nawe unapohamia nchi nyingine',
  intro: 'HIMMIH TRIP inaleta mahali pamoja kile ambacho mhamiaji anahitaji ili kupanga na kuishi uhamisho: wataalamu waliothibitishwa, nafasi za kazi zilizochapishwa na mashirika, makazi, elimu, msaidizi wa AI na jumuiya ya watu waliopita njia hiyo hiyo.',
  seo: {
    title: 'Kuhusu HIMMIH TRIP | Jukwaa na jumuiya ya uhamiaji',
    description: 'HIMMIH TRIP inatembea pamoja nawe unapohamia nchi nyingine: wataalamu waliothibitishwa, nafasi za kazi, makazi, elimu na jumuiya ya wahamiaji. Lijue jukwaa.',
  },
  updated: ABOUT_UPDATED,
  sections: [
    {
      id: 'what',
      heading: 'HIMMIH TRIP ni nini',
      blocks: [
        { type: 'p', text: '**HIMMIH TRIP** (pia huandikwa HIMMIH TRIP na hujulikana kwa anwani yake, immitrip.com) ni jukwaa la kidijitali kwa watu wanaopanga, au waliowahi kuishi, uhamisho kwenda nchi nyingine. Linawaunganisha wahamiaji na wataalamu wa uhamiaji, mashirika yanayochapisha nafasi za kazi, makazi, shule na jumuiya za watu kutoka nchi ile ile ya asili na wanaokwenda mahali pale pale.' },
        { type: 'p', text: 'HIMMIH TRIP si kampuni ya mawakili wala mamlaka ya uhamiaji. Haitoi ushauri wa kisheria na haihakikishi viza, kazi wala matokeo. Inakusaidia kumpata anayeweza kukusaidia, kupanga mchakato na kutoupitia peke yako.' },
      ],
    },
    {
      id: 'offer',
      heading: 'Unachoweza kufanya kwenye HIMMIH TRIP',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Jumuiya', text: 'Wasifu, hadithi, video fupi, ujumbe wa moja kwa moja na jumuiya kwa nchi ya asili na ya kwenda, ili uweze kuzungumza na watu waliopita njia hiyo hiyo.' },
            { title: 'Wataalamu', text: 'Saraka ya mawakili, washauri, wafasiri na wataalamu wengine huru, wenye beji ya uthibitishaji na kuweka nafasi ya mashauriano, ikiwemo kwa video kwenye jukwaa lenyewe.' },
            { title: 'Nafasi za kazi', text: 'Nafasi zilizochapishwa na mashirika kwenye jukwaa lenyewe (HIMMIH Talent). Hatuorodheshi matangazo kutoka kwenye tovuti za nje.' },
            { title: 'Makazi na elimu', text: 'Ofa za makazi, shule, ufadhili wa masomo na ushauri kwa watu watakaosoma au kuishi nje ya nchi.' },
            { title: 'Panfilo.ai na Dashibodi ya Uhamishaji', text: 'Msaidizi wa AI na dashibodi yenye kazi, bajeti, hatua muhimu na nyaraka, ili ujue hatua inayofuata. Majibu ni taarifa za jumla, si ushauri wa kisheria.' },
            { title: 'Kwa mashirika', text: 'HIMMIH Business inayasaidia mashirika yanayoajiri na kuhamisha wafanyakazi, na HIMMIH Ads inawapa watangazaji mwonekano.' },
          ],
        },
      ],
    },
    {
      id: 'how',
      heading: 'Jinsi inavyofanya kazi',
      blocks: [
        {
          type: 'steps',
          items: [
            { title: 'Fungua akaunti yako', text: 'Tuambie nchi yako ya asili na mahali unapokwenda. Kufungua akaunti hakugharimu chochote na kunakupa wasifu na dashibodi ya mchakato wako.' },
            { title: 'Panga ukiwa na msaada', text: 'Tumia Dashibodi ya Uhamishaji na Panfilo.ai kupanga kazi, nyaraka na bajeti na kujua cha kufanya baadaye.' },
            { title: 'Unganika na watu sahihi', text: 'Pata wataalamu waliothibitishwa, jumuiya mahali unapokwenda, nafasi za kazi na makazi, na zungumza nao moja kwa moja.' },
            { title: 'Thibitisha kwa vyanzo rasmi', text: 'Kabla ya kuamua, daima thibitisha na mamlaka za nchi unayokwenda. HIMMIH TRIP inaongoza; mchakato na uamuzi ni vyako.' },
          ],
        },
      ],
    },
    {
      id: 'trust',
      heading: 'Jinsi tunavyoilinda jumuiya',
      blocks: [
        {
          type: 'ul',
          items: [
            '**Beji ya uthibitishaji.** Timu yetu inakagua kile ambacho mtaalamu au shirika linawasilisha, kama kitambulisho cha kisheria, namba ya usajili wa kitaaluma, tovuti na mahali, kabla ya kutoa beji. Beji haihakikishi matokeo: daima kagua sifa.',
            '**Udhibiti wa maudhui na ripoti.** Unaweza kuripoti maudhui na kuzuia akaunti. Timu inakagua kesi na kuondoa kile kinachokiuka kanuni za jumuiya.',
            '**Dhidi ya utapeli.** HIMMIH TRIP haiombi kamwe nenosiri lako wala misimbo ya uthibitishaji. Kuwa mwangalifu na maombi ya malipo ya haraka au yanayotofautiana na yaliyokubaliwa.',
            '**Nafasi za kazi za jukwaa pekee.** Nafasi za kazi unazoziona zimechapishwa na mashirika kwenye HIMMIH TRIP. Hatuleti matangazo kutoka kwenye tovuti za nje.',
            '**Faragha.** Hatuuzi data yako binafsi. Soma [Sera ya Faragha](/privacy).',
          ],
        },
      ],
    },
    {
      id: 'founder',
      heading: 'Nani yuko nyuma yake',
      blocks: [
        {
          type: 'person',
          name: 'David Cumbo',
          role: 'Mwanzilishi na Mkurugenzi Mtendaji',
          text: 'David Cumbo, anayejulikana katika jumuiya kama D.C, aliunda HIMMIH TRIP ili kugeuza mchakato wa kiurasimu na uliogawanyika kuwa nafasi ya kidijitali iliyo salama, rahisi na inayowaweka watu katikati.',
          quote: 'HIMMIH TRIP ilizaliwa kuhakikisha kwamba hakuna mhamiaji anayekabiliana na uhamisho wa kimataifa bila uwazi, usalama na utu. Tuliunda dira ya kuaminika ya kuongoza kila safari.',
          image: { src: FOUNDER_PHOTO, alt: 'David Cumbo (D.C), mwanzilishi wa HIMMIH TRIP', ...FOUNDER_PHOTO_SIZE },
        },
      ],
    },
    {
      id: 'mission',
      heading: 'Dhamira, maono na maadili',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Dhamira', text: 'Kurahisisha na kulinda kila hatua ya kuhamia nchi nyingine, kwa teknolojia iliyo wazi, wataalamu waliothibitishwa na msaada wa jumuiya.' },
            { title: 'Maono', text: 'Kuwa mahali pa kuanzia panapoaminika kwa yeyote anayepanga kuishi, kufanya kazi au kusoma katika nchi nyingine.' },
            { title: 'Uaminifu na umakini', text: 'Taarifa zinazoungwa mkono na vyanzo rasmi, michakato iliyo wazi, ulinzi wa data na kutokuwa na ahadi ambayo hatuwezi kuitimiza.' },
            { title: 'Jumuiya', text: 'Kusaidiana kati ya wahamiaji, wakaazi na wataalamu wenye sifa, kwa heshima kwa kila mtu.' },
          ],
        },
      ],
    },
    {
      id: 'timeline',
      heading: 'Historia yetu hadi sasa',
      blocks: [
        {
          type: 'timeline',
          items: [
            { year: '2024', title: 'HIMMIH TRIP inazaliwa', text: 'David Cumbo anaanzisha HIMMIH TRIP akiwa na maono ya kuufanya uhamisho kwenda nchi nyingine kuwa wa kibinadamu zaidi na kuwaunganisha wahamiaji.' },
            { year: '2025', title: 'Mfumo unakua', text: 'Jukwaa linaleta pamoja makazi, nafasi za kazi, jumuiya za wakati halisi na ufikiaji wa wataalamu.' },
            { year: '2026', title: 'Uhamishaji na mashirika', text: 'Dashibodi ya Uhamishaji, HIMMIH Business na HIMMIH Ads zinalipanua jukwaa kwa mashirika na watangazaji.' },
          ],
        },
      ],
    },
    {
      id: 'faq',
      heading: 'Maswali yanayoulizwa mara kwa mara',
      blocks: [
        {
          type: 'faq',
          items: [
            { q: 'HIMMIH TRIP ni nini?', a: 'HIMMIH TRIP (pia HIMMIH TRIP, kwenye immitrip.com) ni jukwaa linalotembea pamoja na watu wanaohamia nchi nyingine. Linawaunganisha wahamiaji na wataalamu, nafasi za kazi, makazi, elimu na jumuiya.' },
            { q: 'Je, HIMMIH TRIP ni bure?', a: 'Kufungua akaunti na kutumia jumuiya hakugharimu chochote. Baadhi ya vipengele vya AI vina vikomo vya matumizi au vinatumia krediti. Bei ya mashauriano inakubaliwa moja kwa moja na mtaalamu.' },
            { q: 'Je, HIMMIH TRIP inatoa ushauri wa kisheria au inahakikisha viza?', a: 'Hapana. HIMMIH TRIP ni jukwaa la kuunganisha na la taarifa za jumla: haitoi ushauri wa kisheria, si mamlaka ya uhamiaji na haihakikishi viza, kazi wala matokeo. Kwa maamuzi ya kisheria, zungumza na mtaalamu mwenye sifa na uthibitishe kwa vyanzo rasmi.' },
            { q: 'Nitajuaje kwamba mtaalamu anaweza kuaminiwa?', a: 'Wataalamu wenye beji ya uthibitishaji wamekaguliwa na timu yetu. Beji inaonyesha kwamba maelezo yaliyowasilishwa yalikaguliwa, lakini haihakikishi matokeo: daima kagua sifa na ukubaliane bei kabla ya kulipa.' },
            { q: 'Je, nafasi za kazi ni za kweli?', a: 'Nafasi zinachapishwa na mashirika kwenye jukwaa lenyewe (HIMMIH Talent). Hatuonyeshi matangazo kutoka kwenye tovuti za nje. Kuwa mwangalifu na ombi lolote la pesa ili kupata kazi, na uliripoti.' },
            { q: 'Inafanya kazi kwa lugha gani na katika nchi gani?', a: 'HIMMIH TRIP inapatikana kwa Kireno, Kiingereza, Kifaransa, Kihispania na Kiswahili, na jumuiya inawaleta pamoja watu kutoka nchi nyingi za asili na za kwenda.' },
            { q: 'Je, ninaweza kufuta akaunti yangu?', a: 'Ndiyo. Andika kutoka kwenye barua pepe ya akaunti yako kwa [privacy@immigration7.com](mailto:privacy@immigration7.com) na timu itashughulikia ombi. Tazama [Sera ya Faragha](/privacy).' },
          ],
        },
      ],
    },
    {
      id: 'contact',
      heading: 'Mawasiliano',
      blocks: [
        { type: 'contact', topic: 'support' },
        { type: 'p', text: 'Kwa maswali ya kisheria, ya faragha au ya ufikivu, tazama mawasiliano katika [Masharti ya Huduma](/terms), [Sera ya Faragha](/privacy) na [Taarifa ya Ufikivu](/accessibility).' },
      ],
    },
  ],
};

export const ABOUT: Record<Lang, SitePage> = { pt, en, fr, es, sw };
