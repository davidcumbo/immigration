import { describe, expect, it, vi } from 'vitest';
import { cleanSellerField, handleLegalSeller, sellerFromRpc, type LegalSellerDeps } from './legalSeller';

const env = { SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon' };

function deps(over: Partial<LegalSellerDeps> = {}): LegalSellerDeps {
  return {
    getBearerToken: () => 'token',
    getUserId: async () => 'user-1',
    readBoundedJson: async () => ({}),
    allowRateLimit: async () => true,
    json: (data, status = 200, extra = {}) => new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json', ...extra },
    }),
    ...over,
  };
}

function putRequest(): Request {
  return new Request('https://immitrip.com/api/legal-seller', { method: 'PUT', body: '{}' });
}

describe('cleanSellerField', () => {
  it('turns a blank into nothing and strips markup', () => {
    expect(cleanSellerField('   ')).toBeNull();
    expect(cleanSellerField('  <Acme>  ')).toBe('Acme');
    expect(cleanSellerField(12)).toBeNull();
  });

  it('refuses a field longer than 200 characters', () => {
    expect(() => cleanSellerField('a'.repeat(201))).toThrow(/too_long/);
  });
});

describe('sellerFromRpc', () => {
  it('reads the public row and treats nulls as empty', () => {
    expect(sellerFromRpc([{ company_name: null, registered_office: 'Rua 1', registration_number: null, governing_law: null }])).toEqual({
      companyName: '',
      registeredOffice: 'Rua 1',
      registrationNumber: '',
      governingLaw: '',
    });
  });
});

describe('handleLegalSeller', () => {
  it('returns the public row on GET', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify([{
      company_name: null, registered_office: null, registration_number: null, governing_law: null,
    }]), { status: 200 })));
    try {
      const response = await handleLegalSeller(new Request('https://immitrip.com/api/legal-seller'), env, deps());
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        companyName: '', registeredOffice: '', registrationNumber: '', governingLaw: '',
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('refuses a caller who is not an admin, and does not write', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes('is_admin')) {
        return new Response('false', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('null', { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const response = await handleLegalSeller(putRequest(), env, deps({
        readBoundedJson: async () => ({ companyName: 'Acme' }),
      }));
      expect(response.status).toBe(403);
      expect(fetchMock.mock.calls.some((call) => String(call[0]).includes('legal_seller_save'))).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('saves empty fields as null for an admin', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const target = String(url);
      if (target.includes('is_admin')) {
        return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      expect(target).toContain('legal_seller_save');
      expect(JSON.parse(String(init?.body))).toEqual({
        p_company_name: 'Acme',
        p_registered_office: null,
        p_registration_number: null,
        p_governing_law: null,
      });
      return new Response('null', { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const response = await handleLegalSeller(putRequest(), env, deps({
        readBoundedJson: async () => ({ companyName: '  Acme  ', registeredOffice: '  ' }),
      }));
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ companyName: 'Acme', registeredOffice: '' });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
