import { useEffect, useRef, useState } from 'react';
import { CalendarCheck2, LogIn, Star } from 'lucide-react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Avatar } from '../Avatar';
import { Modal } from '../ui/Modal';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { UiEmptyState } from '../ui/Surface';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { localeTag } from '../../lib/i18n/language';
import { queryKeys } from '../../lib/queryKeys';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { INFINITE_QUERY_MAX_PAGES } from '../../lib/queryPolicy';
import { codePointLength } from '../../lib/textSecurity';
import {
  REVIEW_COMMENT_MAX, REVIEW_GENERIC_ERROR_KEY, REVIEW_REFUSAL_KEYS, cleanReviewComment, deleteReview,
  fetchSpecialistReviews, invalidateSpecialistReviews, reviewDraftProblem, submitReview,
  type ReviewCursor, type ReviewRefusal, type ReviewSummary, type ReviewViewer, type SpecialistReview,
} from '../../lib/specialistReviews';
import './specialistReviews.css';

/**
 * The "Avaliações" tab of a specialist's profile. Only a customer whose confirmed session has come may
 * review (the database decides — migration 20261024140000); every member reads. One card says what
 * the score is made of and who may write it; the reviews are rows of a second card, each with the
 * month of the session behind it.
 */

const STARS = [1, 2, 3, 4, 5] as const;
const RATING_LABEL_KEYS = ['reviewsRating1', 'reviewsRating2', 'reviewsRating3', 'reviewsRating4', 'reviewsRating5'];

function Stars({ value, label }: { value: number; label: string }) {
  return (
    <span className="review-stars" role="img" aria-label={label}>
      {STARS.map((star) => (
        <Star key={star} aria-hidden="true" className={star <= Math.round(value) ? 'review-star-on' : 'review-star-off'} />
      ))}
    </span>
  );
}

function fill(template: string, values: Record<string, string>): string {
  return Object.entries(values).reduce((text, [key, value]) => text.split(`{${key}}`).join(value), template);
}

