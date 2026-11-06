import { PLATFORM_UPDATED } from './dates';
import { featureNews } from './features';
import type { Lang, SitePage } from './types';

/**
 * /platform — what HIMMIH does and the real problems it solves, for people and for search engines.
 * Every claim is something the product does today; Modo Panfilo.ai is said to be in preparation
 * until it reaches members. The "What's new" list and the page's date come from the feature
 * registry (featureDates.ts), so a new feature updates this page and the sitemap by itself.
 */

const pt: SitePage = {
  slug: 'platform',
  layout: 'about',
  lang: 'pt',
  nav: 'A plataforma',
  navDescription: 'O que a HIMMIH TRIP faz, o Panfilo.ai e os problemas que resolve.',
  kicker: 'O que fazemos',
  title: 'HIMMIH TRIP: tudo o que a mudança de país precisa, num só lugar',
  intro: 'A HIMMIH TRIP junta o assistente **Panfilo.ai**, especialistas verificados, organizações, empregos, o HIMMIH Buy, comunidades por país, instituições de ensino e informação sobre os países de destino, para que ninguém prepare a mudança de país sozinho nem às cegas.',
  seo: {
    title: 'A plataforma HIMMIH TRIP | Panfilo.ai, especialistas e empregos',
    description: 'Panfilo.ai prepara o processo de viagem e liga-o a especialistas humanos; empregos, HIMMIH Buy, organizações, comunidades e países de destino na HIMMIH TRIP.',
  },
  updated: PLATFORM_UPDATED,
  sections: [
    {
      id: 'problems',
      heading: 'Os problemas reais que a HIMMIH TRIP resolve',
      blocks: [
        { type: 'p', text: 'Quem muda de país enfrenta ao mesmo tempo burocracia, custos, documentos, idioma e solidão. A informação está espalhada por dezenas de sites, os prazos não perdoam e um erro num documento pode atrasar meses um processo.' },
        {
          type: 'ul',
          items: [
            '**Informação dispersa e contraditória.** A HIMMIH TRIP organiza o processo num painel e aponta sempre para as fontes oficiais do país de destino.',
            '**Erros que custam caro.** O Panfilo.ai analisa os documentos carregados, explica o que corrigir e só propõe validar o que a análise aprovou.',
            '**Não saber em quem confiar.** Os especialistas têm selo de verificação, perfil, serviços publicados e marcação com horários reais.',
            '**Procurar trabalho no escuro.** Os empregos são vagas publicadas por organizações na própria plataforma, com os requisitos de cada uma.',
            '**Chegar sem rede.** As comunidades e os grupos estão ligados ao país de origem e ao de destino, para encontrar quem já fez o mesmo caminho.',
            '**Para os especialistas e as organizações:** chegar às pessoas certas no momento certo, com uma página profissional, serviços, marcações e ferramentas de negócio.',
          ],
        },
      ],
    },
    {
      id: 'panfilo',
      heading: 'Panfilo.ai: a preparação do processo, ligada a pessoas',
      blocks: [
        { type: 'p', text: 'O **Panfilo.ai** é o assistente de inteligência artificial da HIMMIH TRIP. No Painel de Viagem conversa com o membro sobre o destino e o objetivo, lê o plano real e ajuda a preparar cada etapa: tarefas, marcos, orçamento, documentos e a simulação da entrevista.' },
        {
          type: 'ul',
          items: [
            '**Propõe, não decide.** Cada alteração ao plano chega num cartão que mostra cada campo que escreve; nada muda sem a confirmação do membro.',
            '**Vê os documentos.** Nota sozinho o estado de cada documento, explica como corrigir o que a análise recusou e envia um cartão de validação para o que ela aprovou.',
            '**Conhece a plataforma.** Encontra especialistas, serviços, empregos, grupos, alojamento, produtos do HIMMIH Buy, instituições de ensino e mentores para o que o membro pede.',
            '**Marca com especialistas.** Mostra os horários livres reais de um serviço e prepara a marcação, que o membro confirma.',
          ],
        },
        { type: 'note', tone: 'info', title: 'Casos críticos e jurídicos vão para um especialista humano', text: 'As respostas do Panfilo.ai são informação geral, não aconselhamento jurídico. Quando um caso pede análise crítica ou aprovação humana — uma situação jurídica, um documento delicado, um serviço que não existe na plataforma — o Panfilo.ai encaminha para especialistas verificados e ajuda a marcar a consulta.' },
      ],
    },
    {
      id: 'offer',
      heading: 'Tudo o que a plataforma reúne',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Especialistas e serviços', text: 'Advogados, consultores, tradutores e outros profissionais independentes, com selo de verificação, serviços com preço e duração, marcação em horários reais e sessões por vídeo na plataforma.' },
            { title: 'Organizações com perfil', text: 'Cada organização tem uma página própria com a sua apresentação, as suas vagas e os seus produtos, gerida no HIMMIH Business.' },
            { title: 'Empregos HIMMIH Talent', text: 'Vagas publicadas por organizações na plataforma, com requisitos claros, e um perfil profissional para o candidato. Não importamos anúncios de sites externos.' },
            { title: 'HIMMIH Buy', text: 'Produtos e serviços de organizações para quem se prepara ou acabou de chegar, com página de produto e carrinho.' },
            { title: 'Comunidades e grupos', text: 'Grupos de emigração e de viagem ligados ao país de origem e ao país de destino, comunidades, eventos e mensagens diretas.' },
            { title: 'Instituições de ensino', text: 'Um diretório de instituições de ensino, bolsas e mentoria para quem vai estudar noutro país.' },
            { title: 'Países de destino', text: 'Páginas por país e as fontes oficiais de cada destino, para confirmar regras, prazos e taxas na origem.' },
            { title: 'Alojamento', text: 'Ofertas de alojamento publicadas na plataforma, por país, cidade e preço.' },
          ],
        },
      ],
    },
    {
      id: 'modo-panfilo',
      heading: 'Modo Panfilo.ai: em preparação',
      blocks: [
        { type: 'p', text: 'O **Modo Panfilo.ai** está a ser preparado para os casos que só um especialista humano pode resolver: um serviço que não existe na plataforma, a análise humana de um documento ou uma situação jurídica que precisa de aprovação. Com ele, o Panfilo.ai vai poder pedir a especialistas o preço e a duração de uma consulta para aquele caso, e apresentar ao membro uma proposta ou comparar três.' },
        { type: 'p', text: 'O Modo Panfilo.ai está disponível apenas para especialistas verificados, que o podem desligar, limitar ou pausar quando quiserem no seu painel profissional. O membro confirma cada passo. Os pedidos começam assim que a funcionalidade estiver pronta.' },
      ],
    },
    {
      id: 'why',
      heading: 'Porquê a HIMMIH TRIP',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Tudo ligado', text: 'O plano, os documentos, os especialistas, os empregos e a comunidade falam uns com os outros: o Panfilo.ai vê o processo inteiro, não uma pergunta solta.' },
            { title: 'Pessoas por trás da tecnologia', text: 'A inteligência artificial prepara e organiza; os casos que precisam de uma pessoa vão para especialistas verificados.' },
            { title: 'Nada muda sem si', text: 'Cada alteração ao plano e cada marcação esperam pela sua confirmação, num cartão que diz exatamente o que faz.' },
            { title: 'Confiança verificável', text: 'Selo de verificação dos especialistas, vagas só de organizações da plataforma, moderação e proteção contra burlas.' },
            { title: 'Feito para quem migra', text: 'Em português, inglês, francês, espanhol e suaíli, com comunidades por país de origem e de destino.' },
            { title: 'Começar não custa nada', text: 'Criar uma conta é gratuito e dá-lhe um perfil, o Painel de Viagem e acesso à comunidade.' },
          ],
        },
      ],
    },
    {
      id: 'news',
      heading: 'Novidades',
      blocks: [
        { type: 'p', text: 'As funcionalidades mais recentes, com o dia em que chegaram aos membros.' },
        { type: 'timeline', items: featureNews('pt') },
      ],
    },
    {
      id: 'faq',
      heading: 'Perguntas frequentes',
      blocks: [
        {
          type: 'faq',
          items: [
            { q: 'O Panfilo.ai substitui um advogado?', a: 'Não. O Panfilo.ai dá informação geral e ajuda a organizar o processo. Para uma decisão jurídica, encaminha para especialistas verificados.' },
            { q: 'O Panfilo.ai pode mudar o meu plano sozinho?', a: 'Não. Propõe a alteração num cartão que mostra o que escreve, e nada muda até carregar em Confirmar.' },
            { q: 'Como sei se um especialista é de confiança?', a: 'Procure o selo de verificação, que a equipa atribui depois de analisar a identificação e o registo profissional. Confirme sempre as credenciais.' },
            { q: 'As consultas são pagas através da HIMMIH TRIP?', a: 'Não. O preço e o pagamento de uma consulta são combinados diretamente com o especialista.' },
            { q: 'Quanto custa usar a HIMMIH TRIP?', a: 'Criar uma conta é gratuito. Os serviços dos especialistas têm o preço que cada um publica.' },
          ],
        },
      ],
    },
    {
      id: 'contact',
      heading: 'Fale connosco',
      blocks: [{ type: 'contact', topic: 'support' }],
    },
  ],
};

