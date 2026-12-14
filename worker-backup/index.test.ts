import { describe, expect, it } from 'vitest';
import { __test } from './index';

describe('backup cronKind', () => {
  it('selects daily at 02:00 UTC', () => {
    const t = Date.UTC(2026, 11, 15, 2, 0, 0);
    expect(__test.cronKind(t)).toBe('daily');
  });

  it('selects weekly from cron expression even outside 03:00 wall clock', () => {
    const t = Date.UTC(2026, 11, 15, 21, 0, 0);
    expect(__test.cronKind(t, '0 3 * * sun')).toBe('weekly');
  });

  it('selects weekly on Sunday 03:00 UTC', () => {
    // 2026-12-13 is Sunday
    const t = Date.UTC(2026, 11, 13, 3, 0, 0);
    expect(__test.cronKind(t)).toBe('weekly');
  });

  it('selects retention at 04:00 UTC', () => {
    const t = Date.UTC(2026, 11, 15, 4, 0, 0);
    expect(__test.cronKind(t)).toBe('retention');
  });

  it('ignores peak Lisbon evening hours without a cron expression', () => {
    const t = Date.UTC(2026, 11, 15, 20, 0, 0);
    expect(__test.cronKind(t)).toBeNull();
  });
});
