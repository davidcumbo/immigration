import { describe, expect, it } from 'vitest';
import { FLUSH_EVERY_INCRS, parseCounterKey } from './flushCounters';

describe('flushCounters', () => {
  it('parses namespaced counter keys and exposes the soft flush target', () => {
    const id = '00000000-0000-4000-8000-000000000099';
    expect(parseCounterKey(`himmi:v2:counter:post_likes:${id}`)).toEqual({ kind: 'post_likes', id });
    expect(parseCounterKey('junk')).toBeNull();
    expect(FLUSH_EVERY_INCRS).toBe(100);
  });
});
