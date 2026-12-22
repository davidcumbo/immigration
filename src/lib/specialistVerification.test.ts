import { describe, expect, it, vi, beforeEach } from 'vitest';

const rpc = vi.fn();
vi.mock('./supabase', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }));

import {
  VERIFICATION_POLICY_KEYS,
  VERIFICATION_REFUSAL_KEYS,
  VERIFICATION_WEBSITE_RE,
  requestVerification,
  reviewVerification,
  verificationErrorKey,
} from './specialistVerification';
import { readSource } from '../test/readSource';

const MIGRATION = readSource('supabase/migrations/20261006140000_specialist_verification.sql');
const LOCALES = ['pt', 'en', 'es', 'fr'].map((lang) => readSource(`src/lib/i18n/locales/${lang}.ts`));

describe('the client and the database speak the same refusals', () => {
  // Every hint the migration can raise — specialist_refuse(<status>, '<hint>', ...).
  const hints = [...MIGRATION.matchAll(/specialist_refuse\(\d+, '([a-z_]+)'/g)].map((m) => m[1]);

  it('the migration raises refusals at all (the pattern still matches)', () => {
    expect(hints.length).toBeGreaterThan(15);
  });

  it('each refusal the database gives has a message here', () => {
    for (const hint of new Set(hints)) expect(VERIFICATION_REFUSAL_KEYS[hint], hint).toBeTruthy();
  });

  it('each message exists in the four languages', () => {
    for (const key of new Set([...Object.values(VERIFICATION_REFUSAL_KEYS), 'verifyErrGeneric'])) {
      for (const locale of LOCALES) expect(locale, key).toMatch(new RegExp(`\\n\\s*"${key}"\\s*:`));
    }
  });

  it('a refusal reads by its hint; anything else is the general message', () => {
    expect(verificationErrorKey({ hint: 'tax_id_taken', message: '{}' })).toBe('verifyErrTaxIdTaken');
    expect(verificationErrorKey({ hint: 'not_found' })).toBe('verifyErrNotFound');
    expect(verificationErrorKey({ hint: 'something_new' })).toBe('verifyErrGeneric');
    expect(verificationErrorKey(new Error('network'))).toBe('verifyErrGeneric');
    expect(verificationErrorKey(null)).toBe('verifyErrGeneric');
  });

  it('the policies are the three keys the migration seeds and accepts', () => {
    for (const key of Object.values(VERIFICATION_POLICY_KEYS)) {
      expect(MIGRATION).toContain(`('${key}', false)`);
      expect(MIGRATION).toContain(`'${key}'`);
    }
  });
});

describe('the website rule matches the database (business_website_valid)', () => {
  it('https with a real host', () => {
    expect(VERIFICATION_WEBSITE_RE.test('https://ana.pt')).toBe(true);
    expect(VERIFICATION_WEBSITE_RE.test('https://www.ana-advogados.pt/sobre?x=1')).toBe(true);
  });
  it('not http, not a host-less address', () => {
    expect(VERIFICATION_WEBSITE_RE.test('http://ana.pt')).toBe(false);
    expect(VERIFICATION_WEBSITE_RE.test('https://:ana.pt')).toBe(false);
    expect(VERIFICATION_WEBSITE_RE.test('https://ana')).toBe(false);
    expect(VERIFICATION_WEBSITE_RE.test('javascript:alert(1)')).toBe(false);
  });
});

describe('what the request sends', () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockResolvedValue({ data: { id: 'v1' }, error: null });
  });

  it('empty optional fields are left to the database defaults, never sent as empty strings', async () => {
    await requestVerification({
      businessId: 'b1', legalName: '  Ana Silva ', countryCode: 'PT', taxId: '123456789', registrationNumber: ' ', websiteUrl: '',
      idDocumentKey: 'private/specialist-docs/u/00000000-0000-4000-8000-000000000001.jpg',
      selfieKey: 'private/specialist-docs/u/00000000-0000-4000-8000-000000000002.jpg',
      professionKey: 'private/specialist-docs/u/00000000-0000-4000-8000-000000000003.jpg',
    });
    expect(rpc).toHaveBeenCalledWith('specialist_request_verification', {
      p_business_id: 'b1', p_legal_name: 'Ana Silva', p_country_code: 'PT', p_tax_id: '123456789',
      p_id_document_key: 'private/specialist-docs/u/00000000-0000-4000-8000-000000000001.jpg',
      p_selfie_key: 'private/specialist-docs/u/00000000-0000-4000-8000-000000000002.jpg',
      p_profession_key: 'private/specialist-docs/u/00000000-0000-4000-8000-000000000003.jpg',
    });
  });

  it('the location travels with the request, with the time of the fix', async () => {
    await requestVerification({
      businessId: 'b1', legalName: 'Ana Silva', countryCode: 'PT', taxId: '123456789',
      location: { latitude: 38.7, longitude: -9.1, accuracy: 12, at: '2026-10-06T10:00:00.000Z' },
      idDocumentKey: 'private/specialist-docs/u/00000000-0000-4000-8000-000000000001.jpg',
      selfieKey: 'private/specialist-docs/u/00000000-0000-4000-8000-000000000002.jpg',
      professionKey: 'private/specialist-docs/u/00000000-0000-4000-8000-000000000003.jpg',
    });
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_latitude: 38.7, p_longitude: -9.1, p_accuracy_m: 12, p_located_at: '2026-10-06T10:00:00.000Z' });
  });

  it('an approval without a note sends no note; a rejection sends it trimmed', async () => {
    rpc.mockResolvedValue({ data: { ok: true }, error: null });
    await reviewVerification('v1', true, '   ');
    expect(rpc).toHaveBeenLastCalledWith('specialist_admin_review_verification', { p_verification_id: 'v1', p_approve: true });
    await reviewVerification('v1', false, ' Falta a cédula. ');
    expect(rpc).toHaveBeenLastCalledWith('specialist_admin_review_verification', { p_verification_id: 'v1', p_approve: false, p_note: 'Falta a cédula.' });
  });

  it('a refusal reaches the caller as it came', async () => {
    rpc.mockResolvedValue({ data: null, error: { hint: 'already_pending', message: '{}' } });
    await expect(requestVerification({
      businessId: 'b1', legalName: 'Ana', countryCode: 'PT', taxId: '123456789',
      idDocumentKey: 'private/specialist-docs/u/00000000-0000-4000-8000-000000000001.jpg',
      selfieKey: 'private/specialist-docs/u/00000000-0000-4000-8000-000000000002.jpg',
      professionKey: 'private/specialist-docs/u/00000000-0000-4000-8000-000000000003.jpg',
    }))
      .rejects.toMatchObject({ hint: 'already_pending' });
  });
});

