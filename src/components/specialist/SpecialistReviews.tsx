import React, { useState } from 'react';
import { Check, Loader2, LogIn, Star, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Avatar } from '../Avatar';
import { UiEmptyState, UiField } from '../ui/Surface';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { supabase } from '../../lib/supabase';
import { publicContentQueryOptions } from '../../lib/queryOptions';
import { cn } from '../../lib/utils';

/**
 * The reviews a specialist received, on the "Avaliações" tab of their profile: the average
 * at the top, each review a row of one card, and — for anyone but the specialist — the way to
 * leave one. Read only once the tab is open, and only by a member: the table is not open to a
 * visitor without a session, who is asked to sign in instead of being charged three 401s.
 *
 * The rating is what the reviews read say, never an invented figure: the number appears only
 * once there is a review to average. (The review itself is still written straight to the
 * table — a pre-existing debt, unchanged here.)
 */

/** The review columns the tab draws, and the reviewer as the `profiles` table has them — never the private view. */
const REVIEW_SELECT = 'id, rating, comment, created_at, user:profiles!reviews_user_id_fkey(full_name, avatar_url)';

const STARS = [1, 2, 3, 4, 5] as const;

function reviewsQueryKey(businessId: string) {
  return ['business', 'reviews', businessId] as const;
}

/** The average of the ratings given, to one decimal; null until there is one (a row may carry none). */
export function averageRating(ratings: ReadonlyArray<number | null>): number | null {
  const given = ratings.filter((rating): rating is number => typeof rating === 'number');
  if (given.length === 0) return null;
  return Math.round((given.reduce((sum, rating) => sum + rating, 0) / given.length) * 10) / 10;
}

function Stars({ value, size }: { value: number; size: number }) {
  return (
    <>
      {STARS.map((star) => (
        <Star key={star} size={size} className={star <= value ? 'fill-accent text-accent' : 'text-border'} />
      ))}
    </>
  );
}

