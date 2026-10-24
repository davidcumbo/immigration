import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('./supabase', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }));

import {
  REVIEW_COMMENT_MAX,
  REVIEW_COMMENT_MIN,
  REVIEW_GENERIC_ERROR_KEY,
  REVIEW_REFUSAL_KEYS,
  REVIEWS_PAGE_SIZE,
  cleanReviewComment,
  deleteReview,
  fetchSpecialistReviews,
  parseReviewsPage,
  parseSubmitAnswer,
  reviewDraftProblem,
  submitReview,
} from './specialistReviews';
import { readSource } from '../test/readSource';

const MIGRATION = readSource('supabase/migrations/20261024140000_verified_specialist_reviews.sql');
const LOCALES = ['pt', 'en', 'es', 'fr'].map((lang) => readSource(`src/lib/i18n/locales/${lang}.ts`));

const review = (over: Record<string, unknown> = {}) => ({
  id: 'r1', rating: 5, comment: 'Explicou tudo com calma.', created_at: '2026-10-20T10:00:00+00:00', edited_at: null,
  session_month: '2026-09', author: { id: 'u1', name: 'Carla Um', avatar_url: '/media/avatars/c1.png' }, ...over,
});
const page = (over: Record<string, unknown> = {}) => ({
  summary: { count: 2, average: 4.5, distribution: [0, 0, 0, 1, 1] },
  viewer: { state: 'booking_required', session_at: null, service_title: null, available_at: null, review: null },
  items: [review(), review({ id: 'r2', rating: 4 })],
  next: null,
  ...over,
});

beforeEach(() => rpc.mockReset());

describe('the client and the database speak the same refusals', () => {
  // Every reason review_submit / review_delete can return: 'reason', '<reason>'.
  const reasons = [...MIGRATION.matchAll(/'reason', '([a-z_]+)'/g)].map((m) => m[1]);

  it('the migration returns refusals at all (the pattern still matches)', () => {
    expect(new Set(reasons).size).toBeGreaterThanOrEqual(10);
  });

  it('each refusal the database gives has a message here', () => {
    for (const reason of new Set(reasons)) expect(REVIEW_REFUSAL_KEYS[reason as keyof typeof REVIEW_REFUSAL_KEYS], reason).toBeTruthy();
  });

  it('each message exists in the four languages', () => {
    for (const key of new Set([...Object.values(REVIEW_REFUSAL_KEYS), REVIEW_GENERIC_ERROR_KEY])) {
      for (const locale of LOCALES) expect(locale, key).toMatch(new RegExp(`\\n\\s*"${key}"\\s*:`));
    }
  });

  it('the limits here are the database\'s', () => {
    expect(MIGRATION).toContain(`char_length(v_comment) not between ${REVIEW_COMMENT_MIN} and ${REVIEW_COMMENT_MAX}`);
    expect(MIGRATION).toContain(`check (char_length(btrim(comment)) between ${REVIEW_COMMENT_MIN} and ${REVIEW_COMMENT_MAX})`);
    expect(MIGRATION).toContain("v_comment ~* '(https?://|www\\.)'");
  });
});

describe('parseReviewsPage', () => {
  it('reads the first page: summary, viewer, items, no next', () => {
    const parsed = parseReviewsPage(page());
    expect(parsed.summary).toEqual({ count: 2, average: 4.5, distribution: [0, 0, 0, 1, 1] });
    expect(parsed.viewer.state).toBe('booking_required');
    expect(parsed.items.map((item) => item.id)).toEqual(['r1', 'r2']);
    expect(parsed.items[0]).toMatchObject({ sessionMonth: '2026-09', editedAt: null, author: { name: 'Carla Um', avatarUrl: '/media/avatars/c1.png' } });
    expect(parsed.next).toBeNull();
  });

  it('null is a page the caller may not see, not an error', () => {
    expect(parseReviewsPage(null)).toBeNull();
  });

  it('a later page carries no summary and no viewer', () => {
    const parsed = parseReviewsPage(page({ summary: null, viewer: null, next: { created_at: '2026-10-01T00:00:00+00:00', id: 'r9' } }));
    expect(parsed.summary).toBeNull();
    expect(parsed.viewer).toBeNull();
    expect(parsed.next).toEqual({ createdAt: '2026-10-01T00:00:00+00:00', id: 'r9' });
  });

  it('no reviews: no average, never an invented one', () => {
    expect(parseReviewsPage(page({ summary: { count: 0, average: null, distribution: [0, 0, 0, 0, 0] }, items: [] })).summary.average).toBeNull();
    expect(() => parseReviewsPage(page({ summary: { count: 0, average: 4.8, distribution: [0, 0, 0, 0, 0] }, items: [] }))).toThrow(/summary.average/);
  });

  it('refuses what the contract does not promise', () => {
    expect(() => parseReviewsPage(page({ items: [review({ rating: 6 })] }))).toThrow(/review.rating/);
    expect(() => parseReviewsPage(page({ items: [review({ session_month: '2026-13' })] }))).toThrow(/session_month/);
    expect(() => parseReviewsPage(page({ summary: { count: 3, average: 4, distribution: [0, 0, 0, 1, 1] } }))).toThrow(/distribution/);
    expect(() => parseReviewsPage(page({ viewer: { state: 'admin' } }))).toThrow(/viewer.state/);
    expect(() => parseReviewsPage(page({ items: 'none' }))).toThrow(/items/);
  });

  it('a viewer state must agree with what it rests on', () => {
    expect(() => parseReviewsPage(page({ viewer: { state: 'reviewed', session_at: null, service_title: null, available_at: null, review: null } })))
      .toThrow(/viewer.state/);
    expect(() => parseReviewsPage(page({ viewer: { state: 'session_pending', session_at: null, service_title: null, available_at: null, review: null } })))
      .toThrow(/viewer.state/);
    const own = parseReviewsPage(page({
      viewer: { state: 'reviewed', session_at: '2026-09-10T09:00:00+00:00', service_title: 'Consulta', available_at: null, review: review() },
    }));
    expect(own.viewer).toMatchObject({ state: 'reviewed', serviceTitle: 'Consulta', review: { id: 'r1' } });
    expect(parseReviewsPage(page({ viewer: { state: 'own_profile' } })).viewer.state).toBe('own_profile');
  });
});