const en: SitePage = {
  slug: 'platform',
  layout: 'about',
  lang: 'en',
  nav: 'The platform',
  navDescription: 'What HIMMIH TRIP does, Panfilo.ai and the problems it solves.',
  kicker: 'What we do',
  title: 'HIMMIH TRIP: everything a move abroad needs, in one place',
  intro: 'HIMMIH TRIP brings together the **Panfilo.ai** assistant, verified specialists, organizations, jobs, HIMMIH Buy, communities by country, education institutions and information about destination countries, so nobody prepares a move abroad alone or in the dark.',
  seo: {
    title: 'The HIMMIH TRIP platform | Panfilo.ai, specialists and jobs',
    description: 'Panfilo.ai prepares the travel process and links it to human specialists; jobs, HIMMIH Buy, organizations, communities and destination countries on HIMMIH TRIP.',
  },
  updated: PLATFORM_UPDATED,
  sections: [
    {
      id: 'problems',
      heading: 'The real problems HIMMIH TRIP solves',
      blocks: [
        { type: 'p', text: 'Moving to another country means facing paperwork, costs, documents, language and loneliness all at once. The information is scattered across dozens of sites, deadlines are unforgiving and one mistake in a document can delay a process by months.' },
        {
          type: 'ul',
          items: [
            '**Scattered, contradictory information.** HIMMIH TRIP organizes the process in a dashboard and always points to the official sources of the destination country.',
            '**Costly mistakes.** Panfilo.ai reviews the uploaded documents, explains what to fix and only proposes validating what the review approved.',
            '**Not knowing whom to trust.** Specialists have a verification seal, a profile, published services and booking with real times.',
            '**Job hunting in the dark.** Jobs are openings posted by organizations on the platform itself, with the requirements of each.',
            '**Arriving with no network.** Communities and groups are linked to the country of origin and of destination, to find those who took the same path.',
            '**For specialists and organizations:** reaching the right people at the right moment, with a professional page, services, bookings and business tools.',
          ],
        },
      ],
    },
    {
      id: 'panfilo',
      heading: 'Panfilo.ai: preparing the process, linked to people',
      blocks: [
        { type: 'p', text: '**Panfilo.ai** is HIMMIH TRIP\'s artificial intelligence assistant. In the Travel Dashboard it talks with the member about the destination and the goal, reads the real plan and helps prepare every stage: tasks, milestones, budget, documents and the interview simulation.' },
        {
          type: 'ul',
          items: [
            '**It proposes, it does not decide.** Every change to the plan comes on a card that shows each field it writes; nothing changes without the member\'s confirmation.',
            '**It sees the documents.** It notices the state of each document on its own, explains how to fix what the review refused and sends a validation card for what it approved.',
            '**It knows the platform.** It finds specialists, services, jobs, groups, accommodation, HIMMIH Buy products, education institutions and mentors for what the member asks.',
            '**It books with specialists.** It shows a service\'s real free times and prepares the booking, which the member confirms.',
          ],
        },
        { type: 'note', tone: 'info', title: 'Critical and legal cases go to a human specialist', text: 'Panfilo.ai\'s answers are general information, not legal advice. When a case needs critical analysis or human approval — a legal situation, a sensitive document, a service the platform does not list — Panfilo.ai points to verified specialists and helps book the consultation.' },
      ],
    },
    {
      id: 'offer',
      heading: 'Everything the platform brings together',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Specialists and services', text: 'Lawyers, consultants, translators and other independent professionals, with a verification seal, services with a price and length, booking at real times and video sessions on the platform.' },
            { title: 'Organizations with a profile', text: 'Each organization has its own page with its presentation, its openings and its products, managed in HIMMIH Business.' },
            { title: 'HIMMIH Talent jobs', text: 'Openings posted by organizations on the platform, with clear requirements, and a professional profile for the candidate. We do not import listings from outside sites.' },
            { title: 'HIMMIH Buy', text: 'Products and services from organizations for people preparing to move or just arrived, with a product page and a cart.' },
            { title: 'Communities and groups', text: 'Emigration and travel groups linked to the country of origin and the destination country, communities, events and direct messages.' },
            { title: 'Education institutions', text: 'A directory of education institutions, scholarships and mentoring for people who will study in another country.' },
            { title: 'Destination countries', text: 'Pages per country and the official sources of each destination, to confirm rules, deadlines and fees at the source.' },
            { title: 'Accommodation', text: 'Accommodation offers published on the platform, by country, city and price.' },
          ],
        },
      ],
    },
    {
      id: 'modo-panfilo',
      heading: 'Modo Panfilo.ai: in preparation',
      blocks: [
        { type: 'p', text: '**Modo Panfilo.ai** is being prepared for the cases only a human specialist can solve: a service the platform does not list, the human review of a document or a legal situation that needs approval. With it, Panfilo.ai will be able to ask specialists for the price and length of a consultation for that case, and present the member with one proposal or compare three.' },
        { type: 'p', text: 'Modo Panfilo.ai is available only to verified specialists, who can switch it off, limit or pause it whenever they want in their professional dashboard. The member confirms every step. Requests begin as soon as the feature is ready.' },
      ],
    },
    {
      id: 'why',
      heading: 'Why HIMMIH TRIP',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Everything connected', text: 'The plan, the documents, the specialists, the jobs and the community talk to each other: Panfilo.ai sees the whole process, not a single question.' },
            { title: 'People behind the technology', text: 'Artificial intelligence prepares and organizes; the cases that need a person go to verified specialists.' },
            { title: 'Nothing changes without you', text: 'Every change to the plan and every booking wait for your confirmation, on a card that says exactly what it does.' },
            { title: 'Trust you can check', text: 'A verification seal for specialists, openings only from organizations on the platform, moderation and protection against scams.' },
            { title: 'Made for people who migrate', text: 'In Portuguese, English, French, Spanish and Swahili, with communities by country of origin and of destination.' },
            { title: 'Starting costs nothing', text: 'Creating an account is free and gives you a profile, the Travel Dashboard and access to the community.' },
          ],
        },
      ],
    },
    {
      id: 'news',
      heading: 'What\'s new',
      blocks: [
        { type: 'p', text: 'The newest features, with the day they reached members.' },
        { type: 'timeline', items: featureNews('en') },
      ],
    },
    {
      id: 'faq',
      heading: 'Frequently asked questions',
      blocks: [
        {
          type: 'faq',
          items: [
            { q: 'Does Panfilo.ai replace a lawyer?', a: 'No. Panfilo.ai gives general information and helps organize the process. For a legal decision, it points to verified specialists.' },
            { q: 'Can Panfilo.ai change my plan on its own?', a: 'No. It proposes the change on a card that shows what it writes, and nothing changes until you press Confirm.' },
            { q: 'How do I know a specialist can be trusted?', a: 'Look for the verification seal, which the team grants after reviewing the identification and professional registration. Always confirm the credentials.' },
            { q: 'Are consultations paid through HIMMIH TRIP?', a: 'No. The price and payment of a consultation are agreed directly with the specialist.' },
            { q: 'How much does HIMMIH TRIP cost?', a: 'Creating an account is free. Specialists\' services have the price each one publishes.' },
          ],
        },
      ],
    },
    {
      id: 'contact',
      heading: 'Talk to us',
      blocks: [{ type: 'contact', topic: 'support' }],
    },
  ],
};

