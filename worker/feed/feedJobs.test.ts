import { describe, expect, it } from 'vitest';
import { runFeedRedisJobs } from './feedJobs';

describe('runFeedRedisJobs', () => {
  it('skips while switches are off and reports noop when on', async () => {
    expect(await runFeedRedisJobs({})).toEqual({ fyp: 'skipped', flush: 'skipped', flushEvery: 100 });
    expect(await runFeedRedisJobs({ FEED_FYP_BUILDER: 'on', FEED_COUNTER_FLUSH: 'on' })).toEqual({
      fyp: 'noop', flush: 'noop', flushEvery: 100,
    });
  });
});
