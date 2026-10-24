/**
 * The profile's Reposts tab holds reposted posts and reposted Shorts together (the owner,
 * 2026-10-24: "repostei um short e não apareceu nos reposts do meu perfil, deve aparecer"): one
 * list, newest repost first.
 */
export type ProfileGridTile<P, S> =
  | { kind: 'post'; id: string; at: string; post: P }
  | { kind: 'short'; id: string; at: string; short: S };

/** Newest first; a tile with no readable date goes last; equal dates keep their order. */
export function newestFirst<T extends { at: string }>(...lists: ReadonlyArray<readonly T[]>): T[] {
  const time = (value: string) => {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? -Infinity : parsed;
  };
  return lists.flat().map((tile, index) => ({ tile, index }))
    .sort((a, b) => time(b.tile.at) - time(a.tile.at) || a.index - b.index)
    .map(({ tile }) => tile);
}
