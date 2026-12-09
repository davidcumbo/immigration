import { describe, expect, it } from 'vitest';
import { relevanceScore } from './fypCron';

const post = (topics: string[], engagementRate: number, recency: number) => ({
  postId: '00000000-0000-4000-8000-000000000001',
  topics,
  engagementRate,
  recency,
});

describe('relevanceScore', () => {
  it('weights topic overlap highest', () => {
    const withTopic = relevanceScore(post(['visto'], 0, 0), ['visto']);
    const without = relevanceScore(post(['humor'], 1, 1), ['visto']);
    expect(withTopic).toBeGreaterThan(without);
    expect(relevanceScore(post(['visto'], 1, 1), ['visto'])).toBeCloseTo(1);
  });
});
