import { afterEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';
import {
  PENDING_CHECKOUT_MAX_AGE_MS,
  forgetPendingCheckout,
  readPaymentReturn,
  readPendingCheckout,
  rememberPendingCheckout,
  type PendingCheckout,
} from './paymentReturn';

const ID = '3f2b8c1e-9d4a-4b6e-8f10-2a5c7d9e1b34';
const OTHER = '11111111-2222-4333-8444-555555555555';
const NOW = 1_800_000_000_000;

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}

const stored = (overrides: Partial<PendingCheckout> = {}): PendingCheckout => ({ checkoutId: OTHER, purpose: 'ai_plan', savedAt: NOW - 1000, ...overrides });

afterEach(() => vi.unstubAllGlobals());

describe('readPaymentReturn', () => {
  it('reads our checkout id and the kind from the return link', () => {
    expect(readPaymentReturn(`?payment=return&checkout=${ID}`, null, NOW)).toEqual({ kind: 'return', checkoutId: ID, fromStorage: false });
    expect(readPaymentReturn(`?payment=cancelled&checkout=${ID}`, null, NOW)).toEqual({ kind: 'cancelled', checkoutId: ID, fromStorage: false });
    expect(readPaymentReturn(`payment=return&checkout=${ID}&utm_source=x`, null, NOW)).toEqual({ kind: 'return', checkoutId: ID, fromStorage: false });
  });

  it('accepts only a uuid as the checkout id, whatever else the link says', () => {
    for (const checkout of ['', 'abc', '1', `${ID}x`, ` ${ID}`, `${ID}%0a`, 'cs_test_a1b2c3', "' or 1=1 --", '<script>alert(1)</script>', '../../etc/passwd']) {
      expect(readPaymentReturn(`?payment=return&checkout=${encodeURIComponent(checkout)}`, null, NOW), checkout).toBeNull();
    }
    expect(readPaymentReturn('?payment=return', null, NOW)).toBeNull();
  });

  it('returns the id in lower case, which is how the server writes it', () => {
    expect(readPaymentReturn(`?payment=return&checkout=${ID.toUpperCase()}`, null, NOW)?.checkoutId).toBe(ID);
  });

  it('knows no other kind of return', () => {
    for (const payment of ['success', 'RETURN', 'paid', 'completed', '']) {
      expect(readPaymentReturn(`?payment=${payment}&checkout=${ID}`, null, NOW), payment).toBeNull();
    }
  });

  it('lets the query win, and a broken query never falls back to a stored entry the link did not name', () => {
    expect(readPaymentReturn(`?payment=cancelled&checkout=${ID}`, stored(), NOW)).toEqual({ kind: 'cancelled', checkoutId: ID, fromStorage: false });
    expect(readPaymentReturn('?payment=return&checkout=nope', stored(), NOW)).toBeNull();
    expect(readPaymentReturn('?payment=other', stored(), NOW)).toBeNull();
  });

  it('resumes from a stored entry only while it is younger than thirty minutes', () => {
    expect(PENDING_CHECKOUT_MAX_AGE_MS).toBe(30 * 60 * 1000);
    expect(readPaymentReturn('', stored(), NOW)).toEqual({ kind: 'return', checkoutId: OTHER, fromStorage: true });
    expect(readPaymentReturn('?tab=plans', stored({ savedAt: NOW - PENDING_CHECKOUT_MAX_AGE_MS + 1 }), NOW)).toEqual({ kind: 'return', checkoutId: OTHER, fromStorage: true });
    expect(readPaymentReturn('', stored({ savedAt: NOW - PENDING_CHECKOUT_MAX_AGE_MS }), NOW)).toBeNull();
    expect(readPaymentReturn('', stored({ savedAt: NOW - 2 * PENDING_CHECKOUT_MAX_AGE_MS }), NOW)).toBeNull();
  });

  it('does not trust an entry dated in the future, or one whose id is not a uuid', () => {
    expect(readPaymentReturn('', stored({ savedAt: NOW + 1 }), NOW)).toBeNull();
    expect(readPaymentReturn('', stored({ checkoutId: 'cs_live_1' }), NOW)).toBeNull();
  });

  it('has nothing to settle without a link or an entry', () => {
    expect(readPaymentReturn('', null, NOW)).toBeNull();
    expect(readPaymentReturn('?foo=bar', null, NOW)).toBeNull();
  });

  it('uses the clock when no time is given', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(NOW);
      expect(readPaymentReturn('', stored())).not.toBeNull();
      vi.setSystemTime(NOW + PENDING_CHECKOUT_MAX_AGE_MS);
      expect(readPaymentReturn('', stored())).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the pending checkout in sessionStorage', () => {
  it('is remembered as the id, the purpose and the time, and read back as the same entry', () => {
    const storage = fakeStorage();
    vi.stubGlobal('sessionStorage', storage);
    rememberPendingCheckout({ checkoutId: ID, purpose: 'credit_pack' }, NOW);
    expect([...storage.data.values()].map((raw) => JSON.parse(raw))).toEqual([{ checkout_id: ID, purpose: 'credit_pack', savedAt: NOW }]);
    expect(readPendingCheckout(NOW + 1000)).toEqual({ checkoutId: ID, purpose: 'credit_pack', savedAt: NOW });
  });

  it('is read back for thirty minutes and then forgotten', () => {
    const storage = fakeStorage();
    vi.stubGlobal('sessionStorage', storage);
    rememberPendingCheckout({ checkoutId: ID, purpose: 'ai_plan' }, NOW);
    expect(readPendingCheckout(NOW + PENDING_CHECKOUT_MAX_AGE_MS - 1)).not.toBeNull();
    expect(readPendingCheckout(NOW + PENDING_CHECKOUT_MAX_AGE_MS)).toBeNull();
    expect(storage.data.size).toBe(0);
  });

  it('forgets an entry on request', () => {
    const storage = fakeStorage();
    vi.stubGlobal('sessionStorage', storage);
    rememberPendingCheckout({ checkoutId: ID, purpose: 'ai_plan' }, NOW);
    forgetPendingCheckout();
    expect(readPendingCheckout(NOW)).toBeNull();
    expect(storage.data.size).toBe(0);
  });

  it('is null when nothing was saved', () => {
    vi.stubGlobal('sessionStorage', fakeStorage());
    expect(readPendingCheckout(NOW)).toBeNull();
  });

  it('throws away anything it did not write itself', () => {
    for (const raw of [
      'not json',
      'null',
      '[]',
      '"text"',
      JSON.stringify({ checkout_id: ID, purpose: 'credit_pack' }),
      JSON.stringify({ checkout_id: ID, purpose: 'credit_pack', savedAt: 'now' }),
      JSON.stringify({ checkout_id: ID, purpose: 'credit_pack', savedAt: null }),
      JSON.stringify({ checkout_id: 'cs_test_1', purpose: 'credit_pack', savedAt: NOW }),
      JSON.stringify({ checkout_id: ID, purpose: 'donation', savedAt: NOW }),
      JSON.stringify({ checkoutId: ID, purpose: 'credit_pack', savedAt: NOW }),
    ]) {
      const storage = fakeStorage();
      vi.stubGlobal('sessionStorage', storage);
      rememberPendingCheckout({ checkoutId: ID, purpose: 'credit_pack' }, NOW);
      const [key] = [...storage.data.keys()];
      storage.data.set(key, raw);
      expect(readPendingCheckout(NOW), raw).toBeNull();
      expect(storage.data.size, raw).toBe(0);
    }
  });

  it('works without storage: the accessor throws, and nothing leaks out', () => {
    const blocked = {
      getItem: () => { throw new DOMException('blocked', 'SecurityError'); },
      setItem: () => { throw new DOMException('quota', 'QuotaExceededError'); },
      removeItem: () => { throw new DOMException('blocked', 'SecurityError'); },
    };
    vi.stubGlobal('sessionStorage', blocked);
    expect(() => rememberPendingCheckout({ checkoutId: ID, purpose: 'credit_pack' }, NOW)).not.toThrow();
    expect(readPendingCheckout(NOW)).toBeNull();
    expect(() => forgetPendingCheckout()).not.toThrow();
  });

  it('works when the storage object itself cannot be reached', () => {
    vi.stubGlobal('sessionStorage', undefined);
    expect(() => rememberPendingCheckout({ checkoutId: ID, purpose: 'credit_pack' }, NOW)).not.toThrow();
    expect(readPendingCheckout(NOW)).toBeNull();
    expect(() => forgetPendingCheckout()).not.toThrow();
  });
});

describe('the Ads bundle can take this file', () => {
  it('imports nothing but the wire contract', () => {
    const source = readSource('src/lib/paymentReturn.ts');
    expect([...source.matchAll(/^import\s[^;]*?from\s*['"]([^'"]+)['"]/gm)].map((m) => m[1])).toEqual(['./isUuid', './paymentContract']);
    expect(source).not.toMatch(/localStorage/);
  });
});
