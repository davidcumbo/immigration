import { describe, expect, it } from 'vitest';
import { runFeedRedisJobs } from './feedJobs';

describe('runFeedRedisJobs', () => {
  it('skips while switches are off', async () => {
    expect(await runFeedRedisJobs({})).toMatchObject({ fyp: 'skipped', flush: 'skipped', flushEvery: 100 });
  });

  it('runs FYP + flush paths when enabled (empty Redis → ran with zeros)', async () => {
    const outcome = await runFeedRedisJobs({ FEED_FYP_BUILDER: 'on', FEED_COUNTER_FLUSH: 'on' });
    expect(outcome.fyp).toBe('ran');
    expect(outcome.fypViewers).toBe(0);
    expect(outcome.flush).toBe('ran');
    expect(outcome.flushDirty).toBe(0);
  });
});
