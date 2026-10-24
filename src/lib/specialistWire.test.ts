import { describe, expect, it } from 'vitest';
import { SPECIALIST_SUMMARY_COLUMNS, type SpecialistSummary } from './specialistProfile';
import { parsePublicSpecialistProfile, parseSpecialistSummary, parseViewedSpecialist } from './specialistWire';

const summary = (over: Partial<SpecialistSummary> = {}): SpecialistSummary => ({
  id: 'b1', owner_id: 'u1', public_id: 'ana', status: 'active', categories: ['lawyer'], category: null,
  address: 'Lisboa', email: 'ana@example.com', phone: '+351 910 000 000', continent_id: 'c-eu', country_id: 'c-pt',
  is_verified: false, admin_message: null, deactivated_until: null, ...over,
});

/** get_cached_profile_view's businessProfile: the summary less moderation, plus the stats. */
const viewed = (over: Record<string, unknown> = {}) => {
  const { admin_message: _note, deactivated_until: _until, ...rest } = summary();
  return { ...rest, has_menu: false, rating: 4.5, reviews: 2, ...over };
};

/** public_specialist_profile's envelope (migration 20261023102000). */
const envelope = (over: { profile?: Record<string, unknown>; specialist?: Record<string, unknown> } = {}) => ({
  profile: {
    id: 'u1', full_name: 'Ana Silva', avatar_url: '/media/avatars/u1/a.webp', poster_url: null, poster_background_id: null,
    bio: 'Advogada de imigração.', profession: null, country: 'Portugal', current_city: 'Lisboa',
    created_at: '2026-03-25T08:39:39.142691+00:00', companions_count: 12, ...over.profile,
  },
  specialist: {
    id: 'b1', owner_id: 'u1', public_id: 'ana', status: 'active', categories: ['lawyer'], category: null,
    address: 'Lisboa', continent_id: 'c-eu', country_id: 'c-pt', is_verified: true, has_menu: false, rating: 4.5, reviews: 2,
    ...over.specialist,
  },
});

describe('parseSpecialistSummary', () => {
  it('reads every column of the summary and nothing else', () => {
    const parsed = parseSpecialistSummary({ ...summary(), extra: 'ignored' });
    expect(Object.keys(parsed).sort()).toEqual(SPECIALIST_SUMMARY_COLUMNS.split(', ').sort());
    expect(parsed).not.toHaveProperty('extra');
    expect(parseSpecialistSummary(summary({ categories: null, is_verified: null }))).toMatchObject({ categories: null, is_verified: null });
  });

  it('names the key a row gets wrong', () => {
    expect(() => parseSpecialistSummary(null)).toThrow('parseSpecialistSummary: unexpected id');
    expect(() => parseSpecialistSummary({ ...summary(), deactivated_until: 7 })).toThrow('parseSpecialistSummary: unexpected deactivated_until');
  });
});

describe('parseViewedSpecialist', () => {
  it('reads the summary less moderation, with the stats the view computes', () => {
    const parsed = parseViewedSpecialist({ ...viewed(), admin_message: 'never shown to a visitor' });
    expect(parsed).toEqual(viewed());
    expect(parsed).not.toHaveProperty('admin_message');
  });

  it('refuses stats of the wrong shape rather than drawing a page from guesswork', () => {
    expect(() => parseViewedSpecialist(viewed({ has_menu: 'yes' }))).toThrow('parseViewedSpecialist: unexpected has_menu');
    expect(() => parseViewedSpecialist(viewed({ rating: '4.5' }))).toThrow('parseViewedSpecialist: unexpected rating');
    expect(() => parseViewedSpecialist(viewed({ reviews: undefined }))).toThrow('parseViewedSpecialist: unexpected reviews');
    expect(parseViewedSpecialist(viewed({ rating: null })).rating).toBeNull();
  });
});

describe('parsePublicSpecialistProfile', () => {
  it('reads the person and the professional facts, without contacts', () => {
    const parsed = parsePublicSpecialistProfile(envelope());
    expect(parsed).toEqual(envelope());
    expect(parsed.specialist).not.toHaveProperty('email');
    expect(parsed.specialist).not.toHaveProperty('phone');
  });

  it('refuses the page row an earlier Worker served under the same address', () => {
    // public_business_profile's shape: a flat page with its own name and logo, no envelope.
    const oldRow = { id: 'b1', name: null, business_name: 'Consultoria EDX', logo_url: '/media/x.png', status: 'active' };
    expect(() => parsePublicSpecialistProfile(oldRow)).toThrow('parsePublicSpecialistProfile: unexpected profile');
    expect(() => parsePublicSpecialistProfile([])).toThrow('parsePublicSpecialistProfile: unexpected envelope');
  });

  it('needs an owner and the person’s count of companions', () => {
    expect(() => parsePublicSpecialistProfile(envelope({ specialist: { owner_id: null } }))).toThrow('parsePublicSpecialistProfile: unexpected owner_id');
    expect(() => parsePublicSpecialistProfile(envelope({ profile: { companions_count: '12' } }))).toThrow('parsePublicSpecialistProfile: unexpected companions_count');
    expect(() => parsePublicSpecialistProfile(envelope({ specialist: { has_menu: null } }))).toThrow('parsePublicSpecialistProfile: unexpected has_menu');
  });
});
