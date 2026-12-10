import { describe, expect, it } from 'vitest';
import { sanitizeBlurhashHeader, VARIANT_BUCKETS } from './imageVariants';

describe('imageVariants', () => {
  it('accepts a plausible BlurHash header', () => {
    expect(sanitizeBlurhashHeader('LEHV6nWB2yk8pyo0adR*.7kCMdnj')).toMatch(/^LEHV/);
  });

  it('refuses empty or oversized BlurHash headers', () => {
    expect(sanitizeBlurhashHeader('')).toBeNull();
    expect(sanitizeBlurhashHeader('ab')).toBeNull();
    expect(sanitizeBlurhashHeader('x'.repeat(200))).toBeNull();
  });

  it('covers feed-relevant public buckets', () => {
    expect(VARIANT_BUCKETS.has('avatars')).toBe(true);
    expect(VARIANT_BUCKETS.has('publicity')).toBe(true);
    expect(VARIANT_BUCKETS.has('stories')).toBe(true);
  });
});
