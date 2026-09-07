/**
 * Poll model for content posts and stories ("Sondagem").
 *
 * A poll is a standalone row in `polls` (+ `poll_options`) attached to exactly one
 * post or one story. Unlike slides, it is never derived from legacy content — every
 * poll comes from `create_poll` and is read back through the `poll` embed added
 * wherever `POST_SLIDES_SELECT`/`post.slides` already appears.
 */

export const MIN_POLL_OPTIONS = 2;
export const MAX_POLL_OPTIONS = 10;
export const POLL_QUESTION_MAX_LENGTH = 300;
export const POLL_OPTION_MAX_LENGTH = 200;
export const POLL_MAX_EXPIRY_DAYS = 365;
/** Display-only mirror of the DB's authoritative `delete_at = expires_at + 3 months`. */
export const POLL_DELETE_AFTER_EXPIRY_MONTHS = 3;
/** Keeps a picked expiry from landing in the past by the time the request reaches the server. */
export const POLL_MIN_EXPIRY_LEAD_MINUTES = 5;

export interface PollDraft {
  question: string;
  /** Always length >= MIN_POLL_OPTIONS while editing; blank entries are dropped on submit. */
  options: string[];
  allowMultiple: boolean;
  /** Value of a `datetime-local` input, or null while unset. */
  expiresAt: string | null;
}

export function createEmptyPollDraft(): PollDraft {
  return { question: '', options: ['', ''], allowMultiple: false, expiresAt: null };
}

/** `expiresAt + 3 months`, mirrored client-side purely so the composer can show the
 *  resulting deletion date live as the creator picks the expiry. The DB recomputes
 *  and stores the authoritative value independently inside `create_poll`. */
export function computePollDeleteAt(expiresAt: string | null): Date | null {
  if (!expiresAt) return null;
  const date = new Date(expiresAt);
  if (Number.isNaN(date.getTime())) return null;
  date.setMonth(date.getMonth() + POLL_DELETE_AFTER_EXPIRY_MONTHS);
  return date;
}

export function pollDraftOptions(draft: PollDraft): string[] {
  return draft.options.map((o) => o.trim()).filter(Boolean);
}

export function isPollDraftValid(draft: PollDraft): boolean {
  const question = draft.question.trim();
  if (!question || question.length > POLL_QUESTION_MAX_LENGTH) return false;

  const options = pollDraftOptions(draft);
  if (options.length < MIN_POLL_OPTIONS || options.length > MAX_POLL_OPTIONS) return false;
  if (options.some((o) => o.length > POLL_OPTION_MAX_LENGTH)) return false;

  if (!draft.expiresAt) return false;
  const expiry = new Date(draft.expiresAt).getTime();
  if (Number.isNaN(expiry)) return false;
  if (expiry <= Date.now() + POLL_MIN_EXPIRY_LEAD_MINUTES * 60_000) return false;
  if (expiry > Date.now() + POLL_MAX_EXPIRY_DAYS * 86_400_000) return false;

  return true;
}

/** Shapes a draft for the `create_poll` RPC's params (minus p_post_id/p_story_id,
 *  which the caller supplies depending on whether this is a post or a story poll).
 *  Callers must check `isPollDraftValid(draft)` first — it guarantees `expiresAt`
 *  is set, which is what lets this return a plain `string` rather than `string | null`. */
export function toCreatePollParams(draft: PollDraft) {
  return {
    p_question: draft.question.trim(),
    p_options: pollDraftOptions(draft),
    p_allow_multiple: draft.allowMultiple,
    p_expires_at: new Date(draft.expiresAt as string).toISOString(),
  };
}

/** The columns any query must select for a post/story to render its poll — the
 *  poll equivalent of POST_SLIDES_SELECT. Aggregate vote counts only; individual
 *  voter identity is never exposed here (see get_poll_results). */
export const POLL_SELECT =
  'poll:polls(id, question, allow_multiple, expires_at, delete_at, creator_id, ' +
  'options:poll_options(id, position, label, votes_count))';