const fr: SitePage = {
  slug: 'platform',
  layout: 'about',
  lang: 'fr',
  nav: 'La plateforme',
  navDescription: 'Ce que fait HIMMIH TRIP, Panfilo.ai et les problèmes résolus.',
  kicker: 'Ce que nous faisons',
  title: 'HIMMIH TRIP : tout ce dont un départ à l\'étranger a besoin, au même endroit',
  intro: 'HIMMIH TRIP réunit l\'assistant **Panfilo.ai**, des spécialistes vérifiés, des organisations, des emplois, HIMMIH Buy, des communautés par pays, des établissements d\'enseignement et des informations sur les pays de destination, pour que personne ne prépare son départ seul ni à l\'aveugle.',
  seo: {
    title: 'La plateforme HIMMIH TRIP | Panfilo.ai, spécialistes et emplois',
    description: 'Panfilo.ai prépare la démarche de voyage et la relie à des spécialistes humains ; emplois, HIMMIH Buy, organisations, communautés et pays de destination.',
  },
  updated: PLATFORM_UPDATED,
  sections: [
    {
      id: 'problems',
      heading: 'Les vrais problèmes que HIMMIH TRIP résout',
      blocks: [
        { type: 'p', text: 'Partir vivre dans un autre pays, c\'est affronter à la fois la bureaucratie, les coûts, les documents, la langue et la solitude. L\'information est éparpillée sur des dizaines de sites, les délais ne pardonnent pas et une erreur dans un document peut retarder une démarche de plusieurs mois.' },
        {
          type: 'ul',
          items: [
            '**Une information dispersée et contradictoire.** HIMMIH TRIP organise la démarche dans un tableau et renvoie toujours aux sources officielles du pays de destination.',
            '**Des erreurs qui coûtent cher.** Panfilo.ai analyse les documents envoyés, explique quoi corriger et ne propose de valider que ce que l\'analyse a approuvé.',
            '**Ne pas savoir à qui faire confiance.** Les spécialistes ont un badge de vérification, un profil, des services publiés et la réservation sur de vrais créneaux.',
            '**Chercher un emploi à l\'aveugle.** Les emplois sont des offres publiées par des organisations sur la plateforme elle-même, avec les exigences de chacune.',
            '**Arriver sans réseau.** Les communautés et les groupes sont liés au pays d\'origine et au pays de destination, pour trouver ceux qui ont fait le même chemin.',
            '**Pour les spécialistes et les organisations :** atteindre les bonnes personnes au bon moment, avec une page professionnelle, des services, des réservations et des outils de gestion.',
          ],
        },
      ],
    },
    {
      id: 'panfilo',
      heading: 'Panfilo.ai : préparer la démarche, en lien avec des personnes',
      blocks: [
        { type: 'p', text: '**Panfilo.ai** est l\'assistant d\'intelligence artificielle de HIMMIH TRIP. Dans le Tableau de voyage, il parle avec le membre de sa destination et de son objectif, lit le vrai plan et aide à préparer chaque étape : tâches, étapes, budget, documents et simulation d\'entretien.' },
        {
          type: 'ul',
          items: [
            '**Il propose, il ne décide pas.** Chaque changement du plan arrive sur une carte qui montre chaque champ écrit ; rien ne change sans la confirmation du membre.',
            '**Il voit les documents.** Il remarque seul l\'état de chaque document, explique comment corriger ce que l\'analyse a refusé et envoie une carte de validation pour ce qu\'elle a approuvé.',
            '**Il connaît la plateforme.** Il trouve des spécialistes, des services, des emplois, des groupes, des logements, des produits HIMMIH Buy, des établissements d\'enseignement et des mentors pour ce que le membre demande.',
            '**Il réserve avec des spécialistes.** Il montre les vrais créneaux libres d\'un service et prépare la réservation, que le membre confirme.',
          ],
        },
        { type: 'note', tone: 'info', title: 'Les cas critiques et juridiques vont à un spécialiste humain', text: 'Les réponses de Panfilo.ai sont des informations générales, pas un conseil juridique. Quand un cas demande une analyse critique ou une validation humaine — une situation juridique, un document délicat, un service que la plateforme ne propose pas — Panfilo.ai oriente vers des spécialistes vérifiés et aide à réserver la consultation.' },
      ],
    },
    {
      id: 'offer',
      heading: 'Tout ce que la plateforme réunit',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Spécialistes et services', text: 'Avocats, consultants, traducteurs et autres professionnels indépendants, avec un badge de vérification, des services avec prix et durée, la réservation sur de vrais créneaux et des séances vidéo sur la plateforme.' },
            { title: 'Organisations avec un profil', text: 'Chaque organisation a sa propre page avec sa présentation, ses offres et ses produits, gérée dans HIMMIH Business.' },
            { title: 'Emplois HIMMIH Talent', text: 'Des offres publiées par des organisations sur la plateforme, avec des exigences claires, et un profil professionnel pour le candidat. Nous n\'importons pas d\'annonces de sites externes.' },
            { title: 'HIMMIH Buy', text: 'Des produits et services d\'organisations pour ceux qui préparent leur départ ou viennent d\'arriver, avec une page produit et un panier.' },
            { title: 'Communautés et groupes', text: 'Des groupes d\'émigration et de voyage liés au pays d\'origine et au pays de destination, des communautés, des événements et des messages directs.' },
            { title: 'Établissements d\'enseignement', text: 'Un annuaire d\'établissements d\'enseignement, de bourses et de mentorat pour ceux qui iront étudier dans un autre pays.' },
            { title: 'Pays de destination', text: 'Des pages par pays et les sources officielles de chaque destination, pour vérifier règles, délais et frais à la source.' },
            { title: 'Logement', text: 'Des offres de logement publiées sur la plateforme, par pays, ville et prix.' },
          ],
        },
      ],
    },
    {
      id: 'modo-panfilo',
      heading: 'Modo Panfilo.ai : en préparation',
      blocks: [
        { type: 'p', text: 'Le **Modo Panfilo.ai** est en préparation pour les cas que seul un spécialiste humain peut résoudre : un service que la plateforme ne propose pas, l\'analyse humaine d\'un document ou une situation juridique qui demande une validation. Avec lui, Panfilo.ai pourra demander à des spécialistes le prix et la durée d\'une consultation pour ce cas, et présenter au membre une proposition ou en comparer trois.' },
        { type: 'p', text: 'Le Modo Panfilo.ai est disponible uniquement pour les spécialistes vérifiés, qui peuvent le désactiver, le limiter ou le mettre en pause quand ils le souhaitent dans leur espace professionnel. Le membre confirme chaque étape. Les demandes commencent dès que la fonctionnalité est prête.' },
      ],
    },
    {
      id: 'why',
      heading: 'Pourquoi HIMMIH TRIP',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Tout est relié', text: 'Le plan, les documents, les spécialistes, les emplois et la communauté se parlent : Panfilo.ai voit toute la démarche, pas une question isolée.' },
            { title: 'Des personnes derrière la technologie', text: 'L\'intelligence artificielle prépare et organise ; les cas qui demandent une personne vont à des spécialistes vérifiés.' },
            { title: 'Rien ne change sans vous', text: 'Chaque changement du plan et chaque réservation attendent votre confirmation, sur une carte qui dit exactement ce qu\'elle fait.' },
            { title: 'Une confiance vérifiable', text: 'Un badge de vérification pour les spécialistes, des offres uniquement d\'organisations de la plateforme, de la modération et une protection contre les arnaques.' },
            { title: 'Conçu pour ceux qui migrent', text: 'En portugais, anglais, français, espagnol et swahili, avec des communautés par pays d\'origine et de destination.' },
            { title: 'Commencer ne coûte rien', text: 'Créer un compte est gratuit et vous donne un profil, le Tableau de voyage et l\'accès à la communauté.' },
          ],
        },
      ],
    },
    {
      id: 'news',
      heading: 'Nouveautés',
      blocks: [
        { type: 'p', text: 'Les fonctionnalités les plus récentes, avec le jour où elles sont arrivées aux membres.' },
        { type: 'timeline', items: featureNews('fr') },
      ],
    },
    {
      id: 'faq',
      heading: 'Questions fréquentes',
      blocks: [
        {
          type: 'faq',
          items: [
            { q: 'Panfilo.ai remplace-t-il un avocat ?', a: 'Non. Panfilo.ai donne des informations générales et aide à organiser la démarche. Pour une décision juridique, il oriente vers des spécialistes vérifiés.' },
            { q: 'Panfilo.ai peut-il modifier mon plan seul ?', a: 'Non. Il propose le changement sur une carte qui montre ce qu\'elle écrit, et rien ne change tant que vous n\'appuyez pas sur Confirmer.' },
            { q: 'Comment savoir si un spécialiste est fiable ?', a: 'Cherchez le badge de vérification, que l\'équipe attribue après avoir examiné l\'identification et l\'inscription professionnelle. Vérifiez toujours les références.' },
            { q: 'Les consultations sont-elles payées via HIMMIH TRIP ?', a: 'Non. Le prix et le paiement d\'une consultation sont convenus directement avec le spécialiste.' },
            { q: 'Combien coûte HIMMIH TRIP ?', a: 'Créer un compte est gratuit. Les services des spécialistes ont le prix que chacun publie.' },
          ],
        },
      ],
    },
    {
      id: 'contact',
      heading: 'Nous contacter',
      blocks: [{ type: 'contact', topic: 'support' }],
    },
  ],
};

