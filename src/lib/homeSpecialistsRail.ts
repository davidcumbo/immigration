/**
 * On narrow Home (no right sidebar), fold the specialists list into the centre
 * column once. Never immediately under Shorts — leave at least one feed block
 * between them. Desktop keeps specialists in the sticky rail only.
 */

export const HOME_SPECIALISTS_RAIL_ID = 'specialists-home';
export const HOME_SPECIALISTS_RAIL_TYPE = 'specialists_suggestions';

export function withHomeSpecialistsRail<T extends { id?: string; type?: string }>(
  items: readonly T[],
  options: { narrow: boolean; hasSpecialists: boolean },
): T[] {
  const list = Array.isArray(items) ? items.slice() : [];
  if (!options.narrow || !options.hasSpecialists) return list;
  if (list.some((item) => item.type === HOME_SPECIALISTS_RAIL_TYPE)) return list;
  const shortsAt = list.findIndex((item) => item.type === 'viral_shorts');
  // Shorts + specialists back-to-back reads as one product; skip the next slot.
  const insertAt = shortsAt >= 0
    ? Math.min(shortsAt + 2, list.length)
    : Math.min(3, list.length);
  list.splice(insertAt, 0, {
    id: HOME_SPECIALISTS_RAIL_ID,
    type: HOME_SPECIALISTS_RAIL_TYPE,
  } as T);
  return list;
}
