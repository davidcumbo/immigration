import { describe, expect, it } from 'vitest';
import {
  groupMessageReactions,
  isMessageReactionEmoji,
  withToggledReaction,
} from './messageReactions';

describe('messageReactions', () => {
  it('groups raw rows by emoji', () => {
    expect(groupMessageReactions([
      { emoji: '👍', user_id: 'a' },
      { emoji: '👍', user_id: 'b' },
      { emoji: '❤️', user_id: 'a' },
    ])).toEqual([
      { emoji: '👍', count: 2, users: ['a', 'b'] },
      { emoji: '❤️', count: 1, users: ['a'] },
    ]);
  });

  it('toggles on, replaces the oldest when a third is added, and toggles off', () => {
    let next = withToggledReaction(undefined, '👍', 'u1');
    expect(next).toEqual([{ emoji: '👍', count: 1, users: ['u1'] }]);
    next = withToggledReaction(next, '❤️', 'u1');
    expect(next.map((r) => r.emoji)).toEqual(['👍', '❤️']);
    next = withToggledReaction(next, '😂', 'u1');
    expect(next.map((r) => r.emoji)).toEqual(['❤️', '😂']);
    next = withToggledReaction(next, '😂', 'u1');
    expect(next).toEqual([{ emoji: '❤️', count: 1, users: ['u1'] }]);
  });

  it('accepts only the known palette', () => {
    expect(isMessageReactionEmoji('👍')).toBe(true);
    expect(isMessageReactionEmoji('👏')).toBe(false);
  });
});
