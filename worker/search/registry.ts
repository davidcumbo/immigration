/**
 * The searchable-content-type registry (Worker half).
 *
 * The database half is `public.search_project_entity()` — one branch per type, which is
 * what decides how a row becomes a searchable document. THIS half is what the API is
 * allowed to talk about: which type names a client may name, which filters each type
 * supports, and how much each type is worth to a given query intent.
 *
 * The two halves are kept in sync by ONE test (`worker/search/registry.test.ts`) asserting
 * that the type names here are exactly the type names the database projects. Adding a
 * content type is: a branch in the SQL registry, a CREATE TRIGGER, and an entry here.
 * Nothing in the planner, retrieval, hydration, ranking or API layers changes.
 *
 * WHY A SERVER-SIDE REGISTRY AT ALL, rather than passing `type` through to SQL:
 * it is the boundary that makes "the user may never supply a table name, a column name or
 * a SQL fragment" structurally true. A `type` parameter that is not one of these literal
 * strings is rejected at the edge and never reaches Postgres, so the RPC's `p_types
 * text[]` can only ever contain values this file blessed.
 */

export const SEARCH_ENTITY_TYPES = [
  'profile',
  'post',
  'community_group',
  'business',
  'organization',
  'service',
  'job',
  'accommodation',
  'scholarship',
  'event',
  'market_item',
  'short',
  'blog_post',
  'help_request',
  'turismo_journey',
  'country',
] as const;

export type SearchEntityType = (typeof SEARCH_ENTITY_TYPES)[number];

const TYPE_SET: ReadonlySet<string> = new Set(SEARCH_ENTITY_TYPES);

export function isSearchEntityType(value: unknown): value is SearchEntityType {
  return typeof value === 'string' && TYPE_SET.has(value);
}

/**
 * The UI groups results under these headings. Several entity types can share one group
 * (jobs and scholarships are both "opportunities" to a user, but remain distinct records),
 * which is why grouping lives here rather than being implied by the type name.
 */
export type SearchGroup =
  | 'people'
  | 'communities'
  | 'opportunities'
  | 'commerce'
  | 'places'
  | 'events'
  | 'content'
  | 'help';

export interface SearchTypeDefinition {
  readonly type: SearchEntityType;
  readonly group: SearchGroup;
  /**
   * Filters this type can actually honour. A filter is only exposed because the projection
   * carries a real, indexed column for it — never because it sounded plausible.
   */
  readonly filters: readonly ('country' | 'city' | 'category')[];
  /**
   * Baseline weight before intent. Reference rows (countries) sit below real content so a
   * country name never outranks the thing the user was looking for in that country.
   */
  readonly baseWeight: number;
}

export const SEARCH_REGISTRY: Readonly<Record<SearchEntityType, SearchTypeDefinition>> = {
  profile:         { type: 'profile',         group: 'people',        filters: ['country', 'city', 'category'], baseWeight: 0.30 },
  business:        { type: 'business',        group: 'people',        filters: ['city', 'category'],            baseWeight: 0.30 },
  // HIMMIH Business company pages (/organization/:id) — jobs, market, Talent.
  organization:    { type: 'organization',    group: 'commerce',      filters: ['country', 'city', 'category'], baseWeight: 0.28 },
  community_group: { type: 'community_group', group: 'communities',   filters: ['country', 'category'],         baseWeight: 0.20 },
  job:             { type: 'job',             group: 'opportunities', filters: ['country', 'city'],             baseWeight: 0.20 },
  scholarship:     { type: 'scholarship',     group: 'opportunities', filters: ['country', 'category'],         baseWeight: 0.20 },
  service:         { type: 'service',         group: 'commerce',      filters: [],                              baseWeight: 0.15 },
  market_item:     { type: 'market_item',     group: 'commerce',      filters: ['category'],                    baseWeight: 0.15 },
  accommodation:   { type: 'accommodation',   group: 'places',        filters: ['country', 'city', 'category'], baseWeight: 0.20 },
  // Own heading ("Eventos") — must not share "Destino" with country rows.
  event:           { type: 'event',           group: 'events',        filters: ['country', 'city', 'category'], baseWeight: 0.20 },
  post:            { type: 'post',            group: 'content',       filters: [],                              baseWeight: 0.10 },
  short:           { type: 'short',           group: 'content',       filters: ['country', 'category'],         baseWeight: 0.10 },
  blog_post:       { type: 'blog_post',       group: 'content',       filters: ['category'],                    baseWeight: 0.10 },
  turismo_journey: { type: 'turismo_journey', group: 'content',       filters: [],                              baseWeight: 0.10 },
  help_request:    { type: 'help_request',    group: 'help',          filters: ['category'],                    baseWeight: 0.15 },
  // Reference data, not content. Deliberately the lowest weight on the platform: a country
  // row is a navigation shortcut, never the answer to "jobs in Germany".
  country:         { type: 'country',         group: 'places',        filters: [],                              baseWeight: 0.05 },
};

/** Which types can honour a given filter — used to reject a filter the type cannot serve. */
export function typeSupportsFilter(
  type: SearchEntityType,
  filter: 'country' | 'city' | 'category',
): boolean {
  return SEARCH_REGISTRY[type].filters.includes(filter);
}

export function groupOf(type: SearchEntityType): SearchGroup {
  return SEARCH_REGISTRY[type].group;
}