export function SpecialistReviews({ businessId, isOwner, specialistName, viewerId, onSignIn }: {
  businessId: string;
  isOwner: boolean;
  /** The person's name, on the review dialog's title. */
  specialistName: string;
  viewerId: string | null;
  onSignIn: () => void;
}) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const [composing, setComposing] = useState(false);
  const [draft, setDraft] = useState({ rating: 5, comment: '' });
  const [submitting, setSubmitting] = useState(false);

  const reviews = useQuery({
    ...publicContentQueryOptions(),
    queryKey: reviewsQueryKey(businessId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('reviews')
        .select(REVIEW_SELECT)
        .eq('business_id', businessId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
    enabled: viewerId !== null,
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
  if (reviews.isPending) return <p className="ui-row-desc">{t('loading') || 'A carregar…'}</p>;
  if (reviews.isError) return <p role="alert" className="text-error text-sm">{t('errorGeneric') || 'Ocorreu um erro. Tente novamente.'}</p>;

  const rows = reviews.data;
  const average = averageRating(rows.map((review) => review.rating));

  const submit = async () => {
    const comment = draft.comment.trim();
    if (!comment || submitting) return;
    try {
      setSubmitting(true);
      const { error } = await supabase
        .from('reviews')
        .insert({ business_id: businessId, user_id: viewerId, rating: draft.rating, comment });
      if (error) throw error;
      setDraft({ rating: 5, comment: '' });
      setComposing(false);
      await queryClient.invalidateQueries({ queryKey: reviewsQueryKey(businessId) });
      addToast(t('reviewSubmitted') || 'Avaliação enviada com sucesso!', 'success');
    } catch (err) {
      console.error('Error submitting review:', err);
      addToast(t('errorSubmittingReview') || 'Erro ao enviar avaliação', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="ui-card ui-card--flush ui-card--padded ui-liquid text-center flex flex-col items-center">
        <div className="text-5xl font-semibold mb-4 text-foreground">{average ?? '—'}</div>
        <div className="flex justify-center gap-1.5 mb-4" aria-hidden="true">
          <Stars value={Math.round(average ?? 0)} size={24} />
        </div>
        <p className="text-sm text-muted-foreground font-semibold tracking-[0.2em] mb-8">
          {t('basedOnVerifiedReviews') || 'Baseado em avaliações verificadas'} ({rows.length})
        </p>
        {!isOwner && (
          <button type="button" onClick={() => setComposing(true)} className="ui-pill ui-pill--primary ui-pill--keep-label">
            <Star size={18} /> {t('evaluate') || 'Avaliar'}
          </button>
        )}
      </div>

      {/* The reference format: the reviews are rows of one card, not a card each. */}
      {rows.length > 0 ? (
        <section className="ui-card ui-card--flush ui-liquid">
          {rows.map((review) => (
            <div key={review.id} className="ui-row ui-row--media">
              <span className="ui-row-thumb ui-row-thumb--round">
                <Avatar src={review.user?.avatar_url} className="w-full h-full" />
              </span>
              <div className="min-w-0">
                <p className="ui-row-title truncate">{review.user?.full_name || t('user') || 'Utilizador'}</p>
                {review.created_at && <p className="ui-row-desc">{new Date(review.created_at).toLocaleDateString()}</p>}
                {review.comment && <p className="ui-row-title mt-1.5 whitespace-pre-line">{review.comment}</p>}
              </div>
              {typeof review.rating === 'number' && (
                <div className="flex gap-0.5" aria-label={`${review.rating}/5`}>
                  <Stars value={review.rating} size={14} />
                </div>
              )}
            </div>
          ))}
        </section>
      ) : (
        <p className="ui-row-desc text-center">{t('noReviews') || 'Ainda sem avaliações.'}</p>
      )}

      <AnimatePresence>
        {composing && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setComposing(false)}
              className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              role="dialog"
              aria-modal="true"
              className="ui-card ui-card--flush ui-liquid-dialog relative w-full max-w-lg"
            >
              <div className="p-4 border-b border-border flex items-center justify-between">
                <p className="ui-row-title">{t('evaluate') || 'Avaliar'} {specialistName}</p>
                <button type="button" onClick={() => setComposing(false)} aria-label={t('close') || 'Fechar'} className="ui-control">
                  <X size={20} />
                </button>
              </div>
              <div className="p-6 space-y-6">
                <UiField label={t('yourRating') || 'A tua avaliação'}>
                  <div className="flex gap-2" role="radiogroup" aria-label={t('yourRating') || 'A tua avaliação'}>
                    {STARS.map((star) => (
                      <button
                        key={star}
                        type="button"
                        role="radio"
                        aria-checked={draft.rating === star}
                        aria-label={`${star}/5`}
                        onClick={() => setDraft({ ...draft, rating: star })}
                        className="p-1 hover:scale-110 transition-transform"
                      >
                        <Star size={32} className={cn('transition-colors', star <= draft.rating ? 'fill-accent text-accent' : 'text-border')} />
                      </button>
                    ))}
                  </div>
                </UiField>
                <UiField label={t('yourComment') || 'O teu comentário'}>
                  <textarea
                    placeholder={t('reviewPlaceholder') || 'Escreve sobre a tua experiência…'}
                    className="w-full bg-surface-2 text-sm resize-none h-32 rounded-[14px] px-4 py-3 placeholder:text-muted-foreground outline-none transition-all text-foreground"
                    value={draft.comment}
                    onChange={(event) => setDraft({ ...draft, comment: event.target.value })}
                  />
                </UiField>
                <div className="ui-dialog-foot flex items-center justify-end gap-3 pt-4 border-t border-border">
                  <button type="button" onClick={() => setComposing(false)} className="ui-pill ui-pill--keep-label">
                    {t('cancel') || 'Cancelar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void submit()}
                    disabled={submitting || !draft.comment.trim()}
                    className="ui-pill ui-pill--primary ui-pill--keep-label disabled:opacity-50"
                  >
                    {submitting ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />}
                    {t('submit') || 'Enviar'}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
