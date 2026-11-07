import type { GuideChapterName, GuideSignal } from './core';
import type { GuideShape } from './shapes';

/**
 * The chapters of the first-visit guide (docs/guia-primeira-vez.md). A chapter opens the first time
 * the member opens its page; it starts the same for everyone (no step is taken as done because the
 * member did it before) and none of its steps can be skipped: the bubble only offers "Mais tarde",
 * which puts the guide away until the page is opened again.
 *
 * A step points at a control marked `data-guide="…"` in the page itself — never at a class name or a
 * text, which change. When a step's control is gone (the member closed the menu, abandoned the story),
 * the chapter goes back to the nearest earlier step whose control is on screen (engine.ts): one rule
 * instead of a special case per screen.
 */

/** One control a step can point at, with what the bubble says next to it. */
export interface GuideTarget {
  selector: string;
  /** The i18n key, and the Portuguese words used if the key is missing. */
  text: string;
  fallback: string;
}

export interface GuideStep {
  /** Tried in order; the first one on screen is pointed at. */
  targets: GuideTarget[];
  shape: GuideShape;
  /** A tap on the target, or a signal the screen sends (core.ts). */
  until: 'tap' | GuideSignal;
  /** Where the bubble goes when there is room; it flips when there is not. */
  place: 'above' | 'below';
  /**
   * A marker that shows the step's outcome is already true HERE, so the action cannot be done at all
   * (a member of this group cannot join it again; a CV that exists cannot be created). Then the step
   * is passed. Never used to skip an action the member could still do: the guide starts the same for
   * everyone (the owner, 2026-11-07).
   */
  passedWhen?: string;
}

export interface GuideChapter {
  name: GuideChapterName;
  /** The page it opens on; null for the platform menu, which opens over any page. */
  route: RegExp | null;
  steps: GuideStep[];
}

const target = (selector: string, text: string, fallback: string): GuideTarget => ({ selector, text, fallback });
const marker = (name: string) => `[data-guide="${name}"]`;

/** A step with one target, done when the member taps it, its bubble below — the common case. */
function step(only: GuideTarget, shape: GuideShape, options: Partial<Pick<GuideStep, 'until' | 'place' | 'passedWhen'>> = {}): GuideStep {
  return { targets: [only], shape, until: options.until ?? 'tap', place: options.place ?? 'below', passedWhen: options.passedWhen };
}

/**
 * In the order they are tried when several may open on the same page (the Painel de Viagem: its
 * documents first, then the interview, then reading an answer aloud).
 */
export const GUIDE_CHAPTERS: readonly GuideChapter[] = [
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
      step(target(marker('feed-panfilo'), 'guideFeedJourneySend', 'Diga para onde quer ir e toque em enviar.'), 'cloud', { until: 'journey-sent' }),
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
    steps: [
      step(target(marker('directory-search'), 'guideSpecialistsSearch', 'Procure um especialista pelo nome, país ou área.'), 'card'),
      step(target(`${marker('specialists-list')} ${marker('specialist-services')}`, 'guideSpecialistsServices', 'Veja os serviços de um especialista e marque uma consulta.'), 'card'),
    ],
  },
  {
    name: 'services',
    route: /^\/services\/?$/,
    steps: [
      step(target(marker('directory-search'), 'guideServicesSearch', 'Procure o serviço de que precisa.'), 'card'),
      step(target(marker('service-book'), 'guideServicesBook', 'Toque em Marcar para escolher o dia e a hora.'), 'card'),
    ],
  },
  {
    name: 'market',
    route: /^\/market\/?$/,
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
    steps: [
      step(target(marker('settings-accessibility'), 'guideAccessibilityOpen', 'Vê mal ou cansa a vista? Comece aqui.'), 'card'),
      step(target(marker('a11y-vision-preset'), 'guideAccessibilityVision', 'Ligue o ajuste para a visão: texto maior, mais contraste e menos movimento.'), 'card'),
    ],
  },
];

/** Panfilo.ai's own steps — the only ones drawn as a cloud — carry its name instead of a step count. */
export function isPanfiloStep(guideStep: GuideStep): boolean {
  return guideStep.shape === 'cloud';
}
