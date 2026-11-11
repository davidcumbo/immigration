/**
 * Chooses Algolia (public + configured + under quota) then falls back to Postgres FTS
 * without surfacing an error to the caller.
 */

import {
  requestIsAlgoliaPublicOnly,
  type SearchProvider,
  type ProviderSearchInput,
  type ProviderSearchPage,
  type SearchFallbackReason,
} from './types';

export interface OrchestratorOutcome extends ProviderSearchPage {
  readonly triedAlgolia: boolean;
  readonly postgresRoundTrip: boolean;
}

export async function searchWithFallback(
  input: ProviderSearchInput,
  providers: { algolia: SearchProvider; postgres: SearchProvider },
): Promise<OrchestratorOutcome> {
  const { algolia, postgres } = providers;

  if (algolia.available(input)) {
    const primary = await algolia.search(input);
    const needsFallback = primary.fallbackReason !== null
      || primary.results.length === 0;

    if (!needsFallback) {
      return { ...primary, triedAlgolia: true, postgresRoundTrip: false };
    }

    const secondary = await postgres.search(input);
    const reason: SearchFallbackReason = primary.fallbackReason
      ?? (primary.results.length === 0 ? 'empty_algolia' : 'algolia_error');
    return {
      ...secondary,
      source: secondary.source,
      fallbackReason: reason,
      triedAlgolia: true,
      postgresRoundTrip: true,
      tookMs: primary.tookMs + secondary.tookMs,
    };
  }

  // When types are omitted (search-all), Algolia is skipped by design — not a failure.
  // Public-only types with the flag off / no keys → algolia_disabled (still silent Postgres).
  // Mixed or private types → private_or_non_public_types (never attempted).
  const skipReason: SearchFallbackReason = requestSkippedAlgoliaByDesign(input)
    ? null
    : requestIsAlgoliaPublicOnly(input.params.types)
      ? 'algolia_disabled'
      : 'private_or_non_public_types';
  const page = await postgres.search(input);
  return {
    ...page,
    fallbackReason: skipReason,
    triedAlgolia: false,
    postgresRoundTrip: true,
  };
}

function requestSkippedAlgoliaByDesign(input: ProviderSearchInput): boolean {
  // Broad "all types" search stays on Postgres so Algolia Free quota is not burned on mixed pages.
  return !input.params.types || input.params.types.length === 0;
}
