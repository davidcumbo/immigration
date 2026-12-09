import { MESSAGE_REACTIONS } from './quickReactions';

export type MessageReactionGroup = {
  emoji: string;
  count: number;
  users: string[];
};

/** Collapse raw reaction rows into emoji → { count, users } for the chips. */
export function groupMessageReactions(
  rows: { emoji?: string; user_id?: string }[] | null | undefined,
): MessageReactionGroup[] {
  const grouped = new Map<string, string[]>();
  for (const row of rows ?? []) {
    if (!row?.emoji || !row.user_id) continue;
    const users = grouped.get(row.emoji) ?? [];
    users.push(row.user_id);
    grouped.set(row.emoji, users);
  }
  return [...grouped.entries()].map(([emoji, users]) => ({ emoji, count: users.length, users }));
}

/**
 * Optimistic toggle: same emoji removes; any other emoji replaces the
 * viewer's single reaction (one emoji per person per message).
 */
export function withToggledReaction(
  reactions: MessageReactionGroup[] | undefined,
  emoji: string,
  userId: string,
): MessageReactionGroup[] {
  const mine = (reactions ?? []).filter((reaction) => reaction.users.includes(userId));
  const drop = (list: MessageReactionGroup[], target: string) => list.flatMap((reaction) => {
    if (reaction.emoji !== target) return [reaction];
    const users = reaction.users.filter((id) => id !== userId);
    return users.length ? [{ ...reaction, users, count: users.length }] : [];
  });
  let next = (reactions ?? []).map((reaction) => ({ ...reaction, users: [...reaction.users] }));
  if (mine.some((reaction) => reaction.emoji === emoji)) return drop(next, emoji);
  for (const prior of mine) next = drop(next, prior.emoji);
  const existing = next.find((reaction) => reaction.emoji === emoji);
  if (existing) {
    existing.users.push(userId);
    existing.count = existing.users.length;
    return next;
  }
  return [...next, { emoji, count: 1, users: [userId] }];
}

export function isMessageReactionEmoji(emoji: string): emoji is typeof MESSAGE_REACTIONS[number] {
  return (MESSAGE_REACTIONS as readonly string[]).includes(emoji);
}
