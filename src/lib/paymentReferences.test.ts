import { describe, expect, it } from 'vitest';
import { formatReferenceAmount, matchesPaymentSearch, normalizeReferenceQuery } from './paymentReferences';

describe('payment references', () => {
  it('reads a reference as people type it from a bank statement', () => {
    expect(normalizeReferenceQuery(' hp-4f9a 20c1 ')).toBe('HP-4F9A20C1');
  });

  it('finds a row by part of its reference, with or without the prefix, in any case', () => {
    expect(matchesPaymentSearch('hp-4f9a', 'HP-4F9A20C1')).toBe(true);
    expect(matchesPaymentSearch('20c1', 'HP-4F9A20C1')).toBe(true);
    expect(matchesPaymentSearch('HK-4F9A', 'HP-4F9A20C1')).toBe(false);
  });

  it('finds a row by a name or an e-mail too, and every row with an empty search', () => {
    expect(matchesPaymentSearch('maria', null, 'Maria Silva', 'm@x.org')).toBe(true);
    expect(matchesPaymentSearch('@x.org', 'HK-00000000', null, 'm@x.org')).toBe(true);
    expect(matchesPaymentSearch('joão', 'HK-00000000', 'Maria Silva', 'm@x.org')).toBe(false);
    expect(matchesPaymentSearch('   ', 'HK-00000000')).toBe(true);
  });

  it('formats an amount in the reader\'s locale, and the code when Intl cannot', () => {
    expect(formatReferenceAmount(75, 'eur', 'pt-PT')).toMatch(/75,00\s€/);
    expect(formatReferenceAmount(5, 'XYZ1', 'en-GB')).toBe('5.00 XYZ1');
  });
});
