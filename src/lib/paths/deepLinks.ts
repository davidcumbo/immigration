/**
 * Paths — contextual actions into the real HIMMIH modules.
 *
 * This is the "connect knowledge to action" half of the feature (§13). Paths never
 * duplicates a listing: every action here deep-links into the module that already owns
 * that data, carrying the Path's destination as context where the target page can
 * genuinely act on it.
 *
 * HONESTY RULE — a link only carries a filter parameter when the destination page really
 * filters on it. Adding `?country=` to a page that ignores query strings would look like
 * a working filter and silently be decoration. Today that means:
 *
 *   /jobs           -> `?location=` seeds the page's existing locationTerm filter, which
 *                      already matches against job.location and job.country.
 *   /accommodations -> `?q=` seeds the existing search box, whose predicate already
 *                      matches location_city and location_country.
 *   everything else -> plain route. Those pages filter with local state only, and none of
 *                      them reads the URL. Adding params there is V2 work, not a lie here.
 *
 * All parameters are built with URLSearchParams, so a country or city name containing
 * spaces, accents or an ampersand is encoded rather than concatenated into the URL (§14,
 * §20 — never hand-build query strings).
 */

import type { PathSignalType, PathType } from './types';
import { COMMUNITIES_PATH } from '../communityRoutes';

/** The destination context a Path carries into a module. */
export interface PathActionContext {
  country?: string | null;
  city?: string | null;
  industry?: string | null;
}

export type PathActionKey =
  | 'jobs'
  | 'accommodation'
  | 'specialists'
  | 'communities'
  | 'events'
  | 'countries';

export interface PathAction {
  key: PathActionKey;
  /** Route with any supported filter already applied. */
  href: string;
  /** i18n key for the button label. */
  labelKey: string;
  icon: string;
  /** The signal recorded when this action is taken. */
  signalType: PathSignalType;
}

/** Builds a path + query string, omitting empty values entirely. */
function withParams(pathname: string, params: Record<string, string | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (trimmed) search.set(key, trimmed);
  }
  const query = search.toString();
  return query ? `${pathname}?${query}` : pathname;
}

/**
 * The most specific location term available.
 *
 * City beats country: someone on a "Working in Porto" Path wants Porto listings, and the
 * target pages match location as a substring, so the narrower term is strictly better.
 */
function locationTerm(context: PathActionContext): string | null {
  return context.city?.trim() || context.country?.trim() || null;
}

export function jobsLink(context: PathActionContext): string {
  return withParams('/jobs', { location: locationTerm(context) });
}

export function accommodationsLink(context: PathActionContext): string {
  return withParams('/accommodations', { q: locationTerm(context) });
}

/**
 * Which actions make sense for which objective.
 *
 * Contextual by design (§14): a documents Path leads to a specialist, an employment Path
 * leads to jobs, an integration Path leads to communities and events. Every objective
 * still gets at least one route out of pure consumption and into the platform.
 */
const ACTIONS_BY_TYPE: Readonly<Record<PathType, readonly PathActionKey[]>> = Object.freeze({
  move_to_country: ['jobs', 'accommodation', 'specialists', 'communities'],
  work_in_country: ['jobs', 'accommodation', 'specialists', 'communities'],
  study_in_country: ['accommodation', 'communities', 'events', 'specialists'],
  visit_country: ['events', 'communities', 'accommodation', 'countries'],
  find_accommodation: ['accommodation', 'specialists', 'communities'],
  prepare_documents: ['specialists', 'communities', 'countries'],
  understand_visa: ['specialists', 'communities', 'countries'],
  settle_in_country: ['specialists', 'communities', 'events', 'jobs'],
  start_business: ['specialists', 'communities', 'events'],
  integrate_locally: ['communities', 'events', 'specialists'],
});

/**
 * The contextual actions for one Path, in priority order.
 *
 * Reuses the platform's existing routes and their existing filters — Paths deliberately
 * owns no listing of its own.
 */
export function pathActions(type: PathType, context: PathActionContext): PathAction[] {
  const keys = ACTIONS_BY_TYPE[type] ?? ['communities'];
  return keys.map((key) => {
    switch (key) {
      case 'jobs':
        return {
          key,
          href: jobsLink(context),
          labelKey: 'pathsActionJobs',
          icon: '💼',
          signalType: 'job_view' as const,
        };
      case 'accommodation':
        return {
          key,
          href: accommodationsLink(context),
          labelKey: 'pathsActionAccommodation',
          icon: '🏠',
          signalType: 'accommodation_view' as const,
        };
      case 'specialists':
        return {
          key,
          href: '/specialists',
          labelKey: 'pathsActionSpecialists',
          icon: '👨‍💼',
          signalType: 'specialist_view' as const,
        };
      case 'communities':
        return {
          key,
          href: COMMUNITIES_PATH,
          labelKey: 'pathsActionCommunities',
          icon: '👥',
          signalType: 'community_view' as const,
        };
      case 'events':
        return {
          key,
          href: '/eventos',
          labelKey: 'pathsActionEvents',
          icon: '📅',
          signalType: 'event_view' as const,
        };
      case 'countries':
      default:
        return {
          key: 'countries' as const,
          href: '/countries',
          labelKey: 'pathsActionCountries',
          icon: '🌍',
          signalType: 'country_view' as const,
        };
    }
  });
}
