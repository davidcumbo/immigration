/**
 * The moderation note on a post — the message a moderator sends with an approval or a
 * rejection — and who may see it.
 *
 * The note lives in `post_moderation` (20261015190000_post_moderation_record.sql), not on the
 * post: RLS returns a post's record only to its author and to the admins, and only the `note`
 * column is readable at all. A screen reads it by embedding the record in a read it already
 * makes; for anyone else the embed comes back empty. The shared, cached projections
 * (feed page, Home cards, profile view) never carry it.
 */

/** The embed to add to a posts select. */
export const POST_MODERATION_SELECT = 'moderation:post_moderation!post_moderation_post_id_fkey(note)';

interface ModerationRecord {
  note: string | null;
}

/** A post row as a select with POST_MODERATION_SELECT returns it. */
export interface ModeratedPostRow {
  status?: string | null;
  moderation?: ModerationRecord | ModerationRecord[] | null;
}

/**
 * The note on a post row, or null. PostgREST returns a to-one embed as an object or as a
 * one-element array depending on the query shape (the same normalization as
 * mapReferencedArticle in postReference.ts).
 */
export function moderationNoteOf(row: ModeratedPostRow): string | null {
  const record = Array.isArray(row.moderation) ? row.moderation[0] : row.moderation;
  return typeof record?.note === 'string' ? record.note : null;
}

/**
 * The note a post card shows: only while the post awaits approval or was rejected — the banner
 * that tells its author where it stands. An approved post, or one with no status, shows none.
 */
export function pendingModerationNote(row: ModeratedPostRow): string | null {
  return row.status === 'pending' || row.status === 'rejected' ? moderationNoteOf(row) : null;
}
