import { describe, expect, it } from 'vitest';
import { followingListEnabled } from './aggregator';
import { rolloutBucket } from '../platform/rollout';

const USER = '00000000-0000-4000-8000-000000000042';

describe('followingListEnabled rollout', () => {
  it('stays off when the master switch is off', () => {
    expect(followingListEnabled({ FEED_FOLLOWING_LIST: 'off', FEED_FOLLOWING_LIST_PERCENT: '100' }, USER)).toBe(false);
  });

  it('respects percent buckets when on', () => {
    const bucket = rolloutBucket('feed-following-list', USER);
    expect(followingListEnabled({ FEED_FOLLOWING_LIST: 'on', FEED_FOLLOWING_LIST_PERCENT: String(bucket) }, USER)).toBe(false);
    expect(followingListEnabled({ FEED_FOLLOWING_LIST: 'on', FEED_FOLLOWING_LIST_PERCENT: String(bucket + 1) }, USER)).toBe(true);
  });

  it('treats a mistyped percent as 0 (safe)', () => {
    expect(followingListEnabled({ FEED_FOLLOWING_LIST: 'on', FEED_FOLLOWING_LIST_PERCENT: 'all' }, USER)).toBe(false);
  });
});
