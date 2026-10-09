import { OTHER_DESTINATION_KEY, matchDestinationCountry } from './communityGeo';

/** One destination country on "Meus Grupos", with the person's groups there. */
export interface DestinationSection<T> {
  /** The country's ISO code, or OTHER_DESTINATION_KEY for the groups with no single country. */
  key: string;
  /** The country's name ("Portugal"); '' for the other groups — the page names them. */
  label: string;
  /** The country's flag emoji; 🌍 for the other groups. */
  flag: string;
  groups: T[];
}

interface GroupRow {
  id: string;
  name: string;
  /** community_groups.host_country_code — when the row carries it, it decides. */
  host_country_code?: string | null;
}

/**
 * A person's groups by the country they are in — the destination: "Angolanos em Portugal" under
 * Portugal — the same way the Comunidade page organizes every group (the owner, 2026-10-09: "por
 * país (país de destino)"). A group with no single country ("Estudantes Angolanos no Exterior",
 * "Comunidade Global CPLP") goes under the other communities.
 *
 * Pinned groups come first, in the order they were pinned, and so does their country — a pinned
 * group stays at the top of the page. Everything else is alphabetical, the other communities last.
 */
export function sectionsByDestination<T extends GroupRow>(
  groups: readonly T[],
  pinnedIds: readonly string[],
): DestinationSection<T>[] {
  const pinRank = (id: string) => {
    const rank = pinnedIds.indexOf(id);
    return rank === -1 ? Number.POSITIVE_INFINITY : rank;
  };
  const byName = (a: string, b: string) => a.localeCompare(b, 'pt', { sensitivity: 'base' });
  // Two unpinned items compare as ∞ − ∞ = NaN, which is falsy: the next rule decides.
  const byPin = (a: number, b: number) => a - b;

  const sections = new Map<string, DestinationSection<T>>();
  for (const group of groups) {
    const destination = matchDestinationCountry(group.name, group.host_country_code);
    const key = destination?.key ?? OTHER_DESTINATION_KEY;
    let section = sections.get(key);
    if (!section) {
      section = { key, label: destination?.label ?? '', flag: destination?.flag ?? '🌍', groups: [] };
      sections.set(key, section);
    }
    section.groups.push(group);
  }

  const list = [...sections.values()];
  for (const section of list) {
    section.groups.sort((a, b) => byPin(pinRank(a.id), pinRank(b.id)) || byName(a.name, b.name));
  }
  const isOther = (section: DestinationSection<T>) => Number(section.key === OTHER_DESTINATION_KEY);
  return list.sort((a, b) =>
    // Each section's groups are sorted, so its first group holds its best pin.
    byPin(pinRank(a.groups[0].id), pinRank(b.groups[0].id))
    || isOther(a) - isOther(b)
    || byName(a.label, b.label));
}
