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
}

export interface GuideChapter {
  name: GuideChapterName;
  /** The page it opens on; null for the platform menu, which opens over any page. */
  route: RegExp | null;
  steps: GuideStep[];
}

const target = (selector: string, text: string, fallback: string): GuideTarget => ({ selector, text, fallback });

/** A step with one target that is done when the member taps it, its bubble below — the common case. */
function step(only: GuideTarget, shape: GuideShape, options: Partial<Pick<GuideStep, 'until' | 'place'>> = {}): GuideStep {
  return { targets: [only], shape, until: options.until ?? 'tap', place: options.place ?? 'below' };
}

export const GUIDE_CHAPTERS: readonly GuideChapter[] = [
  {
    name: 'feed',
    route: /^\/$/,
    steps: [
      step(target('[data-guide="feed-create"]', 'guideFeedPlus', 'Toque em + para criar.'), 'pill'),
      step(target('[data-guide="feed-story"]', 'guideFeedStory', 'Comece pela sua primeira story.'), 'pill'),
      step(target('[data-guide="story-media"]', 'guideFeedStoryMedia', 'Escolha uma foto ou um vídeo, ou escreva um texto.'), 'card', { until: 'story-media' }),
      step(target('[data-guide="story-publish"]', 'guideFeedStoryPublish', 'Tudo pronto? Toque para publicar.'), 'tile', { until: 'story-published', place: 'above' }),
      step(target('[data-guide="feed-create"]', 'guideFeedJourneyPlus', 'Agora, a sua viagem: toque em +.'), 'card'),
      step(target('[data-guide="feed-journey"]', 'guideFeedJourney', 'Toque aqui para falar com o Panfilo.ai.'), 'cloud'),
      step(target('[data-guide="feed-panfilo"]', 'guideFeedJourneySend', 'Diga para onde quer ir e toque em enviar.'), 'cloud', { until: 'journey-sent' }),
    ],
  },
  {
    name: 'journey',
    route: /^\/my-journey\/?$/,
    steps: [step(target('[data-guide="journey-tools"] button', 'guideJourneyTools', 'Cada parte da sua viagem tem uma ferramenta. Comece por aqui.'), 'card')],
  },
  {
    name: 'menu',
    route: null,
    steps: [step(target('[data-guide="menu-create"]', 'guideMenuCreate', 'Também pode criar a partir do menu.'), 'pill')],
  },
  {
    name: 'groups',
    route: /^\/my-groups\/?$/,
    steps: [{
      // A member with groups is shown one; a member without is shown where to find them.
      targets: [
        target('[data-guide="groups-list"] a', 'guideGroupsOpen', 'Toque num grupo para falar com a sua comunidade.'),
        target('[data-guide="groups-explore"]', 'guideGroupsExplore', 'Encontre a comunidade do seu país e junte-se a ela.'),
      ],
      shape: 'card',
      until: 'tap',
      place: 'below',
    }],
  },
  {
    name: 'jobs',
    route: /^\/jobs\/?$/,
    steps: [step(target('[data-guide="jobs-profile"]', 'guideJobsProfile', 'Crie o seu perfil Talent para se candidatar a vagas.'), 'card')],
  },
  {
    name: 'shorts',
    route: /^\/shorts\/?$/,
    // Only members who can publish see the "+"; for everyone else this chapter never opens.
    steps: [step(target('[data-guide="shorts-create"]', 'guideShortsCreate', 'Publique o seu primeiro Short aqui.'), 'pill')],
  },
  {
    name: 'specialists',
    route: /^\/specialists\/?$/,
    steps: [step(target('[data-guide="specialists-list"] [data-guide="specialist-services"]', 'guideSpecialistsServices', 'Veja os serviços de um especialista e marque uma consulta.'), 'card')],
  },
  {
    name: 'pins',
    route: /^\/pins\/?$/,
    steps: [step(target('[data-guide="pins-tools"] button:last-child', 'guidePinsCreate', 'Deixe um pin no sítio onde está.'), 'card')],
  },
  {
    name: 'market',
    route: /^\/market\/?$/,
    steps: [step(target('[data-guide="market-categories"] a', 'guideMarketCategory', 'Escolha uma categoria para começar a explorar.'), 'card')],
  },
  {
    name: 'events',
    route: /^\/eventos\/?$/,
    steps: [step(target('[data-guide="events-list"] a', 'guideEventsOpen', 'Toque num evento para ver os detalhes.'), 'card')],
  },
  {
    name: 'turismo',
    route: /^\/turismo\/?$/,
    steps: [step(target('[data-guide="turismo-create"]', 'guideTurismoCreate', 'Partilhe a sua experiência de viagem.'), 'pill')],
  },
];

/** Panfilo.ai's own steps — the only ones drawn as a cloud — carry its name instead of a step count. */
export function isPanfiloStep(guideStep: GuideStep): boolean {
  return guideStep.shape === 'cloud';
}
