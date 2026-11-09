import { marker, step, target, type GuideChapter } from '../chapters';

/**
 * The social app's chapters (immitrip.com). Words: src/lib/i18n/locales/*.ts, keys `guide*`.
 */

/**
 * In the order they are tried when several may open on the same page (the Painel de Viagem: its
 * documents first, then the interview, then reading an answer aloud).
 */
export const SOCIAL_CHAPTERS: readonly GuideChapter[] = [
  // ── Home ──────────────────────────────────────────────────────────────────────────────────
  {
    name: 'feed',
    route: /^\/$/,
    steps: [
      step(target(marker('feed-create'), 'guideFeedPlus', 'Toque em + para criar.'), 'pill'),
      step(target(marker('feed-story'), 'guideFeedStory', 'Comece pela sua primeira story.'), 'pill'),
      step(target(marker('story-media'), 'guideFeedStoryMedia', 'Escolha uma foto ou um vídeo, ou escreva um texto.'), 'card', { until: 'story-media' }),
      step(target(marker('story-publish'), 'guideFeedStoryPublish', 'Tudo pronto? Toque para publicar.'), 'tile', { until: 'story-published', place: 'above' }),
      step(target(marker('feed-create'), 'guideFeedJourneyPlus', 'Agora, a sua viagem: toque em +.'), 'card'),
      step(target(marker('feed-journey'), 'guideFeedJourney', 'Toque aqui para falar com o Panfilo.ai.'), 'cloud'),
      step(target(marker('feed-panfilo'), 'guideFeedJourneySend', 'Diga para onde quer ir e toque em enviar.'), 'cloud', { until: 'journey-sent', place: 'above' }),
    ],
  },
  {
    name: 'menu',
    route: null,
    steps: [step(target(marker('menu-create'), 'guideMenuCreate', 'Também pode criar a partir do menu.'), 'pill')],
  },

  // ── Painel de Viagem ──────────────────────────────────────────────────────────────────────
  {
    name: 'journey',
    route: /^\/my-journey\/?$/,
    steps: [
      step(target(marker('journey-tool-documents'), 'guideJourneyDocuments', 'Guarde aqui os documentos da sua viagem.'), 'card'),
      step(target(marker('journey-add-document'), 'guideJourneyAddDocument', 'Adicione o seu primeiro documento.'), 'card'),
    ],
  },
  {
    name: 'interview',
    route: /^\/my-journey\/?$/,
    steps: [
      step(target(marker('journey-tool-prep'), 'guideInterviewTool', 'Treine a entrevista do visto com o Panfilo.ai.'), 'cloud'),
      step(target(marker('interview-start'), 'guideInterviewStart', 'Comece a simulação quando estiver pronto.'), 'cloud'),
    ],
  },
  {
    name: 'read_aloud',
    route: /^\/my-journey\/?$/,
    steps: [step(target(marker('panfilo-read-aloud'), 'guideReadAloud', 'Toque para ouvir a resposta em voz alta.'), 'pill')],
  },

  // ── Communities: finding the emigration group, joining it, talking in it ──────────────────
  {
    name: 'community',
    route: /^\/community\/?$/,
    steps: [step(target(marker('community-country'), 'guideCommunityCountry', 'Escolha o país para onde vai e encontre a sua comunidade.'), 'card')],
  },
  {
    name: 'country_community',
    route: /^\/countries\/[^/]+\/?$/,
    steps: [step(target(marker('country-group-enter'), 'guideCountryGroupEnter', 'Entre no grupo da comunidade deste país.'), 'card')],
  },
  {
    name: 'communities',
    route: /^\/discover-communities\/?$/,
    steps: [step(target(marker('community-join'), 'guideCommunitiesJoin', 'Junte-se a uma comunidade com um toque.'), 'card')],
  },
  {
    name: 'groups',
    route: /^\/my-groups\/?$/,
    steps: [{
      // A member with groups is shown one; a member without is shown where to find them.
      targets: [
        target(`${marker('groups-list')} a`, 'guideGroupsOpen', 'Toque num grupo para falar com a sua comunidade.'),
        target(marker('groups-explore'), 'guideGroupsExplore', 'Encontre a comunidade do seu país e junte-se a ela.'),
      ],
      shape: 'card',
      until: 'tap',
      place: 'below',
    }],
  },
  {
    name: 'group',
    route: /^\/chat-group\/[^/]+\/?$/,
    steps: [
      step(target(marker('group-join'), 'guideGroupJoin', 'Participe neste grupo para falar com a comunidade.'), 'card', { passedWhen: marker('group-member') }),
      step(target(marker('group-new-topic'), 'guideGroupNewTopic', 'Crie um tema para organizar a conversa.'), 'card'),
      step(target(marker('group-topic-name'), 'guideGroupTopicName', 'Dê um nome ao tema e toque em criar.'), 'card', { until: 'group-topic-created' }),
    ],
  },
  {
    name: 'relationships',
    route: /^\/relationships\/?$/,
    steps: [step(target(marker('relationships-discover'), 'guideRelationshipsDiscover', 'Descubra pessoas com o mesmo destino que o seu.'), 'card')],
  },

  // ── Work: jobs and the professional CV ────────────────────────────────────────────────────
  {
    name: 'jobs',
    route: /^\/jobs\/?$/,
    steps: [step(target(marker('jobs-profile'), 'guideJobsProfile', 'Crie o seu perfil Talent para se candidatar a vagas.'), 'card')],
  },
  {
    name: 'talent',
    route: /^\/jobs\/profile\/?$/,
    steps: [
      step(target(marker('talent-create'), 'guideTalentCreate', 'Crie o seu CV profissional em poucos minutos.'), 'card', { passedWhen: marker('talent-sections') }),
      step(target(marker('talent-section-personal'), 'guideTalentFill', 'Preencha cada parte do seu CV. Comece pelos dados pessoais.'), 'card'),
      step(target(marker('talent-section-privacy'), 'guideTalentPrivacy', 'Escolha quem pode ver o seu CV.'), 'card'),
      step(target(marker('talent-discoverable'), 'guideTalentDiscoverable', 'Ligue para que os recrutadores o encontrem.'), 'pill'),
    ],
  },

  // ── Specialists, services and selling ─────────────────────────────────────────────────────
  {
    name: 'specialists',
    route: /^\/specialists\/?$/,
    // Booking a consultation can cost money — Ignorar counts as done.
    dismiss: 'ignore',
    steps: [
      step(target(marker('directory-search'), 'guideSpecialistsSearch', 'Procure um especialista pelo nome, país ou área.'), 'card'),
      step(target(`${marker('specialists-list')} ${marker('specialist-services')}`, 'guideSpecialistsServices', 'Veja os serviços de um especialista e marque uma consulta.'), 'card'),
    ],
  },
  {
    name: 'services',
    route: /^\/services\/?$/,
    // Booking a paid service — Ignorar counts as done so nobody is forced to pay.
    dismiss: 'ignore',
    steps: [
      step(target(marker('directory-search'), 'guideServicesSearch', 'Procure o serviço de que precisa.'), 'card'),
      step(target(marker('service-book'), 'guideServicesBook', 'Toque em Marcar para escolher o dia e a hora.'), 'card'),
    ],
  },
  {
    name: 'market',
    route: /^\/market\/?$/,
    // Selling opens HIMMIH Business — optional commerce, Ignorar counts as done.
    dismiss: 'ignore',
    steps: [
      step(target(`${marker('market-categories')} a`, 'guideMarketCategory', 'Escolha uma categoria para começar a explorar.'), 'card'),
      step(target(marker('market-sell'), 'guideMarketSell', 'Quer vender? Abra a sua loja no HIMMIH Business.'), 'card'),
    ],
  },

  // ── Events ────────────────────────────────────────────────────────────────────────────────
  {
    name: 'events',
    route: /^\/eventos\/?$/,
    steps: [{
      // Leaders, who can create one, are shown how; everyone else is shown an event.
      targets: [
        target(marker('events-create'), 'guideEventsCreate', 'Crie um evento para a sua comunidade.'),
        target(`${marker('events-list')} a`, 'guideEventsOpen', 'Toque num evento para ver os detalhes.'),
      ],
      shape: 'card',
      until: 'tap',
      place: 'below',
    }],
  },
  {
    name: 'event_create',
    route: /^\/eventos\/criar\/?$/,
    steps: [
      step(target(marker('event-create-info'), 'guideEventCreateInfo', 'Comece pelo título e pela categoria.'), 'card'),
      step(target(marker('event-create-location'), 'guideEventCreateLocation', 'Diga onde vai ser.'), 'card'),
      step(target(marker('event-create-date'), 'guideEventCreateDate', 'Escolha o dia e a hora.'), 'card'),
      step(target(marker('event-create-submit'), 'guideEventCreateSubmit', 'Tudo preenchido? Crie o evento.'), 'card', { until: 'event-created', place: 'above' }),
    ],
  },

  // ── Other places ──────────────────────────────────────────────────────────────────────────
  {
    name: 'shorts',
    route: /^\/shorts\/?$/,
    // Only members who can publish see the "+"; for everyone else this chapter never opens.
    steps: [step(target(marker('shorts-create'), 'guideShortsCreate', 'Publique o seu primeiro Short aqui.'), 'pill')],
  },
  {
    name: 'pins',
    route: /^\/pins\/?$/,
    steps: [step(target(`${marker('pins-tools')} button:last-child`, 'guidePinsCreate', 'Deixe um pin no sítio onde está.'), 'card')],
  },
  {
    name: 'turismo',
    route: /^\/turismo\/?$/,
    steps: [step(target(marker('turismo-create'), 'guideTurismoCreate', 'Partilhe a sua experiência de viagem.'), 'pill')],
  },
  {
    name: 'accessibility',
    route: /^\/settings\/?$/,
    // Only for members who need it — Ignorar counts as done for everyone else.
    dismiss: 'ignore',
    steps: [
      step(target(marker('settings-accessibility'), 'guideAccessibilityOpen', 'Vê mal ou cansa a vista? Comece aqui.'), 'card'),
      step(target(marker('a11y-vision-preset'), 'guideAccessibilityVision', 'Ligue o ajuste para a visão: texto maior, mais contraste e menos movimento.'), 'card'),
    ],
  },
];
