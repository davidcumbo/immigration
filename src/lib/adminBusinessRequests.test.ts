import { afterEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('./supabase', () => ({ supabase: { rpc } }));

import en from './i18n/locales/en';
import pt from './i18n/locales/pt';
import fr from './i18n/locales/fr';
import es from './i18n/locales/es';
import sw from './i18n/locales/sw';
import { readSource } from '../test/readSource';
import {
  HB_REFUSAL_KEYS, HbReadError, centsToInput, confirmAdsDeposit, fetchAdsReviews, fetchBusinessReviews,
  fetchVerificationDetail, newIdempotencyKey, parseAmountToCents, readRefusal, refusalOf, resolveAdsReport,
  reviewAdsCampaign, reviewAdsVerification, reviewOffer, reviewOrganizationVerification, reviewPartner,
} from './adminBusinessRequests';

afterEach(() => rpc.mockReset());

const dictionaries = { en, pt, fr, es, sw } as const;

describe('the HIMMIH Business section reads', () => {
  it('ask the products’ own staff functions and take each queue out of their answers', async () => {
    rpc.mockImplementation(async (fn: string) => ({
      error: null,
      data: fn === 'business_admin_queue' ? { verifications: [{ id: 'v1' }], settings: [] }
        : fn === 'business_admin_partner_queue' ? { partners: [{ organization_id: 'o1' }], offers: [{ id: 'f1' }] }
        : { campaigns: [{ case_id: 'k1' }], verifications: [{ id: 'av1' }], ad_reports: [{ unit_id: 'u1' }], billing_cases: [] },
    }));
    expect(await fetchBusinessReviews()).toEqual({ verifications: [{ id: 'v1' }], partners: [{ organization_id: 'o1' }], offers: [{ id: 'f1' }] });
    expect(await fetchAdsReviews()).toEqual({ campaigns: [{ case_id: 'k1' }], verifications: [{ id: 'av1' }], reports: [{ unit_id: 'u1' }] });
    expect(rpc.mock.calls).toEqual([['business_admin_queue'], ['business_admin_partner_queue'], ['ads_admin_queue']]);
  });

  it('read one verification in full by its id', async () => {
    rpc.mockResolvedValue({ error: null, data: { organization: { members_count: 3, city: 'Luanda' }, creator: null, location: null, history: [] } });
    const detail = await fetchVerificationDetail('v1');
    expect(rpc).toHaveBeenCalledWith('business_admin_verification_detail', { p_verification_id: 'v1' });
    expect(detail.organization.members_count).toBe(3);
    expect(detail.history).toEqual([]);
  });

  it('turn a refused read into an error that carries the reason, never an empty queue', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'P0002', message: 'business: not found' } });
    await expect(fetchBusinessReviews()).rejects.toBeInstanceOf(HbReadError);
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'ads: staff permission required' } });
    const error = await fetchAdsReviews().catch((caught: unknown) => caught);
    expect(readRefusal(error)).toBe('not_allowed');
    expect(readRefusal(new Error('network'))).toBe('failed');
  });

  it('answer an unexpected shape with empty lists', async () => {
    rpc.mockResolvedValue({ data: { campaigns: 'x' }, error: null });
    expect(await fetchAdsReviews()).toEqual({ campaigns: [], verifications: [], reports: [] });
  });
});

