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
 * the chapter goes back to the nearest earlier step whose control is on screen: one rule instead of a
 * special case per screen.
 */

export interface GuideStep {
  /** Selectors tried in order; the first one on screen is the target. */
  target: string[];
  /** The i18n key per target (same order as `target`), and the Portuguese fallback. */
  text: string[];
  fallback: string[];
  shape: GuideShape;
  /** A tap on the target, or a signal the screen sends. */
  until: 'tap' | GuideSignal;
  place: 'above' | 'below';
}

export interface GuideChapter {
  name: GuideChapterName;
  /** The page it opens on; null for the platform menu, which opens over any page. */
  route: RegExp | null;
  /** What the small label in the bubble says: the step count, or Panfilo.ai on its steps. */
  steps: GuideStep[];
}

const one = (selector: string, key: string, fallback: string, shape: GuideShape, until: GuideStep['until'] = 'tap', place: GuideStep['place'] = 'below'): GuideStep => ({
  target: [selector], text: [key], fallback: [fallback], shape, until, place,
});

export const GUIDE_CHAPTERS: GuideChapter[] = [
  {
    name: 'feed',
    route: /^\/$/,
    steps: [
      one('[data-guide="feed-create"]', 'guideFeedPlus', 'Toque em + para criar.', 'pill'),
      one('[data-guide="feed-story"]', 'guideFeedStory', 'Comece pela sua primeira story.', 'pill'),
      one('[data-guide="story-media"]', 'guideFeedStoryMedia', 'Escolha uma foto ou um vídeo, ou escreva um texto.', 'card', 'story-media'),
      one('[data-guide="story-publish"]', 'guideFeedStoryPublish', 'Tudo pronto? Toque para publicar.', 'tile', 'story-published', 'above'),
      one('[data-guide="feed-create"]', 'guideFeedJourneyPlus', 'Agora, a sua viagem: toque em +.', 'card'),
      one('[data-guide="feed-journey"]', 'guideFeedJourney', 'Toque aqui para falar com o Panfilo.ai.', 'cloud'),
      one('[data-guide="feed-panfilo"]', 'guideFeedJourneySend', 'Diga para onde quer ir e toque em enviar.', 'cloud', 'journey-sent'),
    ],
  },
  {
    name: 'journey',
    route: /^\/my-journey\/?$/,
    steps: [one('[data-guide="journey-tools"] button', 'guideJourneyTools', 'Cada parte da sua viagem tem uma ferramenta. Comece por aqui.', 'card')],
  },
  {
    name: 'menu',
    route: null,
    steps: [one('[data-guide="menu-create"]', 'guideMenuCreate', 'Também pode criar a partir do menu.', 'pill')],
  },
  {
    name: 'groups',
    route: /^\/my-groups\/?$/,
    steps: [{
      target: ['[data-guide="groups-list"] a', '[data-guide="groups-explore"]'],
      text: ['guideGroupsOpen', 'guideGroupsExplore'],
      fallback: ['Toque num grupo para falar com a sua comunidade.', 'Encontre a comunidade do seu país e junte-se a ela.'],
      shape: 'card', until: 'tap', place: 'below',
    }],
  },
  {
    name: 'jobs',
    route: /^\/jobs\/?$/,
    steps: [one('[data-guide="jobs-profile"]', 'guideJobsProfile', 'Crie o seu perfil Talent para se candidatar a vagas.', 'card')],
  },
  {
    name: 'shorts',
    route: /^\/shorts\/?$/,
    steps: [one('[data-guide="shorts-create"]', 'guideShortsCreate', 'Publique o seu primeiro Short aqui.', 'pill')],
  },
  {
    name: 'specialists',
    route: /^\/specialists\/?$/,
    steps: [one('[data-guide="specialists-list"] [data-guide="specialist-services"]', 'guideSpecialistsServices', 'Veja os serviços de um especialista e marque uma consulta.', 'card')],
  },
  {
    name: 'pins',
    route: /^\/pins\/?$/,
    steps: [one('[data-guide="pins-tools"] button:last-child', 'guidePinsCreate', 'Deixe um pin no sítio onde está.', 'card')],
  },
  {
    name: 'market',
    route: /^\/market\/?$/,
    steps: [one('[data-guide="market-categories"] a', 'guideMarketCategory', 'Escolha uma categoria para começar a explorar.', 'card')],
  },
  {
    name: 'events',
    route: /^\/eventos\/?$/,
    steps: [one('[data-guide="events-list"] a', 'guideEventsOpen', 'Toque num evento para ver os detalhes.', 'card')],
  },
  {
    name: 'turismo',
    route: /^\/turismo\/?$/,
    steps: [one('[data-guide="turismo-create"]', 'guideTurismoCreate', 'Partilhe a sua experiência de viagem.', 'pill')],
  },
];

/** Panfilo.ai's own steps carry its name in the bubble instead of a step count. */
export function isPanfiloStep(step: GuideStep): boolean {
  return step.shape === 'cloud';
}
