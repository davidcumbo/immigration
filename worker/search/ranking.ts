/**
 * Final ranking — applied AFTER retrieval and AFTER authorization.
 *
 * THE RULE THIS FILE EXISTS TO ENFORCE
 * ------------------------------------
 * Relevance is dominant. Engagement, freshness and personalization are TIE-BREAKERS, and
 * they are bounded multipliers, never additive scores that can accumulate past relevance.
 *
 * Concretely: a post with 10,000 likes that is a poor match must not outrank a job listing
 * that is an excellent match. The multiplier ceiling below (1.35x total) is what makes
 * that structurally true rather than a hope — a result needs to be within ~26% of another
 * result's relevance before any amount of popularity can reorder them.
 *
 * Engagement is read from aggregate columns the source rows already carry (likes_count,
 * members_count, views_count…). No counter is computed for a search request; there is no
 * COUNT(*) anywhere in this feature.
 */

import { groupOf, SEARCH_REGISTRY, type SearchEntityType, type SearchGroup } from './registry';
import type { QueryPlan } from './planner';

/** One authorized, hydrated record as returned by search_hydrate_v1. */
export interface HydratedResult {
  type: SearchEntityType;
  id: string;
  title: string | null;
  description: string | null;
  thumbnail: string | null;
  link: string;
  location: string | null;
  category: string | null;
  createdAt: string | null;
  relevance: number;
  metrics: Record<string, number | null> | null;
  meta: Record<string, unknown> | null;
  author: { id: string; name: string | null; avatar: string | null } | null;
}

export interface RankedResult extends HydratedResult {
  /** Post-ranking score. Exposed so ordering is explainable and testable. */
  score: number;
  group: SearchGroup;
}

/** Total popularity+freshness headroom. Relevance stays dominant because this is small. */
const MAX_TOTAL_BOOST = 1.35;
const MAX_ENGAGEMENT_BOOST = 1.18;
const MAX_FRESHNESS_BOOST = 1.10;
const MAX_PERSONALIZATION_BOOST = 1.06;

/**
 * Engagement, log-compressed and capped.
 *
 * Logarithmic because the difference between 0 and 100 interactions is meaningful and the
 * difference between 10,000 and 100,000 is not — and because a linear term would let one
 * viral item dominate every query it is remotely related to.
 */
function engagementBoost(result: HydratedResult): number {
  const metrics = result.metrics;
  if (!metrics) return 1;
  let signal = 0;
  for (const key of ['likes', 'comments', 'reposts', 'members', 'followers', 'participants', 'views', 'sales', 'companions']) {
    const value = metrics[key];
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      // Views are far cheaper to accumulate than a like or a join, so they count for less.
      signal += key === 'views' ? value * 0.05 : value;
    }
  }
  if (signal <= 0) return 1;
  const boost = 1 + Math.log10(1 + signal) / 22;
  return Math.min(MAX_ENGAGEMENT_BOOST, boost);
}

/** Recency, on a ~180-day half-life. Undated rows (countries) are simply neutral. */
function freshnessBoost(result: HydratedResult): number {
  if (!result.createdAt) return 1;
  const created = Date.parse(result.createdAt);
  if (!Number.isFinite(created)) return 1;
  const ageDays = Math.max(0, (Date.now() - created) / 86_400_000);
  const boost = 1 + (MAX_FRESHNESS_BOOST - 1) * Math.exp(-ageDays / 180);
  return Math.min(MAX_FRESHNESS_BOOST, boost);
}

export interface PersonalizationContext {
  /** Viewer's country/city, used only as a light location affinity tie-breaker. */
  readonly country?: string | null;
  readonly city?: string | null;
}

/**
 * Personalization + query proximity, deliberately tiny and deliberately last.
 *
 * Search answers the user's question; it is not a recommendation feed. Signals applied:
 *   - viewer edge country/city (Cloudflare `request.cf`, zero DB cost)
 *   - place named in the query itself ("em Lisboa", "in Porto") via plan.locationHint
 * Both are capped so relevance stays dominant. The platform recommendation engine is not
 * consulted here — that would add a per-search round trip to re-rank an explicit ask.
 */