describe('parseSubmitAnswer', () => {
  it('a written review', () => {
    const answer = parseSubmitAnswer({ ok: true, review: review() });
    expect('review' in answer && answer.review.id).toBe('r1');
  });

  it('a refusal becomes its message, with the moment reviewing opens', () => {
    const answer = parseSubmitAnswer({ ok: false, reason: 'session_pending', available_at: '2026-11-28T15:00:00+00:00' });
    expect('refusal' in answer && answer.refusal).toEqual({ key: 'reviewsErrSessionPending', availableAt: '2026-11-28T15:00:00+00:00' });
  });

  it('a reason this client does not know reads as the general error', () => {
    const answer = parseSubmitAnswer({ ok: false, reason: 'something_new' });
    expect('refusal' in answer && answer.refusal.key).toBe(REVIEW_GENERIC_ERROR_KEY);
  });

  it('anything else is a contract bug', () => {
    expect(() => parseSubmitAnswer({ review: review() })).toThrow(/ok/);
    expect(() => parseSubmitAnswer(null)).toThrow(/ok/);
  });
});

describe('reviewDraftProblem — the database\'s rules, before sending', () => {
  it('a rating from 1 to 5', () => {
    expect(reviewDraftProblem(null, 'Explicou tudo com calma.')).toBe('review_invalid');
    expect(reviewDraftProblem(0, 'Explicou tudo com calma.')).toBe('review_invalid');
    expect(reviewDraftProblem(4, 'Explicou tudo com calma.')).toBeNull();
  });

  it('10 to 1000 characters once trimmed, counted as the database counts them', () => {
    expect(reviewDraftProblem(5, '   curto   ')).toBe('review_comment_length');
    // Nine emoji are nine characters for Postgres (and eighteen UTF-16 units for JavaScript).
    expect(reviewDraftProblem(5, '👍'.repeat(9))).toBe('review_comment_length');
    expect(reviewDraftProblem(5, '👍'.repeat(10))).toBeNull();
    expect(reviewDraftProblem(5, 'a'.repeat(REVIEW_COMMENT_MAX))).toBeNull();
  });

  it('no web addresses', () => {
    expect(reviewDraftProblem(5, 'Veja em https://exemplo.com agora')).toBe('review_links_not_allowed');
    expect(reviewDraftProblem(5, 'Veja em WWW.exemplo.com agora')).toBe('review_links_not_allowed');
  });

  it('the comment sent is cleaned and trimmed', () => {
    expect(cleanReviewComment('  Muito útil‮.  ')).toBe('Muito útil.');
  });
});

describe('the three calls', () => {
  it('reads a page by cursor, ten at a time', async () => {
    rpc.mockResolvedValue({ data: page(), error: null });
    await fetchSpecialistReviews('biz-1', null);
    expect(rpc).toHaveBeenLastCalledWith('specialist_reviews', {
      p_business_id: 'biz-1', p_before_created_at: null, p_before_id: null, p_limit: REVIEWS_PAGE_SIZE,
    });
    await fetchSpecialistReviews('biz-1', { createdAt: '2026-10-01T00:00:00+00:00', id: 'r9' });
    expect(rpc).toHaveBeenLastCalledWith('specialist_reviews', {
      p_business_id: 'biz-1', p_before_created_at: '2026-10-01T00:00:00+00:00', p_before_id: 'r9', p_limit: REVIEWS_PAGE_SIZE,
    });
  });

  it('sends the cleaned comment', async () => {
    rpc.mockResolvedValue({ data: { ok: true, review: review() }, error: null });
    await submitReview('biz-1', 5, '  Explicou tudo com calma.  ');
    expect(rpc).toHaveBeenCalledWith('review_submit', { p_business_id: 'biz-1', p_rating: 5, p_comment: 'Explicou tudo com calma.' });
  });

  it('removes the viewer\'s review', async () => {
    rpc.mockResolvedValue({ data: { ok: true, deleted: true }, error: null });
    expect(await deleteReview('biz-1')).toEqual({ deleted: true });
    expect(rpc).toHaveBeenCalledWith('review_delete', { p_business_id: 'biz-1' });
  });

  it('a transport error is thrown, never read as a refusal', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'permission denied' } });
    await expect(submitReview('biz-1', 5, 'Explicou tudo com calma.')).rejects.toMatchObject({ code: '42501' });
  });
});
