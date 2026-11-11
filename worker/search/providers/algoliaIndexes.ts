/**
 * Algolia Free public indexes for ImmiTrip / HIMMIH.
 * App (MCP session): 6MTV61XIPZ · region de · plan Free.
 */
import type { SearchEntityType } from '../registry';
import type { AlgoliaPublicType } from './types';

export const ALGOLIA_APP_ID_DEFAULT = '6MTV61XIPZ';

export const ALGOLIA_INDEX = Object.freeze({
  post: 'posts_public',
  profile: 'users_public',
  event: 'events_public',
  country: 'destinations_public',
} as const satisfies Record<AlgoliaPublicType, string>);

export function indexForType(type: SearchEntityType): string | null {
  if (type === 'post' || type === 'profile' || type === 'event' || type === 'country') {
    return ALGOLIA_INDEX[type];
  }
  return null;
}

export const ALGOLIA_RETRIEVE = Object.freeze([
  'objectID', 'type', 'title', 'name', 'username', 'summary', 'bio', 'tags',
  'author_name', 'country', 'language', 'profession', 'location', 'description',
  'thumbnail', 'link',
] as const);

export const ALGOLIA_INDEX_SETTINGS = Object.freeze({
  posts_public: {
    searchableAttributes: ['title', 'summary', 'tags', 'author_name', 'country', 'language'],
    attributesToRetrieve: [...ALGOLIA_RETRIEVE],
    attributesForFaceting: ['filterOnly(country)', 'filterOnly(language)', 'filterOnly(type)'],
    customRanking: ['desc(likes_count)', 'desc(created_at_ts)'],
    hitsPerPage: 10,
    paginationLimitedTo: 100,
  },
  users_public: {
    searchableAttributes: ['name', 'username', 'bio', 'country', 'profession'],
    attributesToRetrieve: [...ALGOLIA_RETRIEVE],
    attributesForFaceting: ['filterOnly(country)', 'filterOnly(type)'],
    customRanking: ['desc(follow_count)', 'desc(created_at_ts)'],
    hitsPerPage: 10,
    paginationLimitedTo: 100,
  },
  events_public: {
    searchableAttributes: ['title', 'description', 'location', 'country', 'tags'],
    attributesToRetrieve: [...ALGOLIA_RETRIEVE],
    attributesForFaceting: ['filterOnly(country)', 'filterOnly(type)'],
    customRanking: ['desc(starts_at_ts)'],
    hitsPerPage: 10,
    paginationLimitedTo: 100,
  },
  destinations_public: {
    searchableAttributes: ['name', 'country', 'description', 'tags'],
    attributesToRetrieve: [...ALGOLIA_RETRIEVE],
    attributesForFaceting: ['filterOnly(country)', 'filterOnly(type)'],
    customRanking: ['asc(name)'],
    hitsPerPage: 10,
    paginationLimitedTo: 100,
  },
} as const);
