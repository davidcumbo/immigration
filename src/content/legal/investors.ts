import { INVESTORS_UPDATED } from './dates';
import type { Lang, SitePage, Source } from './types';

/**
 * /investors — why invest in HIMMIH, as a pitch. Every figure is a published one, listed with its
 * publisher, date and address in the sources section (verified 2026-10-25); every statement about
 * the product is something it does today. The platform's own numbers are not printed here until the
 * staff publish them.
 */

/** The figures' sources, in the order the page cites them. Titles stay in the publisher's language. */
const SOURCES: Source[] = [
  { label: 'International Migrant Stock 2024: Key facts and figures', publisher: 'UN DESA, Population Division', date: '2025-01', url: 'https://www.un.org/development/desa/pd/sites/www.un.org.development.desa.pd/files/undesa_pd_2025_intlmigstock_2024_key_facts_and_figures_advance-unedited.pdf' },
  { label: 'World Migration Report 2026 (press release)', publisher: 'International Organization for Migration (IOM)', date: '2026-05-05', url: 'https://www.iom.int/news/iom-report-migration-drives-economies-and-development-gains-are-risk' },
  { label: 'Global Trends: Forced Displacement in 2025', publisher: 'UNHCR', date: '2026-06', url: 'https://www.unhcr.org/sites/default/files/2026-06/global-trends-report-2025.pdf' },
  { label: 'Higher Education Global Trends Report', publisher: 'UNESCO IESALC', date: '2026-06-01', url: 'https://hepo.iesalc.unesco.org/pc/page/content/202606_HEPO_New/' },
  { label: 'International migrants are a vital force in the global labour market', publisher: 'International Labour Organization (ILO)', date: '2024-12-16', url: 'https://www.ilo.org/resource/news/international-migrants-are-vital-force-global-labour-market' },
  { label: 'International Migration Outlook 2025', publisher: 'OECD', date: '2025-11', url: 'https://www.oecd.org/content/dam/oecd/en/publications/support-materials/2025/11/international-migration-outlook-2025_355ae9fd/Migration%20Outlook%20-%20infographic.pdf' },
  { label: 'Migrant integration statistics – over-qualification', publisher: 'Eurostat', date: '2026-07-07', url: 'https://ec.europa.eu/eurostat/statistics-explained/index.php?title=Migrant_integration_statistics_-_over-qualification' },
  { label: 'Goal 10: Reduce inequality within and among countries', publisher: 'United Nations (sdgs.un.org)', date: '2026', url: 'https://sdgs.un.org/goals/goal10' },
  { label: 'Relatório de Migrações e Asilo 2025', publisher: 'AIMA, Portugal', date: '2026-09', url: 'https://aima.gov.pt/docs/Relatorio_de_Migracoes_e_Asilo_2025.pdf' },
  { label: 'Labour shortages and surpluses in Europe 2024', publisher: 'European Labour Authority (EURES)', date: '2025', url: 'https://www.ela.europa.eu/nl/publications/labour-shortages-and-surpluses-europe-2024' },
  { label: 'Clio 2024 Legal Trends Report', publisher: 'Illinois Supreme Court Commission on Professionalism (2Civility), reporting Clio', date: '2024-10', url: 'https://www.2civility.org/clio-2024-legal-trends-report-identifies-ai-alternative-billing-structures-and-client-engagement-as-focus-areas-for-todays-lawyers/' },
];