describe('the HIMMIH Business section decisions', () => {
  it('call one function each, with its own argument names, and send a trimmed note or null', async () => {
    rpc.mockResolvedValue({ data: { ok: true }, error: null });
    expect(await reviewOrganizationVerification('v1', true)).toEqual({ ok: true });
    await reviewPartner('o1', 'REJECTED', '  Not a partner we can list ');
    await reviewOffer('f1', 'APPROVED', '   ');
    await reviewAdsCampaign('c1', 'LIMITED', 'Limited to adults');
    await reviewAdsVerification('av1', false, 'The registration does not match');
    await resolveAdsReport('u1', 'REMOVE_AD', 'Misleading claim');
    await confirmAdsDeposit({
      depositId: 'd1', idempotencyKey: 'abcdefghijklmnop1234', receivedCents: 5000, receivedCurrency: ' usd ', payerReference: ' Payer Lda ',
      paymentClaimId: '', note: '',
    });
    expect(rpc.mock.calls).toEqual([
      ['business_admin_review_verification', { p_verification_id: 'v1', p_approve: true, p_note: null }],
      ['business_admin_review_partner', { p_org_id: 'o1', p_decision: 'REJECTED', p_note: 'Not a partner we can list' }],
      ['business_admin_review_offer', { p_offer_id: 'f1', p_decision: 'APPROVED', p_note: null }],
      ['ads_admin_review_campaign', { p_campaign_id: 'c1', p_decision: 'LIMITED', p_note: 'Limited to adults' }],
      ['ads_admin_review_verification', { p_verification_id: 'av1', p_approve: false, p_note: 'The registration does not match' }],
      ['ads_admin_resolve_report', { p_unit_id: 'u1', p_action: 'REMOVE_AD', p_note: 'Misleading claim' }],
      ['ads_admin_confirm_manual_deposit', {
        p_deposit_id: 'd1', p_idempotency_key: 'abcdefghijklmnop1234', p_received_cents: 5000, p_received_currency: 'USD',
        p_payer_reference: 'Payer Lda', p_payment_claim_id: null, p_note: null,
      }],
    ]);
  });

  it.each([
    [{ code: '42501', message: 'himmih business: a request of an organization or ad account you belong to is decided by another staff member' }, 'own_request'],
    [{ code: '42501', message: 'ads: this campaign needs a senior reviewer to approve' }, 'senior_only'],
    [{ code: '42501', message: 'ads: enterprise verification needs an ads admin' }, 'senior_only'],
    [{ code: '42501', message: 'ads: a deposit of an account you belong to must be handled by another administrator' }, 'own_request'],
    [{ code: '42501', message: 'ads: staff permission required' }, 'not_allowed'],
    [{ code: 'P0002', message: 'business: not found' }, 'not_found'],
    [{ code: '22023', message: 'ads: bank transfer request already handled' }, 'already_decided'],
    [{ code: '22023', message: 'ads: this campaign is not waiting for review' }, 'already_decided'],
    [{ code: '22023', message: 'ads: explain the rejection to the advertiser' }, 'reason_required'],
    [{ code: '22023', message: 'business: give a reason of 3 to 500 characters' }, 'reason_required'],
    [{ code: '22023', message: 'business: the note must be 1000 characters or fewer' }, 'too_long'],
    [{ code: '22023', message: 'ads: the received amount does not match the request' }, 'amount_mismatch'],
    [{ code: '22023', message: 'ads: a verified bank claim is required for this amount' }, 'claim_required'],
    [{ code: '22023', message: 'ads: this bank claim already paid for something else' }, 'claim_used'],
    [{ code: '22023', message: 'ads: the advertiser is restricted or suspended' }, 'advertiser_restricted'],
    [{ code: '22023', message: 'ads: high-risk advertising needs a business-verified advertiser' }, 'needs_verified_advertiser'],
    [{ code: '22023', message: 'ads: invalid decision' }, 'invalid'],
    [{ code: 'XX000', message: 'boom' }, 'failed'],
    [{}, 'failed'],
  ])('say the database refusal %j as %s, in every language', async (error, refusal) => {
    expect(refusalOf(error)).toBe(refusal);
    rpc.mockResolvedValue({ data: null, error });
    expect(await reviewAdsCampaign('c1', 'APPROVED')).toEqual({ ok: false, refusal });
    for (const [language, dictionary] of Object.entries(dictionaries)) {
      expect(dictionary[HB_REFUSAL_KEYS[refusal as keyof typeof HB_REFUSAL_KEYS]], language).toBeTruthy();
    }
  });
});

