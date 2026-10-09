import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { publicContentQueryOptions } from '../lib/queryOptions';
import { OTHER_DESTINATION_KEY } from '../lib/communityGeo';
import { nationalLeadersByDestination, type NationalLeader } from '../lib/nationalLeaders';

const NONE: Readonly<Record<string, NationalLeader>> = Object.freeze({});

/**
 * The HIMMIH national leader of each of these destination countries (ISO key → leader), read the
 * way the Comunidade page reads it. Two small reads — the countries' rows, then their leaders —
 * only for the countries asked, and cached: the same countries in any order are one entry.
 */
export function useNationalLeaders(countryKeys: readonly string[]): Readonly<Record<string, NationalLeader>> {
  const countries = [...new Set(countryKeys)].filter((key) => key !== OTHER_DESTINATION_KEY).sort();
  const { data } = useQuery({
    ...publicContentQueryOptions(),
    queryKey: queryKeys.community.nationalLeaders(countries),
    enabled: countries.length > 0,
    queryFn: () => nationalLeadersByDestination(countries),
  });
  return data ?? NONE;
}