const pt: SitePage = {
  slug: 'investors',
  layout: 'about',
  lang: 'pt',
  nav: 'Investidores',
  navDescription: 'Porque investir na HIMMIH TRIP: o mercado, o problema e o modelo B2B2C.',
  kicker: 'Para investidores',
  title: 'Porque investir na HIMMIH TRIP: a infraestrutura da migração',
  intro: 'A migração move centenas de milhões de pessoas e quase um bilião de dólares por ano. Quem migra e quem o ajuda continuam a trabalhar com papel, sites dispersos e intermediários de confiança duvidosa. A **HIMMIH TRIP** liga num só sistema o migrante, o especialista e a organização, com o **Panfilo.ai** no centro.',
  seo: {
    title: 'Investir na HIMMIH TRIP | O mercado da migração, modelo B2B2C',
    description: '304 milhões de migrantes e 905 mil milhões de dólares em remessas: porque a HIMMIH TRIP, com o Panfilo.ai e especialistas verificados, é o futuro da migração.',
  },
  updated: INVESTORS_UPDATED,
  sections: [
    {
      id: 'market',
      heading: 'O mercado: a migração em números',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: '304 milhões', text: 'de migrantes internacionais em meados de 2024, 3,7% da população mundial, quase o dobro de 1990 (ONU DESA, fonte 1).' },
            { title: '905 mil milhões de dólares', text: 'em remessas em 2024, 685 mil milhões para países de rendimento baixo e médio (OIM, fonte 2).' },
            { title: '167,7 milhões', text: 'de trabalhadores migrantes em 2022, 4,7% da força de trabalho mundial (OIT, fonte 5).' },
            { title: '6,2 milhões', text: 'de novos imigrantes permanentes nos países da OCDE em 2024, mais 15% do que em 2019 (OCDE, fonte 6).' },
            { title: '7,3 milhões', text: 'de estudantes a estudar fora do seu país em 2023, o triplo de 2000 (UNESCO, fonte 4).' },
            { title: '117,8 milhões', text: 'de pessoas deslocadas à força no fim de 2025, uma em cada 70 pessoas no mundo (ACNUR, fonte 3).' },
          ],
        },
      ],
    },
    {
      id: 'problem',
      heading: 'O problema: migrar ainda custa caro e corre mal',
      blocks: [
        {
          type: 'ul',
          items: [
            '**Talento desperdiçado.** Na União Europeia, 41,4% dos trabalhadores de fora da UE têm um emprego abaixo da sua qualificação, contra 20,0% dos nacionais (Eurostat, 2025, fonte 7).',
            '**Dinheiro que se perde no caminho.** Enviar dinheiro para casa custa em média 6,36% do valor enviado; a meta da ONU para 2030 é menos de 3% (fonte 8).',
            '**Processos que entopem.** Em Portugal, a AIMA emitiu 337 880 autorizações de residência em 2025, mais 55% do que no ano anterior (fonte 9): a procura cresce mais depressa do que a capacidade de resposta.',
            '**Especialistas que não chegam a quem precisa.** A Europa tinha 430 profissões em falta, e 98% delas tinham excedente noutro país (ELA, fonte 10): o problema é ligar as pessoas certas.',
          ],
        },
      ],
    },
    {
      id: 'solution',
      heading: 'A solução: um sistema que liga as três partes',
      blocks: [
        { type: 'p', text: 'A HIMMIH TRIP não é mais um site de informação. É a infraestrutura onde o processo acontece: o migrante prepara-o, o especialista é encontrado, marcado e pago diretamente, e a organização contrata e vende.' },
        {
          type: 'cards',
          items: [
            { title: 'Panfilo.ai', text: 'Um assistente de IA que lê o plano real do membro, prepara tarefas, orçamento e documentos, analisa os documentos carregados e propõe cada alteração num cartão que o membro confirma.' },
            { title: 'Do assistente para a pessoa', text: 'Nos casos críticos e jurídicos, o Panfilo.ai encaminha para especialistas verificados e marca a consulta em horários reais, por vídeo na própria plataforma.' },
            { title: 'Organizações', text: 'Página própria, vagas HIMMIH Talent e produtos no HIMMIH Buy, geridos no HIMMIH Business.' },
            { title: 'Comunidade', text: 'Grupos ligados ao país de origem e de destino, que trazem as pessoas e as fazem voltar.' },
          ],
        },
      ],
    },
    {
      id: 'model',
      heading: 'Modelo de negócio: B2B2C',
      blocks: [
        { type: 'p', text: 'A HIMMIH TRIP serve empresas e profissionais (B2B) para chegarem às pessoas (C) no momento em que mais precisam deles. O membro entra sem custo; o valor vem de quem quer servi-lo.' },
        {
          type: 'table',
          caption: 'Quem usa a HIMMIH TRIP e como a plataforma ganha',
          head: ['Quem', 'O que recebe', 'Receita hoje'],
          rows: [
            ['Membros (C)', 'Conta gratuita, Painel de Viagem, Panfilo.ai, comunidade', 'Planos pagos com mais Panfilo.ai'],
            ['Anunciantes (B)', 'Campanhas no HIMMIH Ads para um público que está a decidir a mudança', 'Campanhas pagas no HIMMIH Ads'],
            ['Especialistas (B)', 'Página profissional, serviços, marcações e sessões por vídeo', 'Sem comissão sobre as consultas, pagas diretamente ao especialista'],
            ['Organizações (B)', 'Página própria, vagas HIMMIH Talent e loja no HIMMIH Buy', 'Sem custo hoje'],
          ],
        },
      ],
    },
    {
      id: 'why-now',
      heading: 'Porquê agora',
      blocks: [
        {
          type: 'ul',
          items: [
            '**A IA já é ferramenta de trabalho.** 79% dos profissionais do direito usavam IA em 2024, contra 19% em 2023 (fonte 11). Quem migra e quem o ajuda estão prontos para um assistente que trabalha com eles.',
            '**A procura não para.** O número de migrantes quase duplicou desde 1990, e os novos imigrantes permanentes na OCDE estão 15% acima de 2019 (fontes 1 e 6).',
            '**O produto está no ar.** O Panfilo.ai, os especialistas com marcação e vídeo, o HIMMIH Talent, o HIMMIH Buy e o HIMMIH Ads funcionam hoje em immitrip.com, em cinco línguas.',
          ],
        },
        { type: 'note', tone: 'info', title: 'A HIMMIH TRIP é o futuro da migração', text: 'Cada processo preparado com o Panfilo.ai deixa a próxima pessoa mais bem servida: mais especialistas, mais organizações e mais comunidade num só lugar.' },
      ],
    },
    {
      id: 'sources',
      heading: 'Fontes',
      blocks: [
        { type: 'p', text: 'Todos os números desta página vêm de publicações oficiais ou de instituições reconhecidas, verificadas em 25 de outubro de 2026.' },
        { type: 'sources', items: SOURCES },
      ],
    },
    {
      id: 'contact',
      heading: 'Fale com a equipa',
      blocks: [{ type: 'contact', topic: 'support' }],
    },
  ],
};

