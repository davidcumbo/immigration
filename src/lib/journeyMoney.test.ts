import { describe, expect, it } from 'vitest';
import { formatJourneyMoney, journeyCurrency } from './journeyMoney';

describe('the journey\'s money is read in the plan\'s own currency', () => {
  it('takes the plan\'s ISO code, and USD — what a new plan starts with — when there is none', () => {
    expect(journeyCurrency('EUR')).toBe('EUR');
    expect(journeyCurrency(' eur ')).toBe('EUR');
    expect(journeyCurrency('')).toBe('USD');
    expect(journeyCurrency(null)).toBe('USD');
    expect(journeyCurrency('Euro')).toBe('USD');
  });

  it('writes an amount in that currency, and never fails on one it cannot format', () => {
    expect(formatJourneyMoney(1250.5, 'EUR')).toContain('€');
    expect(formatJourneyMoney(1250.5, 'EUR')).not.toContain('US$');
    expect(formatJourneyMoney(Number.NaN, 'EUR')).toContain('0');
    expect(() => formatJourneyMoney(10, 'ZZZ')).not.toThrow();
  });
});
