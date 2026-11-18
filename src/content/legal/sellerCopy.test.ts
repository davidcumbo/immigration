import { describe, expect, it } from 'vitest';
import { sellerLawLine, sellerOperatorLine, type PublicSeller } from './sellerCopy';

const empty: PublicSeller = { companyName: '', registeredOffice: '', registrationNumber: '', governingLaw: '' };

describe('seller lines', () => {
  it('names nobody until the company and the law are filled', () => {
    expect(sellerOperatorLine('pt', empty)).toBeNull();
    expect(sellerLawLine('en', empty)).toBeNull();
  });

  it('builds the operator sentence from the filled fields only', () => {
    const line = sellerOperatorLine('pt', { ...empty, companyName: 'Empresa Por Preencher', registrationNumber: '123' });
    expect(line).toBe('O serviço é operado por Empresa Por Preencher (registo n.º 123).');
    expect(line).not.toContain('**');
  });

  it('names the law only in the governing-law sentence', () => {
    expect(sellerLawLine('pt', { ...empty, governingLaw: 'Por Preencher' })).toContain('lei de Por Preencher');
  });
});