const en: SitePage = {
  slug: 'investors',
  layout: 'about',
  lang: 'en',
  nav: 'Investors',
  navDescription: 'Why invest in HIMMIH TRIP: the market, the problem and the B2B2C model.',
  kicker: 'For investors',
  title: 'Why invest in HIMMIH TRIP: the infrastructure of migration',
  intro: 'Migration moves hundreds of millions of people and almost a trillion dollars a year. People who migrate and those who help them still work with paper, scattered sites and intermediaries of doubtful trust. **HIMMIH TRIP** connects the migrant, the specialist and the organization in one system, with **Panfilo.ai** at its centre.',
  seo: {
    title: 'Invest in HIMMIH TRIP | The migration market, a B2B2C model',
    description: '304 million migrants and USD 905 billion in remittances: why HIMMIH TRIP, with Panfilo.ai and verified specialists, is an investment in the future of migration.',
  },
  updated: INVESTORS_UPDATED,
  sections: [
    {
      id: 'market',
      heading: 'The market: migration in numbers',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: '304 million', text: 'international migrants in mid-2024, 3.7% of the world\'s population, almost double 1990 (UN DESA, source 1).' },
            { title: 'USD 905 billion', text: 'in remittances in 2024, USD 685 billion of it to low- and middle-income countries (IOM, source 2).' },
            { title: '167.7 million', text: 'migrant workers in 2022, 4.7% of the global labour force (ILO, source 5).' },
            { title: '6.2 million', text: 'new permanent immigrants to OECD countries in 2024, 15% more than in 2019 (OECD, source 6).' },
            { title: '7.3 million', text: 'students studying outside their country in 2023, three times as many as in 2000 (UNESCO, source 4).' },
            { title: '117.8 million', text: 'forcibly displaced people at the end of 2025, one in every 70 people in the world (UNHCR, source 3).' },
          ],
        },
      ],
    },
    {
      id: 'problem',
      heading: 'The problem: migrating is still costly and goes wrong',
      blocks: [
        {
          type: 'ul',
          items: [
            '**Wasted talent.** In the European Union, 41.4% of workers from outside the EU hold a job below their qualification, against 20.0% of nationals (Eurostat, 2025, source 7).',
            '**Money lost on the way.** Sending money home costs on average 6.36% of the amount sent; the UN target for 2030 is below 3% (source 8).',
            '**Clogged processes.** In Portugal, AIMA issued 337,880 residence permits in 2025, 55% more than the year before (source 9): demand grows faster than the capacity to answer it.',
            '**Specialists who do not reach those who need them.** Europe had 430 shortage occupations, and 98% of them were in surplus in another country (ELA, source 10): the problem is connecting the right people.',
          ],
        },
      ],
    },
    {
      id: 'solution',
      heading: 'The solution: one system that connects the three sides',
      blocks: [
        { type: 'p', text: 'HIMMIH TRIP is not one more information site. It is the infrastructure where the process happens: the migrant prepares it, the specialist is found, booked and paid directly, and the organization hires and sells.' },
        {
          type: 'cards',
          items: [
            { title: 'Panfilo.ai', text: 'An AI assistant that reads the member\'s real plan, prepares tasks, budget and documents, reviews the uploaded documents and proposes every change on a card the member confirms.' },
            { title: 'From the assistant to a person', text: 'In critical and legal cases, Panfilo.ai points to verified specialists and books the consultation at real times, by video on the platform itself.' },
            { title: 'Organizations', text: 'Their own page, HIMMIH Talent openings and products on HIMMIH Buy, managed in HIMMIH Business.' },
            { title: 'Community', text: 'Groups linked to the country of origin and of destination, which bring people in and bring them back.' },
          ],
        },
      ],
    },
    {
      id: 'model',
      heading: 'Business model: B2B2C',
      blocks: [
        { type: 'p', text: 'HIMMIH TRIP serves businesses and professionals (B2B) to reach people (C) at the moment they need them most. The member joins at no cost; the value comes from those who want to serve them.' },
        {
          type: 'table',
          caption: 'Who uses HIMMIH TRIP and how the platform earns',
          head: ['Who', 'What they get', 'Revenue today'],
          rows: [
            ['Members (C)', 'A free account, the Travel Dashboard, Panfilo.ai, the community', 'Paid plans with more Panfilo.ai'],
            ['Advertisers (B)', 'HIMMIH Ads campaigns for an audience deciding on a move', 'Paid HIMMIH Ads campaigns'],
            ['Specialists (B)', 'A professional page, services, bookings and video sessions', 'No commission on consultations, paid directly to the specialist'],
            ['Organizations (B)', 'Their own page, HIMMIH Talent openings and a HIMMIH Buy shop', 'No charge today'],
          ],
        },
      ],
    },
    {
      id: 'why-now',
      heading: 'Why now',
      blocks: [
        {
          type: 'ul',
          items: [
            '**AI is already a work tool.** 79% of legal professionals used AI in 2024, up from 19% in 2023 (source 11). People who migrate and those who help them are ready for an assistant that works with them.',
            '**Demand does not stop.** The number of migrants has almost doubled since 1990, and new permanent immigrants to the OECD are 15% above 2019 (sources 1 and 6).',
            '**The product is live.** Panfilo.ai, specialists with booking and video, HIMMIH Talent, HIMMIH Buy and HIMMIH Ads work today at immitrip.com, in five languages.',
          ],
        },
        { type: 'note', tone: 'info', title: 'HIMMIH TRIP is the future of migration', text: 'Every process prepared with Panfilo.ai leaves the next person better served: more specialists, more organizations and more community in one place.' },
      ],
    },
    {
      id: 'sources',
      heading: 'Sources',
      blocks: [
        { type: 'p', text: 'Every figure on this page comes from official publications or recognized institutions, checked on 25 October 2026.' },
        { type: 'sources', items: SOURCES },
      ],
    },
    {
      id: 'contact',
      heading: 'Talk to the team',
      blocks: [{ type: 'contact', topic: 'support' }],
    },
  ],
};

