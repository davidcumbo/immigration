import { describe, expect, it } from 'vitest';
import { DUPLICATE_SUPPRESSION_MS, isDuplicateToast, pruneStaleToastKeys, toastDedupeKey } from './toastDedupe';

describe('toastDedupeKey', () => {
  it('distinguishes by type as well as message', () => {
    expect(toastDedupeKey('error', 'x')).not.toBe(toastDedupeKey('success', 'x'));
  });

  it('is stable for the same inputs', () => {
    expect(toastDedupeKey('error', 'boom')).toBe(toastDedupeKey('error', 'boom'));
  });
});

describe('isDuplicateToast', () => {
  it('is false for a key never seen before', () => {
    expect(isDuplicateToast(new Map(), 'error:boom', 1000)).toBe(false);
  });

  it('is true for the same key shown moments ago', () => {
    const recent = new Map([['error:boom', 1000]]);
    expect(isDuplicateToast(recent, 'error:boom', 1000 + DUPLICATE_SUPPRESSION_MS - 1)).toBe(true);
  });

  it('is false once the suppression window has fully elapsed', () => {
    const recent = new Map([['error:boom', 1000]]);
    expect(isDuplicateToast(recent, 'error:boom', 1000 + DUPLICATE_SUPPRESSION_MS)).toBe(false);
  });

  it('does not suppress a different message under the same type', () => {
    const recent = new Map([['error:boom', 1000]]);
    expect(isDuplicateToast(recent, 'error:different message', 1000)).toBe(false);
  });

  it('does not mutate the map it was given', () => {
    const recent = new Map([['error:boom', 1000]]);
    isDuplicateToast(recent, 'error:boom', 1000);
    expect(recent.size).toBe(1);
    expect(recent.get('error:boom')).toBe(1000);
  });
});

describe('pruneStaleToastKeys', () => {
  it('removes entries at or past the window', () => {
    const recent = new Map([
      ['stale', 0],
      ['fresh', 900],
    ]);
    pruneStaleToastKeys(recent, DUPLICATE_SUPPRESSION_MS, DUPLICATE_SUPPRESSION_MS);
    expect(recent.has('stale')).toBe(false);
  });

  it('keeps entries still within the window', () => {
    const recent = new Map([['fresh', 900]]);
    pruneStaleToastKeys(recent, 1000, DUPLICATE_SUPPRESSION_MS);
    expect(recent.has('fresh')).toBe(true);
  });
});
