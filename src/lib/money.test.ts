import { describe, expect, it } from 'vitest';
import { formatMoney } from './money';

// Intl separates the amount from the symbol with a no-break space in some locales.
const plain = (text: string) => text.replace(/\s/g, ' ');

describe('formatMoney', () => {
  it('formats an ISO amount in the locale', () => {
    expect(plain(formatMoney(49.9, 'EUR', 'pt-PT'))).toBe('49,90 €');
    expect(formatMoney(1500, 'USD', 'en-US')).toBe('$1,500.00');
  });

  it('honours the currency minor units when given', () => {
    expect(plain(formatMoney(1500, 'XOF', 'fr-FR', 0))).not.toMatch(/,00/);
    expect(plain(formatMoney(12, 'EUR', 'pt-PT', 2))).toBe('12,00 €');
  });

  it('never throws on a legacy label: the amount and the raw label', () => {
    expect(formatMoney(2000, 'Dólar', 'pt-PT')).toBe('2000.00 Dólar');
    expect(formatMoney(2000, 'Kwanza')).toBe('2000.00 Kwanza');
    expect(formatMoney(7, 'eur', 'pt-PT', 0)).toBe('7 eur');
  });

  it('never throws on a locale Intl rejects', () => {
    expect(formatMoney(5, 'EUR', 'not a locale!')).toBe('5.00 EUR');
  });

  it('renders the amount alone when there is no code', () => {
    expect(formatMoney(5, '')).toBe('5.00');
  });
});
