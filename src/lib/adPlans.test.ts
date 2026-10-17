import { describe, expect, it } from 'vitest';
import { adPlacementLabel, formatAdPrice, parseAdPriceToCents } from './adPlans';
import { readSource } from '../test/readSource';

/**
 * Prices are money an administrator types and a business page reads before committing to a
 * campaign, so the parse/format pair gets asserted directly. Everything is stored in cents —
 * these two functions are the only places a price crosses between text and integers.
 */

describe('parseAdPriceToCents', () => {
  it('accepts a whole number of euros', () => {
    expect(parseAdPriceToCents('20')).toBe(2000);
  });

  it('accepts both decimal separators, since the platform is Portuguese-first', () => {
    expect(parseAdPriceToCents('20,50')).toBe(2050);
    expect(parseAdPriceToCents('20.50')).toBe(2050);
  });

  it('accepts a single decimal place', () => {
    expect(parseAdPriceToCents('20,5')).toBe(2050);
  });

  it('tolerates surrounding and internal whitespace', () => {
    expect(parseAdPriceToCents('  20,50 ')).toBe(2050);
  });

  it('accepts zero — a free placement is a legitimate plan', () => {
    expect(parseAdPriceToCents('0')).toBe(0);
  });

  it('rejects anything that is not a plain price', () => {
    for (const bad of ['', '   ', 'abc', '20€', '-5', '20,555', '1e3', '20.5.5']) {
      expect(parseAdPriceToCents(bad)).toBeNull();
    }
  });

  it('never produces a float rounding artefact', () => {
    // 0.1 + 0.2 territory: the result must be an exact integer number of cents.
    expect(parseAdPriceToCents('0,07')).toBe(7);
    expect(Number.isInteger(parseAdPriceToCents('19,99'))).toBe(true);
  });
});

describe('formatAdPrice', () => {
  it('renders cents as a currency amount', () => {
    // Asserted on the digits rather than the exact spacing/symbol placement, which varies
    // by ICU version across Node releases.
    expect(formatAdPrice(2000)).toContain('20,00');
    expect(formatAdPrice(2050)).toContain('20,50');
  });

  it('round-trips with the parser', () => {
    for (const input of ['20', '20,50', '0', '19,99']) {
      const cents = parseAdPriceToCents(input) as number;
      expect(formatAdPrice(cents)).toContain((cents / 100).toFixed(2).replace('.', ','));
    }
  });

  it('falls back to a readable string for an unknown currency instead of blanking out', () => {
    const formatted = formatAdPrice(2000, 'NOT_A_CURRENCY');
    expect(formatted).toContain('20.00');
    expect(formatted).toContain('NOT_A_CURRENCY');
  });

  it('renders an em dash rather than NaN for a non-numeric amount', () => {
    expect(formatAdPrice(Number.NaN)).toBe('—');
  });
});

describe('adPlacementLabel', () => {
  const t = (key: string) => `t:${key}`;

  it('names the feed and Shorts placements, each explicitly', () => {
    expect(adPlacementLabel('feed', t)).toBe('t:feedPlacement');
    expect(adPlacementLabel('shorts', t)).toBe('t:shortsPlacement');
  });

  it('a leftover cover row, or anything else, is neutral — never labelled Shorts', () => {
    for (const placement of ['cover', '', null, undefined, 'stories']) {
      expect(adPlacementLabel(placement, t)).toBe('—');
    }
  });

  it('is what the admin lists and the hub\'s ad list draw', () => {
    for (const file of ['src/pages/AdminPage.tsx', 'src/components/hub/AnalyticsSection.tsx']) {
      const source = readSource(file);
      expect(source, file).not.toContain(": t('shortsPlacement')}");
      expect(source, file).toContain('adPlacementLabel(');
    }
  });
});
