import type { QueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { queryKeys } from './queryKeys';
import { codePointLength, containsWebAddress, normalizeUserText } from './textSecurity';
import {
  isWireInstant, isWireInstantOrNull, isWireInteger, isWireNumberOrNull, isWireRecord, isWireStringOrNull, wireOneOf, wireShapeError,
} from './schedulingWire';

/**
 * A specialist's reviews (migration 20261024140000, the owner 2026-10-24): only a customer whose
 * CONFIRMED session has come may review, once per specialist, and every member reads them. The
 * database is the rule — the table itself refuses a review no confirmed session backs — and the
 * browser neither reads nor writes the table: one read (specialist_reviews) and two writes
 * (review_submit, review_delete). What is mirrored here only lets the form say what is wrong before
 * anything is sent; every answer is checked against the contract and becomes typed data or an i18n key.
 */

/** Characters of a comment once trimmed, as the database counts them. */
export const REVIEW_COMMENT_MIN = 10;
export const REVIEW_COMMENT_MAX = 1000;
/** Reviews per page; the database never sends more than 20. */
export const REVIEWS_PAGE_SIZE = 10;

export interface ReviewAuthor {
  id: string;
  name: string | null;
  avatarUrl: string | null;
}

export interface SpecialistReview {
  id: string;
  rating: number;
  comment: string;
  createdAt: string;
  editedAt: string | null;
  /** "YYYY-MM": the month of the confirmed session behind the review, in the specialist's zone. */
  sessionMonth: string;
  author: ReviewAuthor;
}

export interface ReviewSummary {
  count: number;
  /** One decimal; null without reviews — a rating is never invented. */
  average: number | null;
  /** Reviews per star, index 0 = one star. */
  distribution: readonly number[];
}

export type ReviewViewerState = 'own_profile' | 'eligible' | 'reviewed' | 'session_pending' | 'booking_required';
const VIEWER_STATES: readonly ReviewViewerState[] = ['own_profile', 'eligible', 'reviewed', 'session_pending', 'booking_required'];

export interface ReviewViewer {
  state: ReviewViewerState;
  /** The viewer's latest confirmed session that has come, if any. */
  sessionAt: string | null;
  serviceTitle: string | null;
  /** When reviewing opens, for a confirmed session still ahead. */
  availableAt: string | null;
  review: SpecialistReview | null;
}

export interface ReviewCursor {
  createdAt: string;
  id: string;
}

export interface SpecialistReviewsPage {
  /** On the first page only. */
  summary: ReviewSummary | null;
  /** On the first page only. */
  viewer: ReviewViewer | null;
  items: SpecialistReview[];
  next: ReviewCursor | null;
}

const SESSION_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

function parseReview(raw: unknown, parser: string): SpecialistReview {
  if (!isWireRecord(raw)) throw wireShapeError(parser, 'review');
  const { id, rating, comment, created_at: createdAt, edited_at: editedAt, session_month: sessionMonth, author } = raw;
  if (typeof id !== 'string') throw wireShapeError(parser, 'review.id');
  if (!isWireInteger(rating) || rating < 1 || rating > 5) throw wireShapeError(parser, 'review.rating');
  if (typeof comment !== 'string') throw wireShapeError(parser, 'review.comment');
  if (!isWireInstant(createdAt)) throw wireShapeError(parser, 'review.created_at');
  if (!isWireInstantOrNull(editedAt)) throw wireShapeError(parser, 'review.edited_at');
  if (typeof sessionMonth !== 'string' || !SESSION_MONTH.test(sessionMonth)) throw wireShapeError(parser, 'review.session_month');
  if (!isWireRecord(author) || typeof author.id !== 'string') throw wireShapeError(parser, 'review.author');
  if (!isWireStringOrNull(author.name) || !isWireStringOrNull(author.avatar_url)) throw wireShapeError(parser, 'review.author');
  return {
    id, rating, comment, createdAt, editedAt, sessionMonth,
    author: { id: author.id, name: author.name, avatarUrl: author.avatar_url },
  };
}

function parseSummary(raw: unknown, parser: string): ReviewSummary | null {
  if (raw === null) return null;
  if (!isWireRecord(raw)) throw wireShapeError(parser, 'summary');
  const { count, average, distribution } = raw;
  if (!isWireInteger(count) || count < 0) throw wireShapeError(parser, 'summary.count');
  if (!isWireNumberOrNull(average) || (average === null ? count !== 0 : count === 0 || average < 1 || average > 5)) {
    throw wireShapeError(parser, 'summary.average');
  }
  if (!Array.isArray(distribution) || distribution.length !== 5 || !distribution.every((n) => isWireInteger(n) && n >= 0)
      || distribution.reduce((sum: number, n: number) => sum + n, 0) !== count) {
    throw wireShapeError(parser, 'summary.distribution');
  }
  return { count, average, distribution };
}

function parseViewer(raw: unknown, parser: string): ReviewViewer | null {
  if (raw === null) return null;
  if (!isWireRecord(raw)) throw wireShapeError(parser, 'viewer');
  const state = wireOneOf(VIEWER_STATES, raw.state);
  if (!state) throw wireShapeError(parser, 'viewer.state');
  if (state === 'own_profile') return { state, sessionAt: null, serviceTitle: null, availableAt: null, review: null };
  const { session_at: sessionAt, service_title: serviceTitle, available_at: availableAt, review } = raw;
  if (!isWireInstantOrNull(sessionAt)) throw wireShapeError(parser, 'viewer.session_at');
  if (!isWireStringOrNull(serviceTitle)) throw wireShapeError(parser, 'viewer.service_title');
  if (!isWireInstantOrNull(availableAt)) throw wireShapeError(parser, 'viewer.available_at');
  const own = review === null ? null : parseReview(review, parser);
  // The state must agree with what it rests on: a state the facts do not support is a contract bug.
  if ((state === 'reviewed') !== (own !== null)
      || (state === 'eligible' && sessionAt === null)
      || (state === 'session_pending' && availableAt === null)) {
    throw wireShapeError(parser, 'viewer.state');
  }
  return { state, sessionAt, serviceTitle, availableAt, review: own };
}

/** The tab's answer, or null for a page the caller may not see (pending, deactivated, gone). */
export function parseReviewsPage(raw: unknown): SpecialistReviewsPage | null {
  const parser = 'parseReviewsPage';
  if (raw === null) return null;
  if (!isWireRecord(raw)) throw wireShapeError(parser, 'page');
  if (!Array.isArray(raw.items)) throw wireShapeError(parser, 'items');
  let next: ReviewCursor | null = null;
  if (raw.next !== null) {
    if (!isWireRecord(raw.next) || !isWireInstant(raw.next.created_at) || typeof raw.next.id !== 'string') {
      throw wireShapeError(parser, 'next');
    }
    next = { createdAt: raw.next.created_at, id: raw.next.id };
  }
  return {
    summary: parseSummary(raw.summary, parser),
    viewer: parseViewer(raw.viewer, parser),
    items: raw.items.map((item) => parseReview(item, parser)),
    next,
  };
}

/** Why the database said no, by the reason it gives. */
export type ReviewRefusalReason =
  | 'review_invalid' | 'review_comment_length' | 'review_comment_invalid' | 'review_links_not_allowed'
  | 'rate_limited' | 'compliance_pending' | 'account_restricted' | 'specialist_unavailable'
  | 'own_profile' | 'session_pending' | 'booking_required';
const REFUSAL_REASONS: readonly ReviewRefusalReason[] = [
  'review_invalid', 'review_comment_length', 'review_comment_invalid', 'review_links_not_allowed',
  'rate_limited', 'compliance_pending', 'account_restricted', 'specialist_unavailable',
  'own_profile', 'session_pending', 'booking_required',
];

/** The i18n key each refusal is told with. A reason the client does not know reads as the generic error. */
export const REVIEW_REFUSAL_KEYS: Record<ReviewRefusalReason, string> = {
  review_invalid: 'reviewsErrRating',
  review_comment_length: 'reviewsErrLength',
  review_comment_invalid: 'reviewsErrCharacters',
  review_links_not_allowed: 'reviewsErrLinks',
  rate_limited: 'reviewsErrRateLimited',
  compliance_pending: 'reviewsErrCompliance',
  account_restricted: 'reviewsErrAccount',
  specialist_unavailable: 'reviewsErrUnavailable',
  own_profile: 'reviewsErrOwnProfile',
  session_pending: 'reviewsErrSessionPending',
  booking_required: 'reviewsErrBookingRequired',
};
export const REVIEW_GENERIC_ERROR_KEY = 'reviewsErrGeneric';

export interface ReviewRefusal {
  /** The i18n key to show. */
  key: string;
  /** For session_pending: when reviewing opens. */
  availableAt: string | null;
}

export type ReviewSubmitAnswer = { review: SpecialistReview } | { refusal: ReviewRefusal };
export type ReviewDeleteAnswer = { deleted: boolean } | { refusal: ReviewRefusal };

function parseRefusal(raw: Record<string, unknown>, parser: string): ReviewRefusal {
  const reason = wireOneOf(REFUSAL_REASONS, raw.reason);
  const availableAt = raw.available_at === undefined ? null : raw.available_at;
  if (!isWireInstantOrNull(availableAt)) throw wireShapeError(parser, 'available_at');
  return { key: reason ? REVIEW_REFUSAL_KEYS[reason] : REVIEW_GENERIC_ERROR_KEY, availableAt };
}

export function parseSubmitAnswer(raw: unknown): ReviewSubmitAnswer {
  const parser = 'parseSubmitAnswer';
  if (!isWireRecord(raw) || typeof raw.ok !== 'boolean') throw wireShapeError(parser, 'ok');
  if (!raw.ok) return { refusal: parseRefusal(raw, parser) };
  return { review: parseReview(raw.review, parser) };
}

export function parseDeleteAnswer(raw: unknown): ReviewDeleteAnswer {
  const parser = 'parseDeleteAnswer';
  if (!isWireRecord(raw) || typeof raw.ok !== 'boolean') throw wireShapeError(parser, 'ok');
  if (!raw.ok) return { refusal: parseRefusal(raw, parser) };
  if (typeof raw.deleted !== 'boolean') throw wireShapeError(parser, 'deleted');
  return { deleted: raw.deleted };
}

/** The comment as it will be sent: the platform's text cleaning, then trimmed. */
export function cleanReviewComment(text: string): string {
  return normalizeUserText(text, REVIEW_COMMENT_MAX).trim();
}

/** What the form must fix before sending (the database's own rules), or null. */
export function reviewDraftProblem(rating: number | null, comment: string): ReviewRefusalReason | null {
  if (rating === null || !Number.isInteger(rating) || rating < 1 || rating > 5) return 'review_invalid';
  const length = codePointLength(cleanReviewComment(comment));
  if (length < REVIEW_COMMENT_MIN || length > REVIEW_COMMENT_MAX) return 'review_comment_length';
  if (containsWebAddress(comment)) return 'review_links_not_allowed';
  return null;
}

export async function fetchSpecialistReviews(businessId: string, cursor: ReviewCursor | null): Promise<SpecialistReviewsPage | null> {
  const { data, error } = await supabase.rpc('specialist_reviews', {
    p_business_id: businessId,
    p_before_created_at: cursor ? cursor.createdAt : null,
    p_before_id: cursor ? cursor.id : null,
    p_limit: REVIEWS_PAGE_SIZE,
  });
  if (error) throw error;
  return parseReviewsPage(data);
}

export async function submitReview(businessId: string, rating: number, comment: string): Promise<ReviewSubmitAnswer> {
  const { data, error } = await supabase.rpc('review_submit', {
    p_business_id: businessId,
    p_rating: rating,
    p_comment: cleanReviewComment(comment),
  });
  if (error) throw error;
  return parseSubmitAnswer(data);
}

export async function deleteReview(businessId: string): Promise<ReviewDeleteAnswer> {
  const { data, error } = await supabase.rpc('review_delete', { p_business_id: businessId });
  if (error) throw error;
  return parseDeleteAnswer(data);
}

/**
 * After the viewer writes or removes a review, what shows this specialist's rating on this device
 * reads again: the tab and the two directories. The profile header is the Worker's cached profile
 * view (5 minutes at the edge), so it is patched from the tab's fresh summary instead (onSummary in
 * SpecialistReviews) — refetching it would only bring the stale copy back.
 */
export async function invalidateSpecialistReviews(queryClient: QueryClient, viewerId: string, businessId: string): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.business.reviews(viewerId, businessId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.catalog.specialists() }),
    queryClient.invalidateQueries({ queryKey: queryKeys.catalog.services() }),
  ]);
}
