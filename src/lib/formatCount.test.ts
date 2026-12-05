import { describe, expect, it } from 'vitest';
import { formatCount } from './formatCount';

describe('formatCount', () => {
  it('shows small numbers exactly', () => {
    expect(formatCount(0)).toBe('0');
    expect(formatCount(999)).toBe('999');
    expect(formatCount(1.9)).toBe('1');
  });

  it('uses k from one thousand, with a comma in Portuguese', () => {
    expect(formatCount(1000)).toBe('1k');
    expect(formatCount(2000)).toBe('2k');
    expect(formatCount(2500)).toBe('2,5k');
    expect(formatCount(1234)).toBe('1,2k');
    expect(formatCount(15400)).toBe('15,4k');
    expect(formatCount(999_999)).toBe('999,9k');
  });

  it('uses a dot in English', () => {
    expect(formatCount(2500, 'en')).toBe('2.5k');
    expect(formatCount(1234, 'en')).toBe('1.2k');
    expect(formatCount(2_400_000, 'en')).toBe('2.4M');
  });

  it('abbreviates millions and billions', () => {
    expect(formatCount(1_000_000)).toBe('1M');
    expect(formatCount(2_400_000)).toBe('2,4M');
    expect(formatCount(1_500_000_000)).toBe('1,5B');
  });

  it('never renders a negative count', () => {
    expect(formatCount(-10)).toBe('0');
    expect(formatCount(null)).toBe('0');
    expect(formatCount(undefined)).toBe('0');
  });

  it('uses a comma for es, fr and sw', () => {
    expect(formatCount(2500, 'es')).toBe('2,5k');
    expect(formatCount(2500, 'fr')).toBe('2,5k');
    expect(formatCount(2500, 'sw')).toBe('2,5k');
  });
});