export function SpecialistReviews({ businessId, isOwner, specialistName, viewerId, onSignIn, onBrowseServices, onSummary }: {
  businessId: string;
  isOwner: boolean;
  specialistName: string;
  viewerId: string | null;
  onSignIn: () => void;
  /** Opens the specialist's services: the way to a session that lets one review. */
  onBrowseServices: () => void;
  /** The fresh summary, so the profile header never shows an older score than the tab. */
  onSummary?: (summary: ReviewSummary) => void;
}) {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const locale = localeTag(language);
  const [composing, setComposing] = useState(false);
  const [removing, setRemoving] = useState(false);

  const reviews = useInfiniteQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.business.reviews(viewerId, businessId),
    queryFn: ({ pageParam }) => fetchSpecialistReviews(businessId, pageParam),
    initialPageParam: null as ReviewCursor | null,
    getNextPageParam: (last, pages) => (last && last.next && pages.length < INFINITE_QUERY_MAX_PAGES.reviews ? last.next : undefined),
    maxPages: INFINITE_QUERY_MAX_PAGES.reviews,
    enabled: viewerId !== null,
  });

  const first = reviews.data?.pages[0] ?? null;
  const summary = first?.summary ?? null;
  useEffect(() => {
    if (summary && onSummary) onSummary(summary);
  }, [summary, onSummary]);

  const remove = useMutation({
    mutationFn: () => deleteReview(businessId),
    onSuccess: async (answer) => {
      setRemoving(false);
      if ('refusal' in answer) { addToast(t(answer.refusal.key), 'error'); return; }
      setComposing(false);
      addToast(t('reviewsRemoved'), 'success');
      await invalidateSpecialistReviews(queryClient, viewerId ?? '', businessId);
    },
    onError: () => { setRemoving(false); addToast(t(REVIEW_GENERIC_ERROR_KEY), 'error'); },
  });

  if (viewerId === null) {
    return (
      <UiEmptyState
        className="ui-card--flush ui-liquid"
        icon={<LogIn size={26} />}
        title={t('signInToSeeProfileContent') || 'Inicia sessão para ver este conteúdo.'}
        action={<button type="button" onClick={onSignIn} className="ui-pill ui-pill--primary ui-pill--keep-label">{t('signIn') || 'Entrar'}</button>}
      />
    );
  }
  if (reviews.isPending) return <p className="ui-row-desc">{t('loading')}</p>;
  // A failed read never shows the last answer: it would offer "Avaliar" on a stale verdict.
  if (reviews.isError) return <p role="alert" className="text-error text-sm">{t(REVIEW_GENERIC_ERROR_KEY)}</p>;
  if (!first || !summary) return <p className="ui-row-desc">{t('reviewsErrUnavailable')}</p>;

  const viewer = first.viewer;
  const items = reviews.data.pages.flatMap((page) => (page ? page.items : []));
  const formatDay = (iso: string) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
  const formatMonth = (month: string) => new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${month}-01T00:00:00Z`));
  const average = summary.average === null ? null : new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(summary.average);
  const peak = Math.max(1, ...summary.distribution);
  const countLabel = fill(t(summary.count === 1 ? 'reviewsCountOne' : 'reviewsCountMany'), { count: String(summary.count) });

  return (
    <div className="contact-profile-tab-cards">
      <section className="ui-card ui-liquid review-record" aria-label={t('reviewsLabel')}>
        {summary.count > 0 ? (
          <div className="review-score">
            <div className="review-score-figure">
              <span className="review-score-number">{average}</span>
              <Stars value={summary.average ?? 0} label={fill(t('reviewsOutOfFive'), { value: average ?? '' })} />
              <span className="review-score-count">{countLabel}</span>
            </div>
            <ol className="review-bars" aria-label={t('reviewsDistribution')}>
              {[5, 4, 3, 2, 1].map((star) => {
                const n = summary.distribution[star - 1];
                return (
                  <li key={star} className="review-bar-row" aria-label={fill(t('reviewsBarLabel'), { stars: String(star), count: String(n) })}>
                    <span className="review-bar-star" aria-hidden="true">{star}</span>
                    <span className="review-bar-track" aria-hidden="true"><span className="review-bar-fill" style={{ width: `${(n / peak) * 100}%` }} /></span>
                    <span className="review-bar-count" aria-hidden="true">{n}</span>
                  </li>
                );
              })}
            </ol>
          </div>
        ) : (
          <div className="review-empty">
            <p className="review-empty-title">{t('reviewsEmptyTitle')}</p>
          </div>
        )}
        <p className="review-rule">
          <CalendarCheck2 aria-hidden="true" />
          <span>{fill(t('reviewsRule'), { name: specialistName })}</span>
        </p>
        <ViewerBlock
          viewer={viewer}
          isOwner={isOwner}
          specialistName={specialistName}
          formatDay={formatDay}
          onCompose={() => setComposing(true)}
          onBrowseServices={onBrowseServices}
        />
      </section>

      {items.length > 0 && (
        <section className="ui-card ui-liquid review-list">
          {items.map((review) => (
            <article key={review.id} className="review-item">
              <div className="review-item-head">
                <span className="ui-row-thumb ui-row-thumb--round review-item-avatar">
                  <Avatar src={review.author.avatarUrl} userId={review.author.id} className="w-full h-full" />
                </span>
                <div className="min-w-0">
                  <p className="review-item-name">{review.author.name || t('user')}</p>
                  <p className="review-item-proof">
                    <CalendarCheck2 aria-hidden="true" />
                    {fill(t('reviewsSessionIn'), { month: formatMonth(review.sessionMonth) })}
                  </p>
                </div>
                <Stars value={review.rating} label={fill(t('reviewsOutOfFive'), { value: String(review.rating) })} />
              </div>
              <p className="review-item-comment">{review.comment}</p>
              <p className="review-item-date">
                {formatDay(review.createdAt)}{review.editedAt ? ` — ${t('reviewsEdited')}` : ''}
              </p>
            </article>
          ))}
          {reviews.hasNextPage && (
            <div className="review-more">
              <button type="button" className="ui-pill ui-pill--keep-label" disabled={reviews.isFetchingNextPage} onClick={() => void reviews.fetchNextPage()}>
                {reviews.isFetchingNextPage ? t('loading') : t('reviewsMore')}
              </button>
            </div>
          )}
        </section>
      )}

      {composing && viewer && (
        <ReviewComposer
          businessId={businessId}
          viewerId={viewerId}
          viewer={viewer}
          specialistName={specialistName}
          formatDay={formatDay}
          onClose={() => setComposing(false)}
          onRemove={() => setRemoving(true)}
        />
      )}
      <ConfirmDialog
        open={removing}
        title={t('reviewsRemoveTitle')}
        message={t('reviewsRemoveMessage')}
        confirmLabel={t('reviewsRemove')}
        destructive
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setRemoving(false)}
      />
    </div>
  );
}

function ViewerBlock({ viewer, isOwner, specialistName, formatDay, onCompose, onBrowseServices }: {
  viewer: ReviewViewer | null;
  isOwner: boolean;
  specialistName: string;
  formatDay: (iso: string) => string;
  onCompose: () => void;
  onBrowseServices: () => void;
}) {
  const { t } = useLanguage();
  if (!viewer || isOwner || viewer.state === 'own_profile') {
    return <p className="review-turn review-turn--quiet">{t('reviewsOwnerNote')}</p>;
  }
  if (viewer.state === 'reviewed' && viewer.review) {
    return (
      <div className="review-turn">
        <p>{t('reviewsYours')}</p>
        <button type="button" className="ui-pill ui-pill--keep-label" onClick={onCompose}>{t('reviewsEdit')}</button>
      </div>
    );
  }
  if (viewer.state === 'eligible') {
    return (
      <div className="review-turn">
        <p>{fill(t('reviewsEligible'), { date: formatDay(viewer.sessionAt ?? '') })}</p>
        <button type="button" className="ui-pill ui-pill--primary ui-pill--keep-label" onClick={onCompose}>
          <Star size={16} aria-hidden="true" /> {t('reviewsWrite')}
        </button>
      </div>
    );
  }
  if (viewer.state === 'session_pending') {
    return <p className="review-turn review-turn--quiet">{fill(t('reviewsPending'), { date: formatDay(viewer.availableAt ?? '') })}</p>;
  }
  return (
    <div className="review-turn">
      <p>{fill(t('reviewsBookingRequired'), { name: specialistName })}</p>
      <button type="button" className="ui-pill ui-pill--keep-label" onClick={onBrowseServices}>{t('reviewsSeeServices')}</button>
    </div>
  );
}

function ReviewComposer({ businessId, viewerId, viewer, specialistName, formatDay, onClose, onRemove }: {
  businessId: string;
  viewerId: string;
  viewer: ReviewViewer;
  specialistName: string;
  formatDay: (iso: string) => string;
  onClose: () => void;
  onRemove: () => void;
}) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const own: SpecialistReview | null = viewer.review;
  const [rating, setRating] = useState<number | null>(own ? own.rating : null);
  const [comment, setComment] = useState(own ? own.comment : '');
  const [problem, setProblem] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<ReviewRefusal | null>(null);
  const radios = useRef<Array<HTMLButtonElement | null>>([]);

  const save = useMutation({
    mutationFn: () => submitReview(businessId, rating ?? 0, comment),
    onSuccess: async (answer) => {
      if ('refusal' in answer) { setRefusal(answer.refusal); return; }
      addToast(t(own ? 'reviewsUpdated' : 'reviewsPublished'), 'success');
      onClose();
      await invalidateSpecialistReviews(queryClient, viewerId, businessId);
    },
    onError: () => setRefusal({ key: REVIEW_GENERIC_ERROR_KEY, availableAt: null }),
  });

  const send = (event: React.FormEvent) => {
    event.preventDefault();
    const found = reviewDraftProblem(rating, comment);
    setRefusal(null);
    if (found) { setProblem(REVIEW_REFUSAL_KEYS[found]); return; }
    setProblem(null);
    save.mutate();
  };

  const move = (event: React.KeyboardEvent, star: number) => {
    const next = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? Math.min(5, star + 1)
      : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? Math.max(1, star - 1) : null;
    if (next === null) return;
    event.preventDefault();
    setRating(next);
    radios.current[next - 1]?.focus();
  };

  const length = codePointLength(cleanReviewComment(comment));
  const error = problem ? t(problem) : refusal ? fill(t(refusal.key), { date: refusal.availableAt ? formatDay(refusal.availableAt) : '' }) : null;

  return (
    <Modal title={fill(t('reviewsDialogTitle'), { name: specialistName })} onClose={onClose}>
      <form onSubmit={send} className="review-form">
        {viewer.sessionAt && (
          <p className="review-form-session">
            <CalendarCheck2 aria-hidden="true" />
            {fill(t('reviewsDialogSession'), { date: formatDay(viewer.sessionAt) })}
            {viewer.serviceTitle ? ` — ${viewer.serviceTitle}` : ''}
          </p>
        )}
        <div>
          <p className="ui-field-label" id="review-rating-label">{t('reviewsRatingLabel')}</p>
          <div className="review-rating" role="radiogroup" aria-labelledby="review-rating-label">
            {STARS.map((star) => (
              <button
                key={star}
                ref={(node) => { radios.current[star - 1] = node; }}
                type="button"
                role="radio"
                aria-checked={rating === star}
                aria-label={t(RATING_LABEL_KEYS[star - 1])}
                tabIndex={(rating ?? 1) === star ? 0 : -1}
                onClick={() => { setRating(star); setProblem(null); }}
                onKeyDown={(event) => move(event, star)}
                className="review-rating-star"
              >
                <Star aria-hidden="true" className={rating !== null && star <= rating ? 'review-star-on' : 'review-star-off'} />
              </button>
            ))}
            <span className="review-rating-word" aria-hidden="true">{rating ? t(RATING_LABEL_KEYS[rating - 1]) : ''}</span>
          </div>
        </div>
        <label className="review-field">
          <span className="ui-field-label">{t('reviewsCommentLabel')}</span>
          <textarea
            className="ui-input"
            value={comment}
            rows={5}
            maxLength={REVIEW_COMMENT_MAX}
            data-text-limit={REVIEW_COMMENT_MAX}
            placeholder={t('reviewsCommentPlaceholder')}
            aria-invalid={problem === REVIEW_REFUSAL_KEYS.review_comment_length || undefined}
            onChange={(event) => { setComment(event.target.value); setProblem(null); setRefusal(null); }}
          />
        </label>
        <p className="review-form-hint">
          <span>{t('reviewsCommentHint')}</span>
          <span className="tabular-nums" aria-live="polite">{length}/{REVIEW_COMMENT_MAX}</span>
        </p>
        {error && <p role="alert" className="text-sm font-semibold text-error">{error}</p>}
        <div className="review-form-actions">
          {own && (
            <button type="button" className="ui-pill ui-pill--keep-label review-form-remove" onClick={onRemove} disabled={save.isPending}>
              {t('reviewsRemove')}
            </button>
          )}
          <button type="button" className="ui-pill ui-pill--keep-label" onClick={onClose} disabled={save.isPending}>{t('cancel')}</button>
          <button type="submit" className="ui-pill ui-pill--primary ui-pill--keep-label" disabled={save.isPending}>
            {save.isPending ? t('loading') : t(own ? 'reviewsSave' : 'reviewsPublish')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
