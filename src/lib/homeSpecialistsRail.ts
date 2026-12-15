/**
 * On narrow Home (no right sidebar), fold the specialists list into the centre
 * column once — after the Shorts strip when present, otherwise near the top.
 * Desktop keeps specialists in the sticky rail only.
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
  const insertAt = shortsAt >= 0 ? shortsAt + 1 : Math.min(2, list.length);
  list.splice(insertAt, 0, {
    id: HOME_SPECIALISTS_RAIL_ID,
    type: HOME_SPECIALISTS_RAIL_TYPE,
  } as T);
  return list;
}
