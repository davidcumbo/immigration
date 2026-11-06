import { describe, expect, it } from 'vitest';
import { daysLeft, formatUsd, monthlyCents, savingPercent } from './money';

const PLANS = [
  { code: 'passaport', price_cents: 2900, duration_months: 1 },
  { code: 'trip', price_cents: 14900, duration_months: 6 },
  { code: 'visa', price_cents: 24900, duration_months: 12 },
];

describe('plan prices', () => {
  it('writes dollars the reader’s way, with cents only when there are some', () => {
    expect(formatUsd(2900, 'en')).toBe('$29');
    expect(formatUsd(2483, 'en')).toBe('$24.83');
    expect(formatUsd(24900, 'pt-PT')).toMatch(/^249\s?US\$$/);
    expect(formatUsd(14900, 'fr')).toMatch(/^149\s?\$US$/);
  });

  it('works out the monthly price and the saving against the shortest plan', () => {
    expect(monthlyCents(14900, 6)).toBe(2483);
    expect(monthlyCents(24900, 12)).toBe(2075);
    expect(savingPercent(PLANS[0], PLANS)).toBe(0);
    expect(savingPercent(PLANS[1], PLANS)).toBe(14);
    expect(savingPercent(PLANS[2], PLANS)).toBe(28);
    // A longer plan that costs more per month is not shown as a saving.
    expect(savingPercent({ price_cents: 99900, duration_months: 12 }, PLANS)).toBe(0);
    expect(savingPercent(PLANS[2], [])).toBe(0);
  });

  it('counts the days left, rounding up, and none once passed', () => {
    const now = Date.parse('2026-11-06T10:00:00Z');
    expect(daysLeft('2026-11-07T09:00:00Z', now)).toBe(1);
    expect(daysLeft('2026-12-06T10:00:00Z', now)).toBe(30);
    expect(daysLeft('2026-11-06T09:00:00Z', now)).toBe(0);
    expect(daysLeft(null, now)).toBe(0);
  });
});
