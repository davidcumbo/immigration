import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../lib/AuthContext';
import { useLanguage } from '../../../lib/LanguageContext';
import { useToast } from '../../../lib/ToastContext';
import { fillCopy } from '../../../lib/bookingTime';
import { confirmBookingCompletion } from '../../../lib/serviceBookingPayments';
import {
  invalidateSpecialistReviews,
  reviewDraftProblem,
  REVIEW_REFUSAL_KEYS,
  REVIEW_GENERIC_ERROR_KEY,
  submitReview,
  type ReviewRefusal,
} from '../../../lib/specialistReviews';
import { invalidateScheduling } from '../../../lib/bookings';
import {
  REPORT_MAX_LENGTH,
  REPORT_MIN_LENGTH,
  sendSupportReport,
} from '../../settings/ReportProblem';
import { normalizeUserText } from '../../../lib/textSecurity';
import { Modal } from '../../ui/Modal';

/**
 * After a paid mentoring window ends: confirm the session and review the specialist,
 * or acknowledge specialist no-show (95% refund path) with rating and optional support report.
 */
export function MentoringSessionCloseModal({
  bookingId,
  businessId,
  presenceOk,
  onDone,
}: {
  bookingId: string;
  businessId: string;
  presenceOk: boolean;
  onDone: () => void;
}) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<ReviewRefusal | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportText, setReportText] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [reportSent, setReportSent] = useState(false);

  const finishReview = async (): Promise<boolean> => {
    const draftIssue = reviewDraftProblem(rating, comment);
    if (draftIssue) {
      setRefusal({ key: REVIEW_REFUSAL_KEYS[draftIssue], availableAt: null });
      return false;
    }
    if (!businessId) return true;
    const answer = await submitReview(businessId, rating, comment);
    if ('refusal' in answer) {
      setRefusal(answer.refusal);
      return false;
    }
    if (user?.id) await invalidateSpecialistReviews(queryClient, user.id, businessId);
    return true;
  };

  const confirmPresenceOk = async () => {
    setBusy(true);
    setError(null);
    setRefusal(null);
    try {
      if (!(await finishReview())) return;
      await confirmBookingCompletion(bookingId);
      if (user?.id) await invalidateScheduling(queryClient, user.id);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('mentoringSessionConfirmFailed'));
    } finally {
      setBusy(false);
    }
  };

  const finishNoShow = async () => {
    setBusy(true);
    setError(null);
    setRefusal(null);
    try {
      if (!(await finishReview())) return;
      onDone();
    } catch {
      setRefusal({ key: REVIEW_GENERIC_ERROR_KEY, availableAt: null });
    } finally {
      setBusy(false);
    }
  };

  const sendReport = async () => {
    const description = normalizeUserText(reportText, REPORT_MAX_LENGTH);
    if (description.length < REPORT_MIN_LENGTH) {
      addToast(t('reviewsErrLength'), 'error');
      return;
    }
    setReportBusy(true);
    try {
      await sendSupportReport({
        categoryLabel: t('reportCategoryPayments'),
        description,
        language,
        extraLine: fillCopy(t('mentoringSessionReportBooking'), { id: bookingId }),
      });
      setReportSent(true);
      addToast(t('reportSentTitle'), 'success');
    } catch {
      addToast(t('reportFailed'), 'error');
    } finally {
      setReportBusy(false);
    }
  };

  const reviewError = refusal ? t(refusal.key) : null;

  return (
    <Modal title={t('mentoringSessionTitle')} onClose={onDone}>
      <div className="space-y-4 text-sm">
        {presenceOk ? (
          <>
            <p className="font-semibold text-foreground">{t('mentoringSessionConfirmLead')}</p>
            <ReviewFields
              rating={rating}
              comment={comment}
              onRating={setRating}
              onComment={setComment}
              t={t}
            />
            {(error || reviewError) && <p role="alert" className="text-error">{error ?? reviewError}</p>}
            <button
              type="button"
              className="ui-pill ui-pill--primary ui-pill--keep-label"
              disabled={busy}
              onClick={() => void confirmPresenceOk()}
            >
              {t('mentoringSessionConfirmButton')}
            </button>
          </>
        ) : (
          <>
            <p className="font-semibold text-error">{t('mentoringSessionNoShowLead')}</p>
            <p className="text-muted-foreground">{t('mentoringSessionNoShowBody')}</p>
            <ReviewFields
              rating={rating}
              comment={comment}
              onRating={setRating}
              onComment={setComment}
              t={t}
            />
            {reviewError && <p role="alert" className="text-error">{reviewError}</p>}
            <button
              type="button"
              className="ui-pill ui-pill--primary ui-pill--keep-label"
              disabled={busy}
              onClick={() => void finishNoShow()}
            >
              {t('mentoringSessionNoShowDone')}
            </button>
            {!reportOpen && !reportSent && (
              <button type="button" className="ui-pill ui-pill--keep-label" onClick={() => setReportOpen(true)}>
                {t('mentoringSessionReportButton')}
              </button>
            )}
            {reportOpen && !reportSent && (
              <div className="space-y-2 rounded-lg border border-border bg-surface-2 p-3">
                <p className="font-semibold text-foreground">{t('mentoringSessionReportTitle')}</p>
                <textarea
                  className="settings-textarea min-h-[88px] w-full"
                  value={reportText}
                  onChange={(e) => setReportText(e.target.value)}
                  placeholder={t('reportDescriptionPlaceholder')}
                  maxLength={REPORT_MAX_LENGTH}
                  disabled={reportBusy}
                />
                <button
                  type="button"
                  className="ui-pill ui-pill--keep-label"
                  disabled={reportBusy}
                  onClick={() => void sendReport()}
                >
                  {t('reportSend')}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

function ReviewFields({
  rating,
  comment,
  onRating,
  onComment,
  t,
}: {
  rating: number;
  comment: string;
  onRating: (n: number) => void;
  onComment: (text: string) => void;
  t: (key: string) => string;
}) {
  return (
    <>
      <label className="block space-y-1">
        <span className="text-muted-foreground">{t('reviewsRatingLabel')}</span>
        <select className="ui-input w-full" value={rating} onChange={(e) => onRating(Number(e.target.value))}>
          {[5, 4, 3, 2, 1].map((n) => (
            <option key={n} value={n}>{n}</option>
          ))}
        </select>
      </label>
      <label className="block space-y-1">
        <span className="text-muted-foreground">{t('reviewsCommentLabel')}</span>
        <textarea
          className="ui-input min-h-[72px] w-full"
          value={comment}
          onChange={(e) => onComment(e.target.value)}
          placeholder={t('mentoringSessionReviewPlaceholder')}
          maxLength={1000}
        />
      </label>
    </>
  );
}