const es: SitePage = {
  slug: 'platform',
  layout: 'about',
  lang: 'es',
  nav: 'La plataforma',
  navDescription: 'Lo que hace HIMMIH TRIP, Panfilo.ai y los problemas que resuelve.',
  kicker: 'Lo que hacemos',
  title: 'HIMMIH TRIP: todo lo que necesita un cambio de país, en un solo lugar',
  intro: 'HIMMIH TRIP reúne al asistente **Panfilo.ai**, especialistas verificados, organizaciones, empleos, HIMMIH Buy, comunidades por país, instituciones educativas e información sobre los países de destino, para que nadie prepare su cambio de país solo ni a ciegas.',
  seo: {
    title: 'La plataforma HIMMIH TRIP | Panfilo.ai, especialistas y empleos',
    description: 'Panfilo.ai prepara el proceso de viaje y lo une a especialistas humanos; empleos, HIMMIH Buy, organizaciones, comunidades y países de destino en HIMMIH TRIP.',
  },
  updated: PLATFORM_UPDATED,
  sections: [
    {
      id: 'problems',
      heading: 'Los problemas reales que HIMMIH TRIP resuelve',
      blocks: [
        { type: 'p', text: 'Quien se muda a otro país se enfrenta a la vez a la burocracia, los costes, los documentos, el idioma y la soledad. La información está repartida en decenas de sitios, los plazos no perdonan y un error en un documento puede retrasar meses un proceso.' },
        {
          type: 'ul',
          items: [
            '**Información dispersa y contradictoria.** HIMMIH TRIP organiza el proceso en un panel y remite siempre a las fuentes oficiales del país de destino.',
            '**Errores que salen caros.** Panfilo.ai analiza los documentos subidos, explica qué corregir y solo propone validar lo que el análisis aprobó.',
            '**No saber en quién confiar.** Los especialistas tienen sello de verificación, perfil, servicios publicados y reserva con horarios reales.',
            '**Buscar trabajo a ciegas.** Los empleos son vacantes publicadas por organizaciones en la propia plataforma, con los requisitos de cada una.',
            '**Llegar sin red.** Las comunidades y los grupos están vinculados al país de origen y al de destino, para encontrar a quienes ya hicieron el mismo camino.',
            '**Para los especialistas y las organizaciones:** llegar a las personas adecuadas en el momento adecuado, con una página profesional, servicios, reservas y herramientas de negocio.',
          ],
        },
      ],
    },
    {
      id: 'panfilo',
      heading: 'Panfilo.ai: la preparación del proceso, unida a personas',
      blocks: [
        { type: 'p', text: '**Panfilo.ai** es el asistente de inteligencia artificial de HIMMIH TRIP. En el Panel de Viaje habla con el miembro sobre el destino y el objetivo, lee el plan real y ayuda a preparar cada etapa: tareas, hitos, presupuesto, documentos y la simulación de la entrevista.' },
        {
          type: 'ul',
          items: [
            '**Propone, no decide.** Cada cambio en el plan llega en una tarjeta que muestra cada campo que escribe; nada cambia sin la confirmación del miembro.',
            '**Ve los documentos.** Nota por sí solo el estado de cada documento, explica cómo corregir lo que el análisis rechazó y envía una tarjeta de validación para lo que aprobó.',
            '**Conoce la plataforma.** Encuentra especialistas, servicios, empleos, grupos, alojamiento, productos de HIMMIH Buy, instituciones educativas y mentores para lo que el miembro pide.',
            '**Reserva con especialistas.** Muestra los horarios libres reales de un servicio y prepara la reserva, que el miembro confirma.',
          ],
        },
        { type: 'note', tone: 'info', title: 'Los casos críticos y jurídicos van a un especialista humano', text: 'Las respuestas de Panfilo.ai son información general, no asesoramiento jurídico. Cuando un caso necesita análisis crítico o aprobación humana — una situación jurídica, un documento delicado, un servicio que la plataforma no ofrece — Panfilo.ai remite a especialistas verificados y ayuda a reservar la consulta.' },
      ],
    },
    {
      id: 'offer',
      heading: 'Todo lo que reúne la plataforma',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Especialistas y servicios', text: 'Abogados, consultores, traductores y otros profesionales independientes, con sello de verificación, servicios con precio y duración, reserva en horarios reales y sesiones por vídeo en la plataforma.' },
            { title: 'Organizaciones con perfil', text: 'Cada organización tiene una página propia con su presentación, sus vacantes y sus productos, gestionada en HIMMIH Business.' },
            { title: 'Empleos HIMMIH Talent', text: 'Vacantes publicadas por organizaciones en la plataforma, con requisitos claros, y un perfil profesional para el candidato. No importamos anuncios de sitios externos.' },
            { title: 'HIMMIH Buy', text: 'Productos y servicios de organizaciones para quien se prepara o acaba de llegar, con página de producto y carrito.' },
            { title: 'Comunidades y grupos', text: 'Grupos de emigración y de viaje vinculados al país de origen y al país de destino, comunidades, eventos y mensajes directos.' },
            { title: 'Instituciones educativas', text: 'Un directorio de instituciones educativas, becas y mentoría para quien va a estudiar en otro país.' },
            { title: 'Países de destino', text: 'Páginas por país y las fuentes oficiales de cada destino, para confirmar reglas, plazos y tasas en el origen.' },
            { title: 'Alojamiento', text: 'Ofertas de alojamiento publicadas en la plataforma, por país, ciudad y precio.' },
          ],
        },
      ],
    },
    {
      id: 'modo-panfilo',
      heading: 'Modo Panfilo.ai: en preparación',
      blocks: [
        { type: 'p', text: 'El **Modo Panfilo.ai** se está preparando para los casos que solo un especialista humano puede resolver: un servicio que la plataforma no ofrece, el análisis humano de un documento o una situación jurídica que necesita aprobación. Con él, Panfilo.ai podrá pedir a especialistas el precio y la duración de una consulta para ese caso, y presentar al miembro una propuesta o comparar tres.' },
        { type: 'p', text: 'El Modo Panfilo.ai está disponible solo para especialistas verificados, que pueden desactivarlo, limitarlo o pausarlo cuando quieran en su panel profesional. El miembro confirma cada paso. Las solicitudes empiezan en cuanto la funcionalidad esté lista.' },
      ],
    },
    {
      id: 'why',
      heading: 'Por qué HIMMIH TRIP',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Todo conectado', text: 'El plan, los documentos, los especialistas, los empleos y la comunidad hablan entre sí: Panfilo.ai ve el proceso entero, no una pregunta suelta.' },
            { title: 'Personas detrás de la tecnología', text: 'La inteligencia artificial prepara y organiza; los casos que necesitan una persona van a especialistas verificados.' },
            { title: 'Nada cambia sin usted', text: 'Cada cambio en el plan y cada reserva esperan su confirmación, en una tarjeta que dice exactamente lo que hace.' },
            { title: 'Confianza comprobable', text: 'Sello de verificación para los especialistas, vacantes solo de organizaciones de la plataforma, moderación y protección contra estafas.' },
            { title: 'Hecho para quien migra', text: 'En portugués, inglés, francés, español y suajili, con comunidades por país de origen y de destino.' },
            { title: 'Empezar no cuesta nada', text: 'Crear una cuenta es gratis y le da un perfil, el Panel de Viaje y acceso a la comunidad.' },
          ],
        },
      ],
    },
    {
      id: 'news',
      heading: 'Novedades',
      blocks: [
        { type: 'p', text: 'Las funcionalidades más recientes, con el día en que llegaron a los miembros.' },
        { type: 'timeline', items: featureNews('es') },
      ],
    },
    {
      id: 'faq',
      heading: 'Preguntas frecuentes',
      blocks: [
        {
          type: 'faq',
          items: [
            { q: '¿Panfilo.ai sustituye a un abogado?', a: 'No. Panfilo.ai da información general y ayuda a organizar el proceso. Para una decisión jurídica, remite a especialistas verificados.' },
            { q: '¿Puede Panfilo.ai cambiar mi plan por sí solo?', a: 'No. Propone el cambio en una tarjeta que muestra lo que escribe, y nada cambia hasta que pulse Confirmar.' },
            { q: '¿Cómo sé si un especialista es de confianza?', a: 'Busque el sello de verificación, que el equipo concede tras revisar la identificación y el registro profesional. Confirme siempre las credenciales.' },
            { q: '¿Las consultas se pagan a través de HIMMIH TRIP?', a: 'No. El precio y el pago de una consulta se acuerdan directamente con el especialista.' },
            { q: '¿Cuánto cuesta HIMMIH TRIP?', a: 'Crear una cuenta es gratis. Los servicios de los especialistas tienen el precio que cada uno publica.' },
          ],
        },
      ],
    },
    {
      id: 'contact',
      heading: 'Hable con nosotros',
      blocks: [{ type: 'contact', topic: 'support' }],
    },
  ],
};