const fr: SitePage = {
  slug: 'investors',
  layout: 'about',
  lang: 'fr',
  nav: 'Investisseurs',
  navDescription: 'Pourquoi investir dans HIMMIH TRIP : le marché, le problème et le modèle B2B2C.',
  kicker: 'Pour les investisseurs',
  title: 'Pourquoi investir dans HIMMIH TRIP : l\'infrastructure de la migration',
  intro: 'La migration met en mouvement des centaines de millions de personnes et près de mille milliards de dollars par an. Ceux qui migrent et ceux qui les aident travaillent encore avec du papier, des sites éparpillés et des intermédiaires de confiance douteuse. **HIMMIH TRIP** relie dans un seul système le migrant, le spécialiste et l\'organisation, avec **Panfilo.ai** au centre.',
  seo: {
    title: 'Investir dans HIMMIH TRIP | Marché de la migration, modèle B2B2C',
    description: '304 millions de migrants et 905 milliards de dollars de transferts : pourquoi HIMMIH TRIP, avec Panfilo.ai et des spécialistes vérifiés, est l\'avenir de la migration.',
  },
  updated: INVESTORS_UPDATED,
  sections: [
    {
      id: 'market',
      heading: 'Le marché : la migration en chiffres',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: '304 millions', text: 'de migrants internationaux à la mi-2024, 3,7 % de la population mondiale, presque le double de 1990 (ONU DESA, source 1).' },
            { title: '905 milliards de dollars', text: 'de transferts de fonds en 2024, dont 685 milliards vers les pays à revenu faible et intermédiaire (OIM, source 2).' },
            { title: '167,7 millions', text: 'de travailleurs migrants en 2022, 4,7 % de la main-d\'œuvre mondiale (OIT, source 5).' },
            { title: '6,2 millions', text: 'de nouveaux immigrés permanents dans les pays de l\'OCDE en 2024, 15 % de plus qu\'en 2019 (OCDE, source 6).' },
            { title: '7,3 millions', text: 'd\'étudiants hors de leur pays en 2023, trois fois plus qu\'en 2000 (UNESCO, source 4).' },
            { title: '117,8 millions', text: 'de personnes déplacées de force fin 2025, une personne sur 70 dans le monde (HCR, source 3).' },
          ],
        },
      ],
    },
    {
      id: 'problem',
      heading: 'Le problème : migrer coûte encore cher et tourne mal',
      blocks: [
        {
          type: 'ul',
          items: [
            '**Des talents gaspillés.** Dans l\'Union européenne, 41,4 % des travailleurs venus de hors de l\'UE occupent un emploi en dessous de leur qualification, contre 20,0 % des nationaux (Eurostat, 2025, source 7).',
            '**De l\'argent perdu en route.** Envoyer de l\'argent chez soi coûte en moyenne 6,36 % du montant envoyé ; l\'objectif de l\'ONU pour 2030 est de moins de 3 % (source 8).',
            '**Des démarches engorgées.** Au Portugal, l\'AIMA a délivré 337 880 titres de séjour en 2025, 55 % de plus que l\'année précédente (source 9) : la demande croît plus vite que la capacité de réponse.',
            '**Des spécialistes qui n\'atteignent pas ceux qui en ont besoin.** L\'Europe comptait 430 métiers en pénurie, et 98 % d\'entre eux étaient excédentaires dans un autre pays (ELA, source 10) : le problème est de relier les bonnes personnes.',
          ],
        },
      ],
    },
    {
      id: 'solution',
      heading: 'La solution : un système qui relie les trois parties',
      blocks: [
        { type: 'p', text: 'HIMMIH TRIP n\'est pas un site d\'information de plus. C\'est l\'infrastructure où la démarche a lieu : le migrant la prépare, le spécialiste est trouvé, réservé et payé directement, et l\'organisation recrute et vend.' },
        {
          type: 'cards',
          items: [
            { title: 'Panfilo.ai', text: 'Un assistant d\'IA qui lit le vrai plan du membre, prépare tâches, budget et documents, analyse les documents envoyés et propose chaque changement sur une carte que le membre confirme.' },
            { title: 'De l\'assistant à la personne', text: 'Dans les cas critiques et juridiques, Panfilo.ai oriente vers des spécialistes vérifiés et réserve la consultation sur de vrais créneaux, en vidéo sur la plateforme elle-même.' },
            { title: 'Organisations', text: 'Leur propre page, des offres HIMMIH Talent et des produits sur HIMMIH Buy, gérés dans HIMMIH Business.' },
            { title: 'Communauté', text: 'Des groupes liés au pays d\'origine et de destination, qui attirent les personnes et les font revenir.' },
          ],
        },
      ],
    },
    {
      id: 'model',
      heading: 'Modèle économique : B2B2C',
      blocks: [
        { type: 'p', text: 'HIMMIH TRIP sert les entreprises et les professionnels (B2B) pour atteindre les personnes (C) au moment où elles en ont le plus besoin. Le membre entre sans frais ; la valeur vient de ceux qui veulent le servir.' },
        {
          type: 'table',
          caption: 'Qui utilise HIMMIH TRIP et comment la plateforme gagne',
          head: ['Qui', 'Ce qu\'ils reçoivent', 'Revenus aujourd\'hui'],
          rows: [
            ['Membres (C)', 'Un compte gratuit, le Tableau de voyage, Panfilo.ai, la communauté', 'Des formules payantes avec plus de Panfilo.ai'],
            ['Annonceurs (B)', 'Des campagnes HIMMIH Ads pour un public qui décide de partir', 'Des campagnes HIMMIH Ads payantes'],
            ['Spécialistes (B)', 'Une page professionnelle, des services, des réservations et des séances vidéo', 'Aucune commission sur les consultations, payées directement au spécialiste'],
            ['Organisations (B)', 'Leur propre page, des offres HIMMIH Talent et une boutique HIMMIH Buy', 'Gratuit aujourd\'hui'],
          ],
        },
      ],
    },
    {
      id: 'why-now',
      heading: 'Pourquoi maintenant',
      blocks: [
        {
          type: 'ul',
          items: [
            '**L\'IA est déjà un outil de travail.** 79 % des professionnels du droit utilisaient l\'IA en 2024, contre 19 % en 2023 (source 11). Ceux qui migrent et ceux qui les aident sont prêts pour un assistant qui travaille avec eux.',
            '**La demande ne s\'arrête pas.** Le nombre de migrants a presque doublé depuis 1990, et les nouveaux immigrés permanents dans l\'OCDE dépassent de 15 % le niveau de 2019 (sources 1 et 6).',
            '**Le produit est en ligne.** Panfilo.ai, les spécialistes avec réservation et vidéo, HIMMIH Talent, HIMMIH Buy et HIMMIH Ads fonctionnent aujourd\'hui sur immitrip.com, en cinq langues.',
          ],
        },
        { type: 'note', tone: 'info', title: 'HIMMIH TRIP est l\'avenir de la migration', text: 'Chaque démarche préparée avec Panfilo.ai sert mieux la personne suivante : plus de spécialistes, plus d\'organisations et plus de communauté au même endroit.' },
      ],
    },
    {
      id: 'sources',
      heading: 'Sources',
      blocks: [
        { type: 'p', text: 'Tous les chiffres de cette page proviennent de publications officielles ou d\'institutions reconnues, vérifiées le 25 octobre 2026.' },
        { type: 'sources', items: SOURCES },
      ],
    },
    {
      id: 'contact',
      heading: 'Parler à l\'équipe',
      blocks: [{ type: 'contact', topic: 'support' }],
    },
  ],
};

