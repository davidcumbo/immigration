import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence } from 'motion/react';
import { Check, ChevronRight, MessageCircle, Users } from 'lucide-react';
import { Session } from '@supabase/supabase-js';
import { Avatar } from './Avatar';
import { CommentSection } from './CommentSection';
import { PageHeader } from './ui/PageHeader';
import { cn, formatRelativeTime } from '../lib/utils';
import { isBlankHtml } from '../lib/postSlides';
import { sanitizeHtmlWithPublicIds } from '../lib/sanitize';
import { useLanguage } from '../lib/LanguageContext';
import { formatCount } from '../lib/formatCount';
import { useToast } from '../lib/ToastContext';
import { useMyPollVote, useVotePoll } from '../lib/pollMutations';
import type { PostProps } from './PostCard';
import './ui/listRows.css';
import '../pages/contentPages.css';

// PollResultsModal is opened by very few visitors (only the poll's own
// creator) — same lazy pattern PostCard uses for its own rarely-opened modals.
const PollResultsModal = React.lazy(() => import('./PollResultsModal').then(m => ({ default: m.PollResultsModal })));

interface PollDetailViewProps {
  post: PostProps;
  session: Session | null;
}

/**
 * The poll permalink (/post/:id when the post has a poll), laid out as Settings is (the owner, 2026-11-01): the
 * question, the options as rows (to vote on, or the results), the description, the votes and when it closes,
 * then the rows that open the comments and — for the poll's own creator — who voted.
 */
export function PollDetailView({ post, session }: PollDetailViewProps) {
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
    <div className="ui-shell settings-shell pb-28">
      {/* The same bar /profile/edit draws, and the same one PostPage gives a non-poll
          permalink. No top padding on the wrapper: the bar owns the space above it. */}
      <PageHeader showOnMobile backTo="/" title={t('poll') || 'Sondagem'} />

      <div className="ui-list-page content-page">
        <section className="ui-card">
          <div className="ui-list-row">
            <span className="settings-avatar"><Avatar src={post.author.avatar} userId={post.author.id} className="h-full w-full" /></span>
            <span className="ui-list-main">
              {/* The bar above carries the page's only h1, as on the reference; the question
                  is this poll's content, so it is the card's heading, not the page's. */}
              <h2 className="content-article-title">{poll.question}</h2>
              <span className="ui-list-desc">{post.author.name} · {formatRelativeTime(post.timestamp, language)}</span>
            </span>
          </div>
        </section>

        <section aria-labelledby="poll-options-heading">
          <h2 id="poll-options-heading" className="ui-list-heading">
            {t('pollOptionsLabel') || 'Opções'}
          </h2>
          <div className="ui-card">
            {poll.options.map((option) => {
              const isMine = selected.includes(option.id);
              if (showResults) {
                return (
                  <div key={option.id} className="ui-list-row content-poll-row">
                    <span className="content-poll-fill" style={{ width: `${option.percentage}%` }} aria-hidden="true" />
                    <span className="ui-list-main">
                      <span className="ui-list-title flex items-center gap-2">
                        {(myOptionIds || []).includes(option.id) && <Check size={16} className="shrink-0 text-accent" aria-hidden="true" />}
                        <span className="min-w-0">{option.label}</span>
                      </span>
                    </span>
                    <span className="ui-list-value ui-list-value--quiet">
                      {formatCount(option.votesCount, language)} &middot; {option.percentage}%
                    </span>
                  </div>
                );
              }
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => toggleOption(option.id)}
                  aria-pressed={isMine}
                  className="ui-list-row"
                >
                  <span className={cn('content-poll-mark', poll.allowMultiple && 'content-poll-mark--square', isMine && 'content-poll-mark--on')} aria-hidden="true">
                    {isMine && <Check size={13} strokeWidth={3} />}
                  </span>
                  <span className="ui-list-main ui-list-title">{option.label}</span>
                </button>
              );
            })}
          </div>

          {!showResults && (
            <button
              type="button"
              disabled={selected.length === 0 || votePoll.isPending}
              onClick={submitVote}
              className="ui-pill ui-pill--primary ui-pill--keep-label mt-3.5 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {votePoll.isPending ? (t('posting') || '...') : (t('pollVote') || 'Votar')}
            </button>
          )}
        </section>

        {hasDescription && (
          <section aria-labelledby="poll-about-heading">
            <h2 id="poll-about-heading" className="ui-list-heading">{t('about') || 'Sobre'}</h2>
            <div className="ui-card ui-card--padded">
              <div
                className="prose dark:prose-invert max-w-none text-foreground"
                dangerouslySetInnerHTML={{ __html: processedContent }}
              />
            </div>
          </section>
        )}

        <section>
          <div className="ui-list-heading-row">
            <h2 className="ui-list-heading">{t('pollVotesLabel') || 'Votos'}</h2>
            <span className="ui-list-value">{poll.totalVotes}</span>
          </div>
          <div className="ui-card">
            <div className="ui-row">
              <div className="min-w-0">
                {poll.closed ? (
                  <p className="ui-row-title">{t('pollClosed') || 'Sondagem encerrada'}</p>
                ) : (
                  <>
                    <p className="ui-row-title">{t('pollExpiresOnLabel') || 'A sondagem encerra em'}</p>
                    <p className="ui-row-desc capitalize">{closesOnLabel}</p>
                  </>
                )}
              </div>
            </div>
            <div className="ui-row">
              <p className="ui-row-title">
                {poll.allowMultiple
                  ? (t('pollAllowMultiple') || 'Permite escolha múltipla')
                  : (t('pollSingleChoiceHint') || 'Escolha única')}
              </p>
            </div>
          </div>
        </section>

        <section>
          <nav className="ui-card" aria-label={t('poll') || 'Sondagem'}>
            <button type="button" onClick={() => setShowComments(true)} className="ui-list-row">
              <MessageCircle className="ui-list-icon" aria-hidden />
              <span className="ui-list-main ui-list-title">{t('comments') || 'Comentários'}</span>
              {commentsCount > 0 && <span className="ui-list-value ui-list-value--quiet">{formatCount(commentsCount, language)}</span>}
              <ChevronRight className="ui-list-chevron" aria-hidden="true" />
            </button>
            {isCreator && (
              <button type="button" onClick={() => setShowPollResults(true)} className="ui-list-row">
                <Users className="ui-list-icon" aria-hidden />
                <span className="ui-list-main ui-list-title">{t('pollSeeVotes') || 'Ver quem votou'}</span>
                <ChevronRight className="ui-list-chevron" aria-hidden="true" />
              </button>
            )}
          </nav>
        </section>
      </div>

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
