/**
 * Where the community groups live. Groups are always shown inside their community — Portugal,
 * Alemanha, Outras Comunidades… — on the Comunidade page (the owner, 2026-10-09: "devem estar
 * organizados sempre em comunidades"), never as a loose list of their own.
 */
export const COMMUNITIES_PATH = '/community';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One group's own page. */
export function communityGroupPath(groupId: string): string {
  return `/chat-group/${encodeURIComponent(groupId)}`;
}

/**
 * Where an old address of the loose list (/community-groups, /groups — in links already
 * published, articles included) leads now: the communities, or with `?id=<group>` that group.
 * The id comes from a URL, so anything but a group id is ignored.
 */
export function communityGroupsTarget(search: string): string {
  const id = new URLSearchParams(search).get('id');
  return id && UUID_RE.test(id) ? communityGroupPath(id) : COMMUNITIES_PATH;
}