const es: SitePage = {
  slug: 'investors',
  layout: 'about',
  lang: 'es',
  nav: 'Inversores',
  navDescription: 'Por qué invertir en HIMMIH TRIP: el mercado, el problema y el modelo B2B2C.',
  kicker: 'Para inversores',
  title: 'Por qué invertir en HIMMIH TRIP: la infraestructura de la migración',
  intro: 'La migración mueve a cientos de millones de personas y casi un billón de dólares al año. Quienes migran y quienes les ayudan siguen trabajando con papel, sitios dispersos e intermediarios de confianza dudosa. **HIMMIH TRIP** une en un solo sistema al migrante, al especialista y a la organización, con **Panfilo.ai** en el centro.',
  seo: {
    title: 'Invertir en HIMMIH TRIP | Mercado de la migración, modelo B2B2C',
    description: '304 millones de migrantes y 905 000 millones de dólares en remesas: por qué HIMMIH TRIP, con Panfilo.ai y especialistas verificados, es el futuro de la migración.',
  },
  updated: INVESTORS_UPDATED,
  sections: [
    {
      id: 'market',
      heading: 'El mercado: la migración en cifras',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: '304 millones', text: 'de migrantes internacionales a mediados de 2024, el 3,7% de la población mundial, casi el doble que en 1990 (ONU DESA, fuente 1).' },
            { title: '905 000 millones de dólares', text: 'en remesas en 2024, 685 000 millones de ellos hacia países de ingresos bajos y medianos (OIM, fuente 2).' },
            { title: '167,7 millones', text: 'de trabajadores migrantes en 2022, el 4,7% de la fuerza laboral mundial (OIT, fuente 5).' },
            { title: '6,2 millones', text: 'de nuevos inmigrantes permanentes en los países de la OCDE en 2024, un 15% más que en 2019 (OCDE, fuente 6).' },
            { title: '7,3 millones', text: 'de estudiantes fuera de su país en 2023, el triple que en 2000 (UNESCO, fuente 4).' },
            { title: '117,8 millones', text: 'de personas desplazadas por la fuerza a finales de 2025, una de cada 70 personas en el mundo (ACNUR, fuente 3).' },
          ],
        },
      ],
    },
    {
      id: 'problem',
      heading: 'El problema: migrar todavía cuesta caro y sale mal',
      blocks: [
        {
          type: 'ul',
          items: [
            '**Talento desperdiciado.** En la Unión Europea, el 41,4% de los trabajadores de fuera de la UE tiene un empleo por debajo de su cualificación, frente al 20,0% de los nacionales (Eurostat, 2025, fuente 7).',
            '**Dinero que se pierde por el camino.** Enviar dinero a casa cuesta de media el 6,36% del importe enviado; la meta de la ONU para 2030 es menos del 3% (fuente 8).',
            '**Procesos colapsados.** En Portugal, la AIMA emitió 337 880 permisos de residencia en 2025, un 55% más que el año anterior (fuente 9): la demanda crece más rápido que la capacidad de respuesta.',
            '**Especialistas que no llegan a quien los necesita.** Europa tenía 430 profesiones con escasez, y el 98% de ellas tenían excedente en otro país (ELA, fuente 10): el problema es conectar a las personas adecuadas.',
          ],
        },
      ],
    },
    {
      id: 'solution',
      heading: 'La solución: un sistema que une a las tres partes',
      blocks: [
        { type: 'p', text: 'HIMMIH TRIP no es un sitio de información más. Es la infraestructura donde ocurre el proceso: el migrante lo prepara, el especialista se encuentra, se reserva y se paga directamente, y la organización contrata y vende.' },
        {
          type: 'cards',
          items: [
            { title: 'Panfilo.ai', text: 'Un asistente de IA que lee el plan real del miembro, prepara tareas, presupuesto y documentos, analiza los documentos subidos y propone cada cambio en una tarjeta que el miembro confirma.' },
            { title: 'Del asistente a la persona', text: 'En los casos críticos y jurídicos, Panfilo.ai remite a especialistas verificados y reserva la consulta en horarios reales, por vídeo en la propia plataforma.' },
            { title: 'Organizaciones', text: 'Página propia, vacantes HIMMIH Talent y productos en HIMMIH Buy, gestionados en HIMMIH Business.' },
            { title: 'Comunidad', text: 'Grupos vinculados al país de origen y de destino, que atraen a las personas y las hacen volver.' },
          ],
        },
      ],
    },
    {
      id: 'model',
      heading: 'Modelo de negocio: B2B2C',
      blocks: [
        { type: 'p', text: 'HIMMIH TRIP sirve a empresas y profesionales (B2B) para llegar a las personas (C) en el momento en que más los necesitan. El miembro entra sin coste; el valor viene de quienes quieren atenderle.' },
        {
          type: 'table',
          caption: 'Quién usa HIMMIH TRIP y cómo gana la plataforma',
          head: ['Quién', 'Qué recibe', 'Ingresos hoy'],
          rows: [
            ['Miembros (C)', 'Cuenta gratuita, Panel de Viaje, Panfilo.ai, comunidad', 'Planes de pago con más Panfilo.ai'],
            ['Anunciantes (B)', 'Campañas en HIMMIH Ads para un público que está decidiendo el cambio', 'Campañas de pago en HIMMIH Ads'],
            ['Especialistas (B)', 'Página profesional, servicios, reservas y sesiones por vídeo', 'Sin comisión sobre las consultas, pagadas directamente al especialista'],
            ['Organizaciones (B)', 'Página propia, vacantes HIMMIH Talent y tienda en HIMMIH Buy', 'Sin coste hoy'],
          ],
        },
      ],
    },
    {
      id: 'why-now',
      heading: 'Por qué ahora',
      blocks: [
        {
          type: 'ul',
          items: [
            '**La IA ya es una herramienta de trabajo.** El 79% de los profesionales del derecho usaba IA en 2024, frente al 19% en 2023 (fuente 11). Quienes migran y quienes les ayudan están listos para un asistente que trabaja con ellos.',
            '**La demanda no se detiene.** El número de migrantes casi se ha duplicado desde 1990, y los nuevos inmigrantes permanentes en la OCDE están un 15% por encima de 2019 (fuentes 1 y 6).',
            '**El producto está en marcha.** Panfilo.ai, los especialistas con reserva y vídeo, HIMMIH Talent, HIMMIH Buy y HIMMIH Ads funcionan hoy en immitrip.com, en cinco idiomas.',
          ],
        },
        { type: 'note', tone: 'info', title: 'HIMMIH TRIP es el futuro de la migración', text: 'Cada proceso preparado con Panfilo.ai deja a la siguiente persona mejor atendida: más especialistas, más organizaciones y más comunidad en un solo lugar.' },
      ],
    },
    {
      id: 'sources',
      heading: 'Fuentes',
      blocks: [
        { type: 'p', text: 'Todas las cifras de esta página proceden de publicaciones oficiales o de instituciones reconocidas, comprobadas el 25 de octubre de 2026.' },
        { type: 'sources', items: SOURCES },
      ],
    },
    {
      id: 'contact',
      heading: 'Hable con el equipo',
      blocks: [{ type: 'contact', topic: 'support' }],
    },
  ],
};

