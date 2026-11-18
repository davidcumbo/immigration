import { describe, expect, it } from 'vitest';
import { formatReferenceAmount, matchesPaymentSearch, normalizeReferenceQuery, openStreetMapHref, parseTransferReference } from './paymentReferences';

describe('payment references', () => {
  it('reads a reference as people type it from a bank statement', () => {
    expect(normalizeReferenceQuery(' hp-4f9a 20c1 ')).toBe('HP4F9A20C1');
    expect(normalizeReferenceQuery('HK João-Santos 7f3k2q')).toBe('HKJOAOSANTOS7F3K2Q');
  });

  it('finds a row by part of its reference, with or without the prefix, in any case', () => {
    expect(matchesPaymentSearch('hp-4f9a', 'HP-4F9A20C1')).toBe(true);
    expect(matchesPaymentSearch('20c1', 'HP-4F9A20C1')).toBe(true);
    expect(matchesPaymentSearch('HK-4F9A', 'HP-4F9A20C1')).toBe(false);
  });

  it('finds a named reference however the statement wrote it: without hyphens, in pieces, with the accents', () => {
    expect(matchesPaymentSearch('HK MARIA SANTOS 7F3K2Q', 'HK-MARIA-SANTOS-7F3K2Q')).toBe(true);
    expect(matchesPaymentSearch('hkmariasantos7f3k', 'HK-MARIA-SANTOS-7F3K2Q')).toBe(true);
    expect(matchesPaymentSearch('santos 7f3k', 'HK-MARIA-SANTOS-7F3K2Q')).toBe(true);
    expect(matchesPaymentSearch('José', 'HP-JOSE-LIMA-000001')).toBe(true);
    expect(matchesPaymentSearch('santos 7f3x', 'HK-MARIA-SANTOS-7F3K2Q')).toBe(false);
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

describe('parseTransferReference', () => {
  it('splits a reference: the code right after the prefix, the name, then the moment and the place with no separator', () => {
    expect(parseTransferReference('HK-7F3K2Q-MARIA-SANTOS-20261106153045S088383E0132344')).toEqual({
      prefix: 'HK', name: 'MARIA-SANTOS', at: new Date('2026-11-06T15:30:45Z'), latitude: -8.8383, longitude: 13.2344, code: '7F3K2Q',
    });
    expect(parseTransferReference('HB-ABC123-ANA-20261231235959N387223W0091393')).toMatchObject({ code: 'ABC123', latitude: 38.7223, longitude: -9.1393 });
    expect(parseTransferReference('HS-860374-DAMBO-G-20261118143000S088383E0132344')).toMatchObject({
      prefix: 'HS', code: '860374', name: 'DAMBO-G', latitude: -8.8383, longitude: 13.2344,
    });
  });

  it('reads the moment alone, a reference without a name, and one typed from a statement', () => {
    expect(parseTransferReference('HT-0A1B2C-JOAO-DA-SILVA-20261106080102')).toEqual({
      prefix: 'HT', name: 'JOAO-DA-SILVA', at: new Date('2026-11-06T08:01:02Z'), latitude: null, longitude: null, code: '0A1B2C',
    });
    expect(parseTransferReference('HA-0A1B2C3D-20261106080102')).toMatchObject({ name: null, code: '0A1B2C3D', at: new Date('2026-11-06T08:01:02Z') });
    expect(parseTransferReference(' hp-abcdef-ana-20261106080102n387223e0091393 ')).toMatchObject({ prefix: 'HP', code: 'ABCDEF', latitude: 38.7223, longitude: 9.1393 });
  });

  it('reads a complete name of any length (the owner, 2026-11-06)', () => {
    const ref = 'HP-0A1B2C-MARIA-DA-CONCEICAO-DE-JESUS-DOS-SANTOS-FERREIRA-20261106153045N387223W0091393';
    expect(parseTransferReference(ref)).toMatchObject({ name: 'MARIA-DA-CONCEICAO-DE-JESUS-DOS-SANTOS-FERREIRA', latitude: 38.7223, longitude: -9.1393, code: '0A1B2C' });
  });

  it('still reads the references issued before: PREFIX-NAME-CODE and PREFIX-CODE', () => {
    expect(parseTransferReference('HK-MARIA-SANTOS-7F3K2Q')).toEqual({ prefix: 'HK', name: 'MARIA-SANTOS', at: null, latitude: null, longitude: null, code: '7F3K2Q' });
    expect(parseTransferReference('HP-4F9A20C1')).toEqual({ prefix: 'HP', name: null, at: null, latitude: null, longitude: null, code: '4F9A20C1' });
  });

  it('refuses what is not a reference, and does not invent a moment or a place', () => {
    for (const value of ['', null, undefined, 'HX-ANA-7F3K2Q', 'HK-ANA', 'HK-7F3K2Q-ANA-2026110615304', 'HK ANA 7F3K2Q', 'HK-7F3K2Q-ANA-20261106153045-X']) {
      expect(parseTransferReference(value as string)).toBeNull();
    }
    expect(parseTransferReference('HK-7F3K2Q-ANA-20261306153045')?.at).toBeNull();
    expect(parseTransferReference('HK-7F3K2Q-ANA-20261106153045N950000E0000000')).toMatchObject({ latitude: null, longitude: null });
  });

  it('a search still finds a new reference by its code, by part of the name, and as a statement writes it', () => {
    const ref = 'HK-7F3K2Q-MARIA-SANTOS-20261106153045S088383E0132344';
    expect(matchesPaymentSearch('7f3k2q', ref)).toBe(true);
    expect(matchesPaymentSearch('HK-7F3K2Q', ref)).toBe(true);
    expect(matchesPaymentSearch('santos', ref)).toBe(true);
    expect(matchesPaymentSearch('hk7f3k2qmariasantos20261106', ref)).toBe(true);
    expect(matchesPaymentSearch('HK 7F3K2Q MARIA', ref)).toBe(true);
    expect(matchesPaymentSearch('7f3k2x', ref)).toBe(false);
  });

  it('links a point to OpenStreetMap', () => {
    expect(openStreetMapHref(-8.8383, 13.2344)).toBe('https://www.openstreetmap.org/?mlat=-8.8383&mlon=13.2344#map=17/-8.8383/13.2344');
  });
});