const sw: SitePage = {
  slug: 'platform',
  layout: 'about',
  lang: 'sw',
  nav: 'Jukwaa',
  navDescription: 'HIMMIH TRIP inachofanya, Panfilo.ai na matatizo inayoyatatua.',
  kicker: 'Tunachofanya',
  title: 'HIMMIH TRIP: kila kitu ambacho kuhamia nchi nyingine kunahitaji, mahali pamoja',
  intro: 'HIMMIH TRIP inaleta pamoja msaidizi **Panfilo.ai**, wataalamu waliothibitishwa, mashirika, nafasi za kazi, HIMMIH Buy, jumuiya kwa kila nchi, taasisi za elimu na taarifa kuhusu nchi za kwenda, ili mtu yeyote asiandae kuhamia nchi nyingine peke yake wala gizani.',
  seo: {
    title: 'Jukwaa la HIMMIH TRIP | Panfilo.ai, wataalamu na nafasi za kazi',
    description: 'Panfilo.ai inaandaa mchakato wa safari na kuuunganisha na wataalamu wa kibinadamu; nafasi za kazi, HIMMIH Buy, mashirika, jumuiya na nchi za kwenda kwenye HIMMIH TRIP.',
  },
  updated: PLATFORM_UPDATED,
  sections: [
    {
      id: 'problems',
      heading: 'Matatizo halisi ambayo HIMMIH TRIP inayatatua',
      blocks: [
        { type: 'p', text: 'Kuhamia nchi nyingine kunamaanisha kukabiliana na urasimu, gharama, nyaraka, lugha na upweke kwa wakati mmoja. Taarifa zimetawanyika kwenye tovuti nyingi, tarehe za mwisho hazina huruma na kosa moja kwenye hati linaweza kuchelewesha mchakato kwa miezi.' },
        {
          type: 'ul',
          items: [
            '**Taarifa zilizotawanyika na zinazopingana.** HIMMIH TRIP inapanga mchakato katika dashibodi na daima inaelekeza kwenye vyanzo rasmi vya nchi ya kwenda.',
            '**Makosa ya gharama kubwa.** Panfilo.ai inakagua nyaraka zilizopakiwa, inaeleza cha kurekebisha na inapendekeza kuthibitisha tu kile ambacho ukaguzi uliidhinisha.',
            '**Kutojua umwamini nani.** Wataalamu wana muhuri wa uthibitishaji, wasifu, huduma zilizochapishwa na kuweka nafasi kwa nyakati halisi.',
            '**Kutafuta kazi gizani.** Nafasi za kazi ni zile zilizochapishwa na mashirika kwenye jukwaa lenyewe, pamoja na mahitaji ya kila moja.',
            '**Kuwasili bila mtandao wa watu.** Jumuiya na vikundi vimeunganishwa na nchi ya asili na ya kwenda, ili kuwapata waliopita njia hiyo hiyo.',
            '**Kwa wataalamu na mashirika:** kuwafikia watu sahihi kwa wakati sahihi, kwa ukurasa wa kitaaluma, huduma, nafasi na zana za biashara.',
          ],
        },
      ],
    },
    {
      id: 'panfilo',
      heading: 'Panfilo.ai: kuandaa mchakato, pamoja na watu',
      blocks: [
        { type: 'p', text: '**Panfilo.ai** ni msaidizi wa akili bandia wa HIMMIH TRIP. Katika Dashibodi ya Safari anazungumza na mwanachama kuhusu mahali pa kwenda na lengo, anasoma mpango halisi na kusaidia kuandaa kila hatua: kazi, hatua muhimu, bajeti, nyaraka na mazoezi ya usaili.' },
        {
          type: 'ul',
          items: [
            '**Anapendekeza, haamui.** Kila mabadiliko kwenye mpango yanakuja kwenye kadi inayoonyesha kila sehemu anayoiandika; hakuna kinachobadilika bila uthibitisho wa mwanachama.',
            '**Anaona nyaraka.** Anatambua mwenyewe hali ya kila hati, anaeleza jinsi ya kurekebisha kile ambacho ukaguzi ulikataa na anatuma kadi ya uthibitishaji kwa kile ulichoidhinisha.',
            '**Analijua jukwaa.** Anapata wataalamu, huduma, nafasi za kazi, vikundi, malazi, bidhaa za HIMMIH Buy, taasisi za elimu na washauri kwa kile mwanachama anachoomba.',
            '**Anaweka nafasi kwa wataalamu.** Anaonyesha nyakati halisi zilizo wazi za huduma na kuandaa nafasi, ambayo mwanachama anaithibitisha.',
          ],
        },
        { type: 'note', tone: 'info', title: 'Kesi nyeti na za kisheria zinaenda kwa mtaalamu wa kibinadamu', text: 'Majibu ya Panfilo.ai ni taarifa za jumla, si ushauri wa kisheria. Kesi inapohitaji uchambuzi wa kina au idhini ya mtu — hali ya kisheria, hati nyeti, huduma ambayo jukwaa halijaorodhesha — Panfilo.ai inaelekeza kwa wataalamu waliothibitishwa na kusaidia kuweka nafasi ya mashauriano.' },
      ],
    },
    {
      id: 'offer',
      heading: 'Kila kitu ambacho jukwaa linakileta pamoja',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Wataalamu na huduma', text: 'Mawakili, washauri, wafasiri na wataalamu wengine huru, wenye muhuri wa uthibitishaji, huduma zenye bei na muda, kuweka nafasi kwa nyakati halisi na vipindi vya video kwenye jukwaa.' },
            { title: 'Mashirika yenye wasifu', text: 'Kila shirika lina ukurasa wake wenye maelezo yake, nafasi zake za kazi na bidhaa zake, vinavyosimamiwa katika HIMMIH Business.' },
            { title: 'Nafasi za kazi za HIMMIH Talent', text: 'Nafasi zilizochapishwa na mashirika kwenye jukwaa, zenye mahitaji yaliyo wazi, na wasifu wa kitaaluma kwa mwombaji. Hatuleti matangazo kutoka kwenye tovuti za nje.' },
            { title: 'HIMMIH Buy', text: 'Bidhaa na huduma kutoka kwa mashirika kwa watu wanaojiandaa kuhama au waliowasili karibuni, zenye ukurasa wa bidhaa na kikapu.' },
            { title: 'Jumuiya na vikundi', text: 'Vikundi vya uhamiaji na safari vilivyounganishwa na nchi ya asili na nchi ya kwenda, jumuiya, matukio na ujumbe wa moja kwa moja.' },
            { title: 'Taasisi za elimu', text: 'Saraka ya taasisi za elimu, ufadhili wa masomo na ushauri kwa watu watakaosoma katika nchi nyingine.' },
            { title: 'Nchi za kwenda', text: 'Kurasa kwa kila nchi na vyanzo rasmi vya kila mahali pa kwenda, ili kuthibitisha kanuni, tarehe za mwisho na ada kwenye chanzo chenyewe.' },
            { title: 'Malazi', text: 'Ofa za malazi zilizochapishwa kwenye jukwaa, kwa nchi, jiji na bei.' },
          ],
        },
      ],
    },
    {
      id: 'modo-panfilo',
      heading: 'Modo Panfilo.ai: inaandaliwa',
      blocks: [
        { type: 'p', text: '**Modo Panfilo.ai** inaandaliwa kwa ajili ya kesi ambazo mtaalamu wa kibinadamu pekee anaweza kuzitatua: huduma ambayo jukwaa halijaorodhesha, ukaguzi wa hati unaofanywa na mtu au hali ya kisheria inayohitaji idhini. Kwayo, Panfilo.ai itaweza kuwauliza wataalamu bei na muda wa mashauriano kwa kesi hiyo, na kumpa mwanachama pendekezo moja au kulinganisha matatu.' },
        { type: 'p', text: 'Modo Panfilo.ai inapatikana kwa wataalamu waliothibitishwa pekee, ambao wanaweza kuizima, kuiwekea kikomo au kuisitisha wakati wowote wanapotaka katika dashibodi yao ya kitaaluma. Mwanachama anathibitisha kila hatua. Maombi yanaanza mara tu kipengele kitakapokuwa tayari.' },
      ],
    },
    {
      id: 'why',
      heading: 'Kwa nini HIMMIH TRIP',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Kila kitu kimeunganishwa', text: 'Mpango, nyaraka, wataalamu, nafasi za kazi na jumuiya vinawasiliana: Panfilo.ai inaona mchakato mzima, si swali moja tu.' },
            { title: 'Watu nyuma ya teknolojia', text: 'Akili bandia inaandaa na kupanga; kesi zinazohitaji mtu zinaenda kwa wataalamu waliothibitishwa.' },
            { title: 'Hakuna kinachobadilika bila wewe', text: 'Kila mabadiliko kwenye mpango na kila nafasi vinasubiri uthibitisho wako, kwenye kadi inayosema hasa inachofanya.' },
            { title: 'Uaminifu unaoweza kuuthibitisha', text: 'Muhuri wa uthibitishaji kwa wataalamu, nafasi za kazi kutoka kwa mashirika ya jukwaa pekee, udhibiti wa maudhui na ulinzi dhidi ya utapeli.' },
            { title: 'Imetengenezwa kwa ajili ya watu wanaohama', text: 'Kwa Kireno, Kiingereza, Kifaransa, Kihispania na Kiswahili, pamoja na jumuiya kwa nchi ya asili na ya kwenda.' },
            { title: 'Kuanza hakugharimu chochote', text: 'Kufungua akaunti ni bure na kunakupa wasifu, Dashibodi ya Safari na ufikiaji wa jumuiya.' },
          ],
        },
      ],
    },
    {
      id: 'news',
      heading: 'Vipya',
      blocks: [
        { type: 'p', text: 'Vipengele vipya zaidi, pamoja na siku vilipowafikia wanachama.' },
        { type: 'timeline', items: featureNews('sw') },
      ],
    },
    {
      id: 'faq',
      heading: 'Maswali yanayoulizwa mara kwa mara',
      blocks: [
        {
          type: 'faq',
          items: [
            { q: 'Je, Panfilo.ai inachukua nafasi ya wakili?', a: 'Hapana. Panfilo.ai inatoa taarifa za jumla na kusaidia kupanga mchakato. Kwa uamuzi wa kisheria, inaelekeza kwa wataalamu waliothibitishwa.' },
            { q: 'Je, Panfilo.ai inaweza kubadilisha mpango wangu yenyewe?', a: 'Hapana. Inapendekeza mabadiliko kwenye kadi inayoonyesha inachoandika, na hakuna kinachobadilika hadi ubonyeze Thibitisha.' },
            { q: 'Nitajuaje kwamba mtaalamu anaweza kuaminiwa?', a: 'Tafuta muhuri wa uthibitishaji, ambao timu inautoa baada ya kukagua kitambulisho na usajili wa kitaaluma. Daima thibitisha sifa zake.' },
            { q: 'Je, mashauriano yanalipwa kupitia HIMMIH TRIP?', a: 'Hapana. Bei na malipo ya mashauriano yanakubaliwa moja kwa moja na mtaalamu.' },
            { q: 'HIMMIH TRIP inagharimu kiasi gani?', a: 'Kufungua akaunti ni bure. Huduma za wataalamu zina bei ambayo kila mmoja anaichapisha.' },
          ],
        },
      ],
    },
    {
      id: 'contact',
      heading: 'Zungumza nasi',
      blocks: [{ type: 'contact', topic: 'support' }],
    },
  ],
};

export const PLATFORM: Readonly<Record<Lang, SitePage>> = Object.freeze({ pt, en, fr, es, sw });
