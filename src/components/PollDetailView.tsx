import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence } from 'motion/react';
import { BarChart3, Check, Clock, Lock, MessageCircle, Users } from 'lucide-react';
import { Session } from '@supabase/supabase-js';
import { Avatar } from './Avatar';
import { CommentSection } from './CommentSection';
import { PageHeader } from './ui/PageHeader';
import { cn, formatRelativeTime } from '../lib/utils';
import { isBlankHtml } from '../lib/postSlides';
import { sanitizeHtmlWithPublicIds } from '../lib/sanitize';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { useMyPollVote, useVotePoll } from '../lib/pollMutations';
import type { PostProps } from './PostCard';

// PollResultsModal is opened by very few visitors (only the poll's own
// creator) — same lazy pattern PostCard uses for its own rarely-opened modals.
const PollResultsModal = React.lazy(() => import('./PollResultsModal').then(m => ({ default: m.PollResultsModal })));

interface PollDetailViewProps {
  post: PostProps;
  session: Session | null;
}

/**
 * The poll permalink (/post/:id when the post has a poll) — styled like
 * EventDetailPage rather than the photo/slide/video PostCard: a header with
 * the question, a details article with the voting UI on the left and a
 * stats/actions sidebar on the right, comments reachable the same way every
 * other post already offers them (CommentSection's own overlay).
 */
