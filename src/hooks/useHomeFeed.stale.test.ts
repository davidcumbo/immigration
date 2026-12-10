import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const SOURCE = readFileSync(new URL('./useHomeFeed.ts', import.meta.url), 'utf8');

describe('useHomeFeed SWR freshness', () => {
  it('revalidates the head every 10s while the Feed tab is visible', () => {
    expect(SOURCE).toContain('const HEAD_CHECK_INTERVAL_MS = 10_000');
    expect(SOURCE).toContain('setInterval(tick, HEAD_CHECK_INTERVAL_MS)');
    expect(SOURCE).toContain("document.visibilityState === 'visible'");
  });

  it('uses 10s staleTime on the feed infinite query (not 60s)', () => {
    expect(SOURCE).toMatch(/staleTime:\s*HEAD_CHECK_INTERVAL_MS/);
    expect(SOURCE).not.toMatch(/staleTime:\s*QUERY_TIMING\.frequentlyChangingStaleTime/);
  });

  it('checks the head on any focus return (not after 10 minutes)', () => {
    expect(SOURCE).toContain('const HEAD_CHECK_AFTER_HIDDEN_MS = 0');
  });
});
