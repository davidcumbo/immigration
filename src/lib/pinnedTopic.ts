/**
 * One topic pinned on a profile. The card is a column the profile read already
 * returns (no second query). Opening it is /chat-group/:groupId?topic=:topicId,
 * which the chat treats as the open conversation.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PinnedTopicCard {
  id: string;
  name: string;
  color: string;
  group_id: string;
  group_name: string;
  expires_at: string;
  /** The group's own chat (Geral). It has no topic row; `id` is the group. */
  general?: boolean;
}

/** A topic id from the address bar. Geral has no row, so it cannot be opened this way. */
export function topicIdFromSearch(value: string | null | undefined): string | null {
  if (!value || !UUID.test(value)) return null;
  return value;
}

/** The public card, or null when it is missing, malformed, or past its expiry. */
export function livePinnedTopic(value: unknown, now = Date.now()): PinnedTopicCard | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== 'string' || !UUID.test(row.id)) return null;
  if (typeof row.group_id !== 'string' || !UUID.test(row.group_id)) return null;
  if (typeof row.name !== 'string' || !row.name.trim()) return null;
  if (typeof row.expires_at === 'string') {
    const expires = Date.parse(row.expires_at);
    if (Number.isFinite(expires) && expires <= now) return null;
  }
  const color = typeof row.color === 'string' && /^#[0-9a-f]{6}$/i.test(row.color) ? row.color : '#000000';
  return {
    id: row.id,
    name: row.name.trim(),
    color,
    group_id: row.group_id,
    group_name: typeof row.group_name === 'string' ? row.group_name : '',
    expires_at: typeof row.expires_at === 'string' ? row.expires_at : '',
    ...(row.general === true ? { general: true as const } : {}),
  };
}
