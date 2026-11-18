import { describe, expect, it } from 'vitest';
import { lineItemName, type NameKey } from './names';

// D25: HandyPay screens what its checkout page shows, and five violations in 24 hours suspend the keys,
// so a name is a fixed template. Nothing a person or a staff member typed may reach it.

describe('lineItemName', () => {
  it.each([
    ['ai_credits', { credits: 75 }, 'HIMMIH AI credits - 75'],
    ['ai_credits', { credits: 1 }, 'HIMMIH AI credits - 1'],
    ['ai_credits', { credits: 1_000_000 }, 'HIMMIH AI credits - 1000000'],
    ['ai_plus', { tier: 'plus', interval: 'month', interval_count: 1, included_credits: 0 }, 'HIMMIH AI Plus'],
    ['ai_premium', { tier: 'premium', interval: 'year', interval_count: 1 }, 'HIMMIH AI Premium'],
    ['ads_balance', {}, 'HIMMIH Ads prepaid balance'],
    ['service_booking', { booking_id: '11111111-2222-4333-8444-555555555555' }, 'HIMMIH mentoring session'],
  ] as const)('%s with %j is "%s"', (key, snapshot, expected) => {
    expect(lineItemName(key, snapshot)).toBe(expected);
  });

  it('names a plan from its key even when the snapshot has no tier', () => {
    expect(lineItemName('ai_plus', {})).toBe('HIMMIH AI Plus');
    expect(lineItemName('ai_premium', {})).toBe('HIMMIH AI Premium');
  });

  it.each([
    ['no credits', {}],
    ['zero credits', { credits: 0 }],
    ['negative credits', { credits: -5 }],
    ['fractional credits', { credits: 7.5 }],
    ['more credits than any pack', { credits: 1_000_001 }],
    ['credits as text, which could carry anything', { credits: '75; DROP TABLE' }],
    ['credits as a number-like string', { credits: '75' }],
    ['infinite credits', { credits: Number.POSITIVE_INFINITY }],
    ['NaN credits', { credits: Number.NaN }],
    ['an unsafe integer', { credits: Number.MAX_SAFE_INTEGER + 1 }],
  ])('refuses a credit pack with %s', (_label, snapshot) => {
    expect(lineItemName('ai_credits', snapshot)).toBeNull();
  });

  it('reads credits from the snapshot itself, never through the prototype', () => {
    const inherited = Object.create({ credits: 75 }) as Record<string, unknown>;
    expect(lineItemName('ai_credits', inherited)).toBeNull();
  });

  it('refuses a plan whose snapshot names the other tier: the key and the database disagree', () => {
    expect(lineItemName('ai_plus', { tier: 'premium' })).toBeNull();
    expect(lineItemName('ai_premium', { tier: 'plus' })).toBeNull();
    expect(lineItemName('ai_plus', { tier: 'Plus' })).toBeNull();
    expect(lineItemName('ai_plus', { tier: undefined })).toBeNull();
  });

  it.each([
    ['an unknown key', 'ai_gold'],
    ['a key of a staff-editable name', 'Visa'],
    ['an empty key', ''],
    ['a key with a prototype name', 'constructor'],
  ])('refuses %s', (_label, key) => {
    // @ts-expect-error deliberately outside the NameKey vocabulary: a newer database than this Worker
    expect(lineItemName(key, { credits: 75, tier: 'plus' })).toBeNull();
  });

  it.each([null, undefined, 'credits', 75, ['credits']])('refuses a snapshot that is not an object (%j)', (snapshot) => {
    // @ts-expect-error deliberately not an object
    expect(lineItemName('ai_credits', snapshot)).toBeNull();
  });

  it('never puts anything from the snapshot into a name except the credits number', () => {
    const hostile = { credits: 75, name: '<script>alert(1)</script>', tier: 'plus', label: 'Visa Gold' };
    expect(lineItemName('ai_credits', hostile)).toBe('HIMMIH AI credits - 75');
    expect(lineItemName('ai_plus', hostile)).toBe('HIMMIH AI Plus');
    expect(lineItemName('ads_balance', hostile)).toBe('HIMMIH Ads prepaid balance');
  });

  it('gives a name that the HandyPay client accepts as a line item (printable, short)', () => {
    const keys: NameKey[] = ['ai_credits', 'ai_plus', 'ai_premium', 'ads_balance'];
    for (const key of keys) {
      const name = lineItemName(key, { credits: 1_000_000, tier: key === 'ai_premium' ? 'premium' : 'plus' });
      expect(name).toMatch(/^[\p{L}\p{N} -]{1,120}$/u);
    }
  });
});
