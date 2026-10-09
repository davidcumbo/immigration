import { supabase } from './supabase';
import { OTHER_DESTINATION_KEY, getDestinationDbName, getDestinationLabel } from './communityGeo';

/**
 * A country's HIMMIH national leader — "Líder Oficial HIMMIH — Portugal": the profile whose
 * platform_role is 'leader' for that country (profiles.leadership_country_id). Shown wherever
 * groups are organized by country (the owner, 2026-10-09: "aparece sempre o líder nacional da
 * HIMMIH"): on the Comunidade page and on "Meus Grupos". Both read it here, so both always show
 * the same person.
 */
export interface NationalLeader {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
}

/** The `countries.name` of a destination key: the list's own name for it, else the country's Portuguese name. */
function countryNameOf(key: string): string | undefined {
  if (key === OTHER_DESTINATION_KEY) return undefined;
  return getDestinationDbName(key) ?? (/^[A-Z]{2}$/.test(key) ? getDestinationLabel(key) : undefined);
}

/**
 * Each destination key's `countries` row id (key → id). Best-effort, as the pages always had it: a
 * key with no row — or a failed read — simply has no leader; the groups still show.
 */
export async function countryIdsByDestination(keys: readonly string[]): Promise<Record<string, string>> {
  const nameByKey = new Map<string, string>();
  for (const key of keys) {
    const name = countryNameOf(key);
    if (name) nameByKey.set(key, name);
  }
  if (nameByKey.size === 0) return {};
  const { data } = await supabase.from('countries').select('id, name').in('name', [...new Set(nameByKey.values())]);
  const idByName = new Map((data ?? []).map((country: { id: string; name: string }) => [country.name, country.id]));
  const ids: Record<string, string> = {};
  for (const [key, name] of nameByKey) {
    const id = idByName.get(name);
    if (id) ids[key] = id;
  }
  return ids;
}

/** The national leader of each of these countries, by countries.id. Best-effort, like the ids. */
export async function nationalLeadersByCountryId(countryIds: readonly string[]): Promise<Record<string, NationalLeader>> {
  if (countryIds.length === 0) return {};
  const { data } = await supabase
    .from('profiles')
    .select('id, full_name, avatar_url, leadership_country_id')
    .in('leadership_country_id', [...countryIds])
    .eq('platform_role', 'leader');
  const leaders: Record<string, NationalLeader> = {};
  for (const row of (data ?? []) as Array<NationalLeader & { leadership_country_id: string }>) {
    leaders[row.leadership_country_id] = { id: row.id, full_name: row.full_name, avatar_url: row.avatar_url };
  }
  return leaders;
}

/** The national leader of each destination key that has one (key → leader). */
export async function nationalLeadersByDestination(keys: readonly string[]): Promise<Record<string, NationalLeader>> {
  const countryIdByKey = await countryIdsByDestination(keys);
  const leaders = await nationalLeadersByCountryId(Object.values(countryIdByKey));
  const byKey: Record<string, NationalLeader> = {};
  for (const [key, countryId] of Object.entries(countryIdByKey)) {
    if (leaders[countryId]) byKey[key] = leaders[countryId];
  }
  return byKey;
}
