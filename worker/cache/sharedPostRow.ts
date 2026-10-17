/**
 * What a post row in a shared cache entry may never carry.
 *
 * A moderation decision (the note a moderator sends with it, who decided, when) used to live on
 * the post's own row, and the shared projections — get_cached_feed_page, feed_hydrate_posts,
 * get_cached_profile_view — copied it into entries every member reads. Since
 * 20261015190000_post_moderation_record.sql it lives in post_moderation, readable by the post's
 * author and the admins only, and the projections no longer name it.
 *
 * The Worker does not rely on that: every post row it reads from a cache tier or from one of
 * those functions loses these keys before it is served or stored, whatever SQL is live. So this
 * code ships before the migration (the old SQL emits the keys on every row), a copy cached before
 * it is served and stored again without them, and a projection that ever brings a key back
 * leaks nothing.
 */
const STAFF_ONLY_POST_FIELDS: readonly string[] = ['moderation_note', 'moderated_by', 'moderated_at'];

/**
 * The row without its staff-only keys. The very same row when it carries none, so a caller can
 * tell a cached copy that must be stored again, clean, from one that needs nothing.
 */
export function withoutStaffFields<T extends Record<string, unknown>>(row: T): T {
  if (!STAFF_ONLY_POST_FIELDS.some((field) => field in row)) return row;
  const shared = { ...row };
  for (const field of STAFF_ONLY_POST_FIELDS) delete shared[field];
  return shared;
}

/** `strip` over a list of rows: the very same list when it changed none of them. */
export function stripEach<T>(rows: T[], strip: (row: T) => T): T[] {
  const stripped = rows.map(strip);
  return stripped.every((row, index) => row === rows[index]) ? rows : stripped;
}