describe('the deposit form', () => {
  it('reads an amount in cents, refusing what is not a positive amount with two decimals at most', () => {
    expect(parseAmountToCents('50')).toBe(5000);
    expect(parseAmountToCents('12,5')).toBe(1250);
    expect(parseAmountToCents(' 1 234.56 ')).toBe(123456);
    expect(parseAmountToCents('0')).toBeNull();
    expect(parseAmountToCents('1.234')).toBeNull();
    expect(parseAmountToCents('-3')).toBeNull();
    expect(parseAmountToCents('abc')).toBeNull();
    expect(centsToInput(5000)).toBe('50.00');
  });

  it('makes an idempotency key the database accepts, different every time', () => {
    const key = newIdempotencyKey();
    expect(key).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(newIdempotencyKey()).not.toBe(key);
  });
});

describe('the section in the console', () => {
  const section = readSource('src/components/console/HimmihBusinessSection.tsx');
  const admin = readSource('src/pages/AdminPage.tsx');
  const finance = readSource('src/components/AdminFinancialDashboard.tsx');
  const permissions = readSource('src/lib/workerPermissions.ts');

  it('is its own tab, named exactly "HIMMIH Business", granted by its own worker permission', () => {
    expect(admin).toContain("{ id: 'himmih_business', group: 'platform', icon: Briefcase, label: 'tabHimmihBusiness', fallback: 'HIMMIH Business'");
    expect(admin).toContain("himmih_business: 'himmih_business',");
    expect(admin).toContain("{activeTab === 'himmih_business' && <HimmihBusinessSection isAdministrator={access === 'admin'} />}");
    expect(permissions).toContain("{ key: 'himmih_business', labelKey: 'permHimmihBusiness', fallback: 'HIMMIH Business' }");
    for (const [language, dictionary] of Object.entries(dictionaries)) {
      expect(dictionary.tabHimmihBusiness, language).toBe('HIMMIH Business');
      expect(dictionary.permHimmihBusiness, language).toBe('HIMMIH Business');
    }
  });

  it('holds the Business and Ads transfer queue, which left Financeiro', () => {
    expect(section).toContain("{sub === 'transfers' && <AdminProductTransfers />}");
    expect(finance).not.toContain('AdminProductTransfers');
  });

  it('exposes Finanças with the shared ads revenue panel (Admin → Business → Finanças)', () => {
    expect(section).toContain("{ id: 'finance', label: t('hbSubFinance')");
    expect(section).toContain("{sub === 'finance' && <AdminAdsRevenuePanel />}");
    expect(finance).toContain('<AdminAdsRevenuePanel');
    expect(readSource('src/components/AdminAdsRevenuePanel.tsx')).toContain('getAdsRevenueDashboard');
  });


  it('asks only for keys every language holds, with the same placeholders', () => {
    const keys = new Set([
      ...[...section.matchAll(/\bt\(\s*'([A-Za-z][A-Za-z0-9_]*)'\s*\)/g)].map((match) => match[1]),
      ...Object.values(HB_REFUSAL_KEYS),
      ...[...readSource('src/components/AdminProductTransfers.tsx').matchAll(/\bt\(\s*'([A-Za-z][A-Za-z0-9_]*)'\s*\)/g)].map((match) => match[1]),
    ]);
    const placeholders = (text: string) => [...text.matchAll(/\{([a-zA-Z]+)\}/g)].map((match) => match[1]).sort();
    for (const key of keys) {
      for (const [language, dictionary] of Object.entries(dictionaries)) {
        expect(dictionary[key], `${language} has no text for ${key}`).toBeTruthy();
        expect(placeholders(dictionary[key]), `${language} ${key}`).toEqual(placeholders(en[key]));
      }
    }
  });

  it('writes no raw colour and no fixed text size, and says refusals in the error colour', () => {
    expect(section).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(section).not.toMatch(/text-\[\d+px\]/);
    expect(section).not.toMatch(/dangerouslySetInnerHTML|<a\s/);
    expect(section).toContain('className="text-error text-xs font-semibold" role="alert"');
  });
});