export interface PollOptionRow {
  id: string;
  position: number;
  label: string;
  votes_count: number;
}

/** Row shape as selected via POLL_SELECT (snake_case, as Supabase returns it). */
export interface PollRow {
  id: string;
  question: string;
  allow_multiple: boolean;
  expires_at: string;
  delete_at?: string | null;
  creator_id: string;
  options: PollOptionRow[] | null;
}

export interface PollOption {
  id: string;
  position: number;
  label: string;
  votesCount: number;
  percentage: number;
}

export interface Poll {
  id: string;
  question: string;
  allowMultiple: boolean;
  expiresAt: string;
  creatorId: string;
  closed: boolean;
  totalVotes: number;
  options: PollOption[];
}

/**
 * Whole-number percentages that always sum to exactly 100 (when there is at least
 * one vote) — the largest-remainder method. Rounding each option's share
 * independently (`Math.round`) is what let three options tied at 1 vote each
 * render as 33/33/33, summing to 99 instead of 100: every fractional remainder
 * gets silently dropped. This instead floors every share, then hands the leftover
 * points (100 minus the sum of the floors — always a small integer, one per
 * option that lost the most to flooring) to the options with the largest
 * remainders, so the values shown always add up to the total they describe.
 */
function allocatePercentages(counts: number[]): number[] {
  const total = counts.reduce((sum, c) => sum + c, 0);
  if (total === 0) return counts.map(() => 0);

  const shares = counts.map((c) => (c / total) * 100);
  const floors = shares.map((s) => Math.floor(s));
  const remainders = shares.map((s, i) => ({ index: i, remainder: s - floors[i] }));
  let leftover = 100 - floors.reduce((sum, f) => sum + f, 0);

  remainders.sort((a, b) => b.remainder - a.remainder);
  const result = [...floors];
  for (let i = 0; i < remainders.length && leftover > 0; i++, leftover--) {
    result[remainders[i].index] += 1;
  }
  return result;
}

/**
 * Row (however it was embedded) -> view model, deriving `closed` and per-option
 * `percentage` at read time — same "derive, don't store" spirit as resolvePostSlides.
 *
 * `polls.post_id`/`polls.story_id` are only PARTIAL unique indexes (`where ... is
 * not null`), not full unique CONSTRAINTS — Postgres has no partial-unique
 * constraint form, only a partial unique index. PostgREST's to-one relationship
 * detection isn't guaranteed to pick that up, so a `poll:polls(...)` embed can
 * come back as either a single object or a one-element array depending on how it
 * was inferred; this accepts both rather than assuming one.
 */
export function mapPollRow(row: PollRow | PollRow[] | null | undefined): Poll | null {
  const single = Array.isArray(row) ? row[0] : row;
  if (!single) return null;
  const options = [...(single.options || [])].sort((a, b) => a.position - b.position);
  const totalVotes = options.reduce((sum, o) => sum + o.votes_count, 0);
  const percentages = allocatePercentages(options.map((o) => o.votes_count));
  return {
    id: single.id,
    question: single.question,
    allowMultiple: single.allow_multiple,
    expiresAt: single.expires_at,
    creatorId: single.creator_id,
    closed: new Date(single.expires_at).getTime() < Date.now(),
    totalVotes,
    options: options.map((o, i) => ({
      id: o.id,
      position: o.position,
      label: o.label,
      votesCount: o.votes_count,
      percentage: percentages[i],
    })),
  };
}

export interface PollResultVoter {
  id: string;
  fullName: string | null;
  avatarUrl: string | null;
  votedAt: string;
}

export interface PollResultOption {
  id: string;
  position: number;
  label: string;
  votesCount: number;
  percentage: number;
  voters: PollResultVoter[];
}

/** Shape returned by the `get_poll_results` RPC — creator/admin only. */
export interface PollResults {
  question: string;
  allowMultiple: boolean;
  expiresAt: string;
  deleteAt: string;
  closed: boolean;
  totalVotes: number;
  options: PollResultOption[];
}