function personalizationBoost(
  result: HydratedResult,
  context: PersonalizationContext | null,
  locationHint: string | null = null,
): number {
  const haystack = [
    result.location,
    result.title,
    result.description,
    result.category,
  ].filter(Boolean).join(' ').toLowerCase();
  if (!haystack) return 1;

  let boost = 1;
  if (context?.city && haystack.includes(context.city.toLowerCase())) boost += 0.04;
  if (context?.country && haystack.includes(context.country.toLowerCase())) boost += 0.02;
  if (locationHint) {
    const hint = locationHint.toLowerCase();
    if (haystack.includes(hint)) {
      // Query-named place is a stronger proximity signal than ambient edge location.
      boost += result.type === 'country' || result.type === 'accommodation' || result.type === 'event'
        ? 0.05
        : 0.03;
    }
  }
  return Math.min(MAX_PERSONALIZATION_BOOST, boost);
}

/**
 * One person, one result. A specialist is projected twice — as the `profile` and as the
 * `business` page, whose author is the page's owner — and until the page projection is
 * retired both can answer the same query. The page result stays: it carries the professional
 * fields (categories, location) the profile row does not, and it opens the same person
 * (/specialists/<page> redirects to /profile/<owner>). Order is preserved; nothing else moves.
 */
export function withoutSpecialistDuplicates(results: readonly HydratedResult[]): HydratedResult[] {
  const pageOwners = new Set<string>();
  for (const result of results) {
    if (result.type === 'business' && result.author) pageOwners.add(result.author.id);
  }
  return results.filter((result) => !(result.type === 'profile' && pageOwners.has(result.id)));
}

export function rankResults(
  results: readonly HydratedResult[],
  plan: QueryPlan,
  context: PersonalizationContext | null = null,
): RankedResult[] {
  const ranked = results.map((result) => {
    const relevance = Number.isFinite(result.relevance) ? Math.max(0, result.relevance) : 0;
    const boost = Math.min(
      MAX_TOTAL_BOOST,
      engagementBoost(result)
        * freshnessBoost(result)
        * personalizationBoost(result, context, plan.locationHint),
    );
    return {
      ...result,
      group: groupOf(result.type),
      score: Math.round(relevance * boost * 1e5) / 1e5,
    };
  });

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    // Deterministic tie-break, so page 2 cannot repeat or skip a row that tied on page 1.
    const weightDelta = SEARCH_REGISTRY[b.type].baseWeight - SEARCH_REGISTRY[a.type].baseWeight;
    if (weightDelta !== 0) return weightDelta;
    if (a.type !== b.type) return a.type < b.type ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return ranked;
}

/**
 * Groups for the UI. Only groups that actually have results appear — an empty "Jobs"
 * heading on a query about housing is noise, not structure.
 *
 * Group ORDER follows the plan: the intent's primary types float their groups to the top,
 * everything else keeps its natural order. This is the one place the query planner's
 * decision is visible to the user.
 */
export function groupResults(
  ranked: readonly RankedResult[],
  plan: QueryPlan,
): Array<{ group: SearchGroup; results: RankedResult[] }> {
  const buckets = new Map<SearchGroup, RankedResult[]>();
  for (const result of ranked) {
    const existing = buckets.get(result.group);
    if (existing) existing.push(result);
    else buckets.set(result.group, [result]);
  }

  const primaryGroups = new Set(plan.primaryTypes.map((type) => groupOf(type)));
  return Array.from(buckets.entries())
    .map(([group, results]) => ({ group, results }))
    .sort((a, b) => {
      const aPrimary = primaryGroups.has(a.group) ? 0 : 1;
      const bPrimary = primaryGroups.has(b.group) ? 0 : 1;
      if (aPrimary !== bPrimary) return aPrimary - bPrimary;
      // Then by the best result each group actually contains, so a group leads because it
      // has a strong answer rather than because it has many weak ones.
      return (b.results[0]?.score ?? 0) - (a.results[0]?.score ?? 0);
    });
}