export function PollDetailView({ post, session }: PollDetailViewProps) {
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const poll = post.poll!;

  const { data: myOptionIds } = useMyPollVote(poll.id, session?.user?.id);
  const votePoll = useVotePoll();
  const [selected, setSelected] = useState<string[]>([]);
  const [showComments, setShowComments] = useState(false);
  const [commentsCount, setCommentsCount] = useState(post.comments || 0);
  const [showPollResults, setShowPollResults] = useState(false);

  useEffect(() => {
    setSelected(myOptionIds || []);
  }, [(myOptionIds || []).join(',')]);

  const isCreator = !!session && poll.creatorId === session.user.id;
  const hasVoted = (myOptionIds || []).length > 0;
  const showResults = hasVoted || poll.closed;
  const hasDescription = !isBlankHtml(post.content);
  const processedContent = React.useMemo(
    () => (hasDescription ? sanitizeHtmlWithPublicIds(post.content) : ''),
    [hasDescription, post.content],
  );

  const toggleOption = (optionId: string) => {
    if (poll.allowMultiple) {
      setSelected((prev) => (prev.includes(optionId) ? prev.filter((id) => id !== optionId) : [...prev, optionId]));
    } else {
      setSelected([optionId]);
    }
  };

  const submitVote = () => {
    if (selected.length === 0) return;
    votePoll.mutate(
      { pollId: poll.id, postId: post.id, optionIds: selected },
      { onError: () => addToast(t('errorGeneric') || 'Ocorreu um erro. Tente novamente.', 'error') },
    );
  };

  const closesOnLabel = new Date(poll.expiresAt).toLocaleDateString(language, {
    weekday: 'long', day: '2-digit', month: 'long', year: 'numeric',
  });

  return (
    <div className="mx-auto max-w-5xl px-4 pb-28 sm:px-6">
      {/* The same bar /profile/edit draws, and the same one PostPage gives a non-poll
          permalink — a poll used to be the only post type with a bespoke text back link,
          which read as a different screen. No top padding on the wrapper: the bar owns
          the space above it. */}
      <PageHeader onBack={() => navigate(-1)} title={t('poll') || 'Sondagem'} />

      <article className="overflow-hidden rounded-sm border border-border bg-surface">
        <header className="border-b border-border p-5 sm:p-7">
          <div className="flex items-start justify-between gap-4 sm:gap-6">
            <div className="min-w-0">
              <span className="mb-4 inline-flex items-center gap-1.5 rounded-sm border border-accent/20 bg-accent/10 px-2.5 py-1 text-xs font-bold text-accent">
                <BarChart3 size={12} />
                {t('poll') || 'Sondagem'}
              </span>
              {/* The bar above carries the page's only h1, as on the reference; the question
                  is this poll's content, so it is the article's heading, not the page's. */}
              <h2 className="text-2xl font-bold leading-tight text-foreground sm:text-3xl">{poll.question}</h2>
              <div className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
                <div className="h-6 w-6 shrink-0 overflow-hidden rounded-full border border-border bg-surface-2">
                  <Avatar src={post.author.avatar} className="h-full w-full" />
                </div>
                <span className="font-semibold text-foreground">{post.author.name}</span>
                <span>&bull;</span>
                <span>{formatRelativeTime(post.timestamp, language)}</span>
              </div>
            </div>
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-sm border border-accent/20 bg-accent/10 sm:h-14 sm:w-14">
              <BarChart3 size={25} className="text-accent" />
            </div>
          </div>
        </header>

        <div className="grid lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="p-5 sm:p-7">
            <section aria-labelledby="poll-options-heading">
              <h2 id="poll-options-heading" className="mb-4 text-base font-bold text-foreground">
                {t('pollOptionsLabel') || 'Opções'}
              </h2>
              <div className="space-y-2">
                {poll.options.map((option) => {
                  const isMine = selected.includes(option.id);
                  if (showResults) {
                    return (
                      <div key={option.id} className="relative overflow-hidden rounded-sm border border-border bg-surface-2 p-4">
                        <div
                          className="absolute inset-y-0 left-0 bg-accent/15 transition-all"
                          style={{ width: `${option.percentage}%` }}
                        />
                        <div className="relative flex items-center justify-between gap-3 text-sm font-semibold text-foreground">
                          <span className="flex min-w-0 items-center gap-2">
                            {(myOptionIds || []).includes(option.id) && <Check size={15} className="shrink-0 text-accent" />}
                            <span className="truncate">{option.label}</span>
                          </span>
                          <span className="shrink-0 tabular-nums text-muted-foreground">
                            {option.votesCount} &middot; {option.percentage}%
                          </span>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => toggleOption(option.id)}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-sm border p-4 text-left text-sm font-semibold text-foreground transition-colors",
                        isMine ? "border-accent bg-accent/10" : "border-border bg-surface-2 hover:border-accent/40"
                      )}
                    >
                      <span
                        className={cn(
                          'flex h-4 w-4 shrink-0 items-center justify-center border',
                          poll.allowMultiple ? 'rounded-[3px]' : 'rounded-full',
                          isMine ? 'border-accent bg-accent text-accent-foreground' : 'border-muted-foreground'
                        )}
                      >
                        {isMine && <Check size={11} />}
                      </span>
                      <span className="truncate">{option.label}</span>
                    </button>
                  );
                })}
              </div>

              {!showResults && (
                <button
                  type="button"
                  disabled={selected.length === 0 || votePoll.isPending}
                  onClick={submitVote}
                  className="mt-4 flex h-11 items-center justify-center gap-2 rounded-sm bg-cta px-6 text-sm font-bold text-cta-foreground transition-colors hover:bg-[#1a8cd8] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {votePoll.isPending ? (t('posting') || '...') : (t('pollVote') || 'Votar')}
                </button>
              )}
            </section>

            {hasDescription && (
              <section className="mt-6 border-t border-border pt-6" aria-labelledby="poll-about-heading">
                <h2 id="poll-about-heading" className="mb-3 text-base font-bold text-foreground">{t('about') || 'Sobre'}</h2>
                <div
                  className="prose dark:prose-invert max-w-none text-sm leading-7 text-muted-foreground"
                  dangerouslySetInnerHTML={{ __html: processedContent }}
                />
              </section>
            )}
          </div>

          <aside className="border-t border-border bg-surface-2 p-5 sm:p-7 lg:border-l lg:border-t-0">
            <div className="rounded-sm border border-border bg-surface p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {t('pollVotesLabel') || 'Votos'}
                  </p>
                  <p className="mt-1 text-lg font-bold text-foreground">{poll.totalVotes}</p>
                </div>
                <div className="flex h-9 w-9 items-center justify-center rounded-sm bg-accent/10">
                  <Users size={18} className="text-accent" />
                </div>
              </div>
              <div className="mt-4 flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                {poll.closed ? (
                  <span className="flex items-center gap-1.5 text-danger">
                    <Lock size={13} />
                    {t('pollClosed') || 'Sondagem encerrada'}
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5 capitalize">
                    <Clock size={13} className="shrink-0 text-accent" />
                    {t('pollExpiresOnLabel') || 'A sondagem encerra em'}: {closesOnLabel}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-muted-foreground/80">
                {poll.allowMultiple
                  ? (t('pollAllowMultiple') || 'Permite escolha múltipla')
                  : (t('pollSingleChoiceHint') || 'Escolha única')}
              </p>
            </div>

            <div className="mt-4 space-y-2">
              <button
                type="button"
                onClick={() => setShowComments(true)}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-border bg-surface px-4 text-sm font-semibold text-foreground transition-colors hover:border-accent/40"
              >
                <MessageCircle size={16} />
                {t('comments') || 'Comentários'}{commentsCount > 0 ? ` (${commentsCount})` : ''}
              </button>

              {isCreator && (
                <button
                  type="button"
                  onClick={() => setShowPollResults(true)}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-border bg-surface px-4 text-sm font-semibold text-foreground transition-colors hover:border-accent/40"
                >
                  <Users size={16} />
                  {t('pollSeeVotes') || 'Ver quem votou'}
                </button>
              )}
            </div>
          </aside>
        </div>
      </article>

      {createPortal(
        <AnimatePresence>
          {showComments && (
            <CommentSection
              postId={post.id}
              session={session}
              onClose={() => setShowComments(false)}
              onCommentCountChange={(delta) => setCommentsCount((c) => Math.max(0, c + delta))}
            />
          )}
        </AnimatePresence>,
        document.body
      )}

      {showPollResults && (
        <React.Suspense fallback={null}>
          <PollResultsModal
            pollId={poll.id}
            viewerId={session?.user?.id}
            onClose={() => setShowPollResults(false)}
          />
        </React.Suspense>
      )}
    </div>
  );
}
