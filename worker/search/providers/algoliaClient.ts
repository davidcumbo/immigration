/**
 * Minimal Algolia Search API client (Worker-safe). No SDK — one fetch, multi-query.
 */
import type { SearchEntityType } from '../registry';
import type { SearchGroup } from '../registry';
import type { RankedResult } from '../ranking';
import { ALGOLIA_RETRIEVE, indexForType } from './algoliaIndexes';
import type { ProviderSearchInput } from './types';

export interface AlgoliaHit {
  objectID?: string;
  type?: string;
  title?: string;
  name?: string;
  username?: string;
  summary?: string;
  bio?: string;
  description?: string;
  thumbnail?: string;
  link?: string;
  country?: string;
  location?: string;
  category?: string;
  author_name?: string;
  _rankingInfo?: { userScore?: number };
}

function groupFor(type: SearchEntityType): SearchGroup {
  if (type === 'profile') return 'people';
  if (type === 'event') return 'events';
  if (type === 'country') return 'places';
  return 'content';
}

export function hitToRanked(hit: AlgoliaHit, fallbackType: SearchEntityType): RankedResult | null {
  const type = (hit.type && ['post', 'profile', 'event', 'country'].includes(hit.type)
    ? hit.type
    : fallbackType) as SearchEntityType;
  const id = typeof hit.objectID === 'string' ? hit.objectID : '';
  if (!id) return null;
  const title = hit.title || hit.name || hit.username || '';
  const link = hit.link
    || (type === 'profile' ? `/profile/${id}` : type === 'post' ? `/post/${id}` : '/');
  return {
    type,
    id,
    title,
    description: hit.summary || hit.bio || hit.description || null,
    thumbnail: hit.thumbnail || null,
    link,
    location: hit.location || hit.country || null,
    category: hit.category || null,
    createdAt: null,
    relevance: 1,
    metrics: null,
    meta: null,
    author: hit.author_name ? { id: '', name: hit.author_name, avatar: null } : null,
    score: typeof hit._rankingInfo?.userScore === 'number' ? hit._rankingInfo.userScore : 1,
    group: groupFor(type),
  };
}

export async function algoliaMultiSearch(
  env: { ALGOLIA_APP_ID?: string; ALGOLIA_SEARCH_KEY?: string; ALGOLIA_ADMIN_KEY?: string },
  input: ProviderSearchInput,
  fetchImpl: typeof fetch = fetch,
): Promise<RankedResult[]> {
  const appId = env.ALGOLIA_APP_ID;
  const key = env.ALGOLIA_SEARCH_KEY || env.ALGOLIA_ADMIN_KEY;
  if (!appId || !key) return [];

  const types = (input.params.types ?? []).filter((t): t is SearchEntityType => Boolean(indexForType(t)));
  if (types.length === 0) return [];

  const requests = types.map((type) => {
    const params = new URLSearchParams({
      query: input.params.q,
      hitsPerPage: String(Math.min(10, input.params.limit)),
      page: String(Math.floor(input.params.offset / Math.max(1, input.params.limit))),
      attributesToRetrieve: ALGOLIA_RETRIEVE.join(','),
      attributesToHighlight: '',
      getRankingInfo: 'true',
      analytics: 'true',
    });
    if (input.params.country) {
      params.set('filters', `country:"${input.params.country.replace(/"/g, '')}"`);
    }
    return { indexName: indexForType(type)!, params: params.toString() };
  });

  const url = `https://${appId}-dsn.algolia.net/1/indexes/*/queries`;
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Algolia-Application-Id': appId,
      'X-Algolia-API-Key': key,
    },
    body: JSON.stringify({ requests }),
  });
  if (!response.ok) throw new Error(`algolia_http_${response.status}`);

  const body = await response.json() as { results?: Array<{ hits?: AlgoliaHit[] }> };
  const ranked: RankedResult[] = [];
  const results = Array.isArray(body.results) ? body.results : [];
  for (let i = 0; i < results.length; i += 1) {
    const type = types[i] ?? 'post';
    for (const hit of results[i]?.hits ?? []) {
      const row = hitToRanked(hit, type);
      if (row) ranked.push(row);
    }
  }
  ranked.sort((a, b) => b.score - a.score);
  return ranked.slice(0, input.params.limit);
}
