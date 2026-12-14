/**
 * Explore shortcuts for the Muse-style Painel de Viagem shell.
 * Every path is an existing App.tsx route — no new pages.
 */

export interface JourneyExploreLink {
  id: string;
  /** i18n key already present in locale dictionaries */
  labelKey: string;
  path: string;
}

export const JOURNEY_EXPLORE_LINKS: readonly JourneyExploreLink[] = [
  { id: 'tourism', labelKey: 'turismo', path: '/turismo' },
  { id: 'housing', labelKey: 'accommodations', path: '/accommodations' },
  { id: 'jobs', labelKey: 'jobs', path: '/jobs' },
  { id: 'experts', labelKey: 'specialists', path: '/specialists' },
  { id: 'services', labelKey: 'services', path: '/services' },
  { id: 'events', labelKey: 'events', path: '/eventos' },
  { id: 'groups', labelKey: 'groups', path: '/my-groups' },
  { id: 'community', labelKey: 'community', path: '/community' },
  { id: 'education', labelKey: 'education', path: '/education' },
  { id: 'shop', labelKey: 'marketCentral', path: '/market' },
  { id: 'reservations', labelKey: 'myReservations', path: '/reservations' },
] as const;

/** Bottom-nav surfaces mapped onto existing journey tabs / chat. */
export type JourneyMuseSurface = 'chat' | 'documents' | 'ideas' | 'goals' | 'library';

/**
 * Every journey tool tab that must stay reachable after the Muse shell.
 * Bottom nav covers documents / planning / relocation; the rest live in Library.
 */
export const JOURNEY_LIBRARY_TOOL_TABS = [
  'relocation',
  'planning',
  'documents',
  'financial',
  'prep',
  'logistics',
  'programs',
  'extra',
] as const;

export function journeyTabForSurface(surface: JourneyMuseSurface): string | null {
  switch (surface) {
    case 'documents':
      return 'documents';
    case 'ideas':
      return 'planning';
    case 'goals':
      return 'relocation';
    case 'library':
      return null;
    case 'chat':
    default:
      return 'overview';
  }
}
