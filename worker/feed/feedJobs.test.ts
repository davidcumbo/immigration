import { describe, expect, it, vi } from 'vitest';
import { runFeedRedisJobs } from './feedJobs';

describe('runFeedRedisJobs', () => {
  it('skips while switches are off', async () => {
    expect(await runFeedRedisJobs({})).toMatchObject({
      fyp: 'skipped',
      flush: 'skipped',
      classify: 'skipped',
      stories: 'ran',
      flushEvery: 100,
    });
  });

  it('runs FYP when enabled; flush/classify stay noop without injected deps', async () => {
    const outcome = await runFeedRedisJobs({
      FEED_FYP_BUILDER: 'on',
      FEED_COUNTER_FLUSH: 'on',
      FEED_CLASSIFY_BATCH: 'on',
    });
    expect(outcome.fyp).toBe('ran');
    expect(outcome.fypViewers).toBe(0);
    expect(outcome.flush).toBe('noop');
    expect(outcome.classify).toBe('noop');
  });

  it('runs flush when applyFlushRows is injected', async () => {
    const applyFlushRows = vi.fn(async () => 0);
    const outcome = await runFeedRedisJobs(
      { FEED_COUNTER_FLUSH: 'on' },
      { applyFlushRows },
    );
    expect(outcome.flush).toBe('ran');
    expect(outcome.flushDirty).toBe(0);
  });
});