describe('where verification lives', () => {
  const HUB = readSource('src/components/hub/MyPageSection.tsx');
  const CARD = readSource('src/components/hub/VerificationCard.tsx');
  const ADMIN = readSource('src/pages/AdminPage.tsx');
  const PERMISSIONS = readSource('src/lib/workerPermissions.ts');

  it('the owner asks from the Hub, and no longer reads that the team "assigns" it', () => {
    expect(HUB).toContain('<VerificationCard business={business} />');
    expect(HUB).not.toContain('hubVerificationManagedByTeam');
    expect(CARD).toContain('requestVerification({');
    // Refusals are red text (owner's rule): never a red fill.
    expect(CARD).toContain('text-error');
    expect(CARD).not.toMatch(/bg-(red|error)/);
  });

  it('staff review in the admin tab, gated by its own worker permission', () => {
    expect(ADMIN).toContain("verifications: 'verifications',");
    expect(ADMIN).toContain("{activeTab === 'verifications' && <AdminSpecialistVerifications />}");
    expect(PERMISSIONS).toContain("key: 'verifications'");
  });

  it('the badge is written by a decision only — approving a page does not verify it', () => {
    const moderate = MIGRATION.slice(MIGRATION.indexOf('create or replace function public.moderate_business'));
    expect(moderate.slice(0, moderate.indexOf('$function$;'))).not.toContain('is_verified');
    expect(MIGRATION).toContain('before insert or update of is_verified on public.business_profiles');
  });
});