const sw: SitePage = {
  slug: 'investors',
  layout: 'about',
  lang: 'sw',
  nav: 'Wawekezaji',
  navDescription: 'Kwa nini uwekeze katika HIMMIH TRIP: soko, tatizo na mtindo wa B2B2C.',
  kicker: 'Kwa wawekezaji',
  title: 'Kwa nini uwekeze katika HIMMIH TRIP: miundombinu ya uhamiaji',
  intro: 'Uhamiaji unawahamisha mamia ya mamilioni ya watu na karibu dola trilioni moja kwa mwaka. Watu wanaohama na wale wanaowasaidia bado wanafanya kazi kwa makaratasi, tovuti zilizotawanyika na madalali wasioaminika kwa uhakika. **HIMMIH TRIP** inaunganisha mhamiaji, mtaalamu na shirika katika mfumo mmoja, na **Panfilo.ai** ikiwa katikati yake.',
  seo: {
    title: 'Wekeza katika HIMMIH TRIP | Soko la uhamiaji, mtindo wa B2B2C',
    description: 'Wahamiaji milioni 304 na USD bilioni 905 za fedha zinazotumwa nyumbani: kwa nini HIMMIH TRIP, pamoja na Panfilo.ai na wataalamu waliothibitishwa, ni uwekezaji.',
  },
  updated: INVESTORS_UPDATED,
  sections: [
    {
      id: 'market',
      heading: 'Soko: uhamiaji kwa takwimu',
      blocks: [
        {
          type: 'cards',
          items: [
            { title: 'Milioni 304', text: 'wahamiaji wa kimataifa katikati ya mwaka 2024, 3.7% ya idadi ya watu duniani, karibu mara mbili ya mwaka 1990 (UN DESA, chanzo 1).' },
            { title: 'USD bilioni 905', text: 'za fedha zilizotumwa nyumbani mwaka 2024, kati yake USD bilioni 685 kwenda nchi za kipato cha chini na cha kati (IOM, chanzo 2).' },
            { title: 'Milioni 167.7', text: 'wafanyakazi wahamiaji mwaka 2022, 4.7% ya nguvu kazi ya dunia (ILO, chanzo 5).' },
            { title: 'Milioni 6.2', text: 'wahamiaji wapya wa kudumu katika nchi za OECD mwaka 2024, 15% zaidi ya mwaka 2019 (OECD, chanzo 6).' },
            { title: 'Milioni 7.3', text: 'wanafunzi wanaosoma nje ya nchi zao mwaka 2023, mara tatu ya idadi ya mwaka 2000 (UNESCO, chanzo 4).' },
            { title: 'Milioni 117.8', text: 'watu waliolazimishwa kuhama makazi yao mwishoni mwa mwaka 2025, mtu mmoja kati ya kila watu 70 duniani (UNHCR, chanzo 3).' },
          ],
        },
      ],
    },
    {
      id: 'problem',
      heading: 'Tatizo: kuhama bado ni ghali na kunakwenda kombo',
      blocks: [
        {
          type: 'ul',
          items: [
            '**Vipaji vinavyopotea.** Katika Umoja wa Ulaya, 41.4% ya wafanyakazi kutoka nje ya EU wana kazi iliyo chini ya sifa zao, ukilinganisha na 20.0% ya raia (Eurostat, 2025, chanzo 7).',
            '**Pesa inayopotea njiani.** Kutuma pesa nyumbani kunagharimu wastani wa 6.36% ya kiasi kinachotumwa; lengo la Umoja wa Mataifa kwa 2030 ni chini ya 3% (chanzo 8).',
            '**Michakato iliyokwama.** Nchini Ureno, AIMA ilitoa vibali vya ukaazi 337,880 mwaka 2025, 55% zaidi ya mwaka uliotangulia (chanzo 9): mahitaji yanakua haraka kuliko uwezo wa kuyajibu.',
            '**Wataalamu wasiowafikia wanaowahitaji.** Ulaya ilikuwa na kazi 430 zenye uhaba, na 98% kati yake zilikuwa na ziada katika nchi nyingine (ELA, chanzo 10): tatizo ni kuwaunganisha watu sahihi.',
          ],
        },
      ],
    },
    {
      id: 'solution',
      heading: 'Suluhisho: mfumo mmoja unaounganisha pande tatu',
      blocks: [
        { type: 'p', text: 'HIMMIH TRIP si tovuti nyingine tu ya taarifa. Ni miundombinu ambapo mchakato unafanyika: mhamiaji anauandaa, mtaalamu anapatikana, anawekewa nafasi na kulipwa moja kwa moja, na shirika linaajiri na kuuza.' },
        {
          type: 'cards',
          items: [
            { title: 'Panfilo.ai', text: 'Msaidizi wa AI anayesoma mpango halisi wa mwanachama, anaandaa kazi, bajeti na nyaraka, anakagua nyaraka zilizopakiwa na kupendekeza kila mabadiliko kwenye kadi ambayo mwanachama anaithibitisha.' },
            { title: 'Kutoka kwa msaidizi hadi kwa mtu', text: 'Katika kesi nyeti na za kisheria, Panfilo.ai inaelekeza kwa wataalamu waliothibitishwa na kuweka nafasi ya mashauriano katika nyakati halisi, kwa video kwenye jukwaa lenyewe.' },
            { title: 'Mashirika', text: 'Ukurasa wao wenyewe, nafasi za kazi za HIMMIH Talent na bidhaa kwenye HIMMIH Buy, vinavyosimamiwa katika HIMMIH Business.' },
            { title: 'Jumuiya', text: 'Vikundi vilivyounganishwa na nchi ya asili na ya kwenda, vinavyowaleta watu na kuwarudisha.' },
          ],
        },
      ],
    },
    {
      id: 'model',
      heading: 'Mtindo wa biashara: B2B2C',
      blocks: [
        { type: 'p', text: 'HIMMIH TRIP inahudumia biashara na wataalamu (B2B) ili wawafikie watu (C) wakati wanapowahitaji zaidi. Mwanachama anajiunga bila gharama; thamani inatoka kwa wale wanaotaka kuwahudumia.' },
        {
          type: 'table',
          caption: 'Nani anatumia HIMMIH TRIP na jinsi jukwaa linavyopata mapato',
          head: ['Nani', 'Anachopata', 'Mapato leo'],
          rows: [
            ['Wanachama (C)', 'Akaunti ya bure, Dashibodi ya Safari, Panfilo.ai, jumuiya', 'Mipango ya kulipia yenye Panfilo.ai zaidi'],
            ['Watangazaji (B)', 'Kampeni za HIMMIH Ads kwa hadhira inayofanya uamuzi wa kuhama', 'Kampeni za HIMMIH Ads za kulipia'],
            ['Wataalamu (B)', 'Ukurasa wa kitaaluma, huduma, nafasi na vipindi vya video', 'Hakuna kamisheni kwenye mashauriano, yanalipwa moja kwa moja kwa mtaalamu'],
            ['Mashirika (B)', 'Ukurasa wao wenyewe, nafasi za kazi za HIMMIH Talent na duka la HIMMIH Buy', 'Hakuna malipo leo'],
          ],
        },
      ],
    },
    {
      id: 'why-now',
      heading: 'Kwa nini sasa',
      blocks: [
        {
          type: 'ul',
          items: [
            '**AI tayari ni zana ya kazi.** 79% ya wataalamu wa sheria walitumia AI mwaka 2024, kutoka 19% mwaka 2023 (chanzo 11). Watu wanaohama na wale wanaowasaidia wako tayari kwa msaidizi anayefanya kazi pamoja nao.',
            '**Mahitaji hayasimami.** Idadi ya wahamiaji imekaribia kuongezeka mara mbili tangu 1990, na wahamiaji wapya wa kudumu katika OECD wako 15% juu ya mwaka 2019 (vyanzo 1 na 6).',
            '**Bidhaa iko hewani.** Panfilo.ai, wataalamu wenye kuweka nafasi na video, HIMMIH Talent, HIMMIH Buy na HIMMIH Ads vinafanya kazi leo kwenye immitrip.com, kwa lugha tano.',
          ],
        },
        { type: 'note', tone: 'info', title: 'HIMMIH TRIP ni mustakabali wa uhamiaji', text: 'Kila mchakato unaoandaliwa pamoja na Panfilo.ai unamwacha mtu anayefuata akihudumiwa vizuri zaidi: wataalamu zaidi, mashirika zaidi na jumuiya zaidi mahali pamoja.' },
      ],
    },
    {
      id: 'sources',
      heading: 'Vyanzo',
      blocks: [
        { type: 'p', text: 'Kila takwimu kwenye ukurasa huu inatoka kwa machapisho rasmi au taasisi zinazotambulika, zilizokaguliwa tarehe 25 Oktoba 2026.' },
        { type: 'sources', items: SOURCES },
      ],
    },
    {
      id: 'contact',
      heading: 'Zungumza na timu',
      blocks: [{ type: 'contact', topic: 'support' }],
    },
  ],
};

export const INVESTORS: Readonly<Record<Lang, SitePage>> = Object.freeze({ pt, en, fr, es, sw });
