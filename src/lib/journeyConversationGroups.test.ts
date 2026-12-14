import { describe, expect, it } from 'vitest';
import {
  conversationDisplayTitle,
  conversationTimeBucket,
  groupConversationsByTime,
} from './journeyConversationGroups';

describe('journeyConversationGroups', () => {
  const noon = new Date(2026, 11, 14, 12, 0, 0).getTime(); // 14 Dec 2026 local

  it('buckets by local calendar day', () => {
    expect(conversationTimeBucket(noon, noon)).toBe('today');
    expect(conversationTimeBucket(noon - 86_400_000, noon)).toBe('yesterday');
    expect(conversationTimeBucket(noon - 3 * 86_400_000, noon)).toBe('last7Days');
    expect(conversationTimeBucket(noon - 10 * 86_400_000, noon)).toBe('older');
  });

  it('groups newest first and drops empty buckets', () => {
    const groups = groupConversationsByTime(
      [
        { id: 'a', title: 'Old', updatedAt: noon - 10 * 86_400_000 },
        { id: 'b', title: 'Today late', updatedAt: noon + 3_600_000 },
        { id: 'c', title: 'Today early', updatedAt: noon - 3_600_000 },
      ],
      noon,
    );
    expect(groups.map((g) => g.bucket)).toEqual(['today', 'older']);
    expect(groups[0].items.map((i) => i.id)).toEqual(['b', 'c']);
  });

  it('falls back when the stored title is blank', () => {
    expect(conversationDisplayTitle('  Casa em Toronto  ', '—')).toBe('Casa em Toronto');
    expect(conversationDisplayTitle('   ', 'Conversa')).toBe('Conversa');
  });
});
