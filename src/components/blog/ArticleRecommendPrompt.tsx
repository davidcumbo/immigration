/**
 * "Recomendas este conteúdo?" — Sim / Não on specialist articles (top and bottom).
 * Votes go through the Worker; companions of people who say Sim see more of that
 * specialist in their feeds (client ratings can restrict the boost).
 */

import { useEffect, useState } from 'react';
import { ThumbsDown, ThumbsUp } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useAuth } from '../../lib/AuthContext';
import { useToast } from '../../lib/ToastContext';
import {
  fetchArticleRecommend,
  setArticleRecommend,
  type ArticleRecommendState,
} from '../../lib/articleRecommend';
import { WorkerApiError } from '../../lib/socialApi';
import { cn } from '../../lib/utils';

export function ArticleRecommendPrompt({
  articleId,
  isNews,
  isAuthor,
  placement,
}: {
  articleId: string;
  isNews: boolean;
  isAuthor: boolean;
  placement: 'top' | 'bottom';
}) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const { addToast } = useToast();
  const [state, setState] = useState<ArticleRecommendState | null>(null);
  const [busy, setBusy] = useState(false);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    if (!user || isNews || isAuthor) return;
    let cancelled = false;
    void (async () => {
      try {
        const next = await fetchArticleRecommend(articleId);
        if (!cancelled) setState(next);
      } catch (error) {
        if (error instanceof WorkerApiError && (error.code === 'SERVER_ERROR' || error.status === 404)) {
          if (!cancelled) setUnavailable(true);
          return;
        }
        // Keep the prompt visible; the reader can still try Sim/Não.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [articleId, user, isNews, isAuthor]);

  if (isNews || isAuthor || unavailable) return null;

  const ask = async (recommend: boolean) => {
    if (!user) {
      addToast(t('articleRecommendSignIn') || 'Inicia sessão para recomendar.', 'error');
      return;
    }
    if (busy) return;
    setBusy(true);
    const previous = state;
    const optimistic: ArticleRecommendState = {
      articleId,
      yesCount: Math.max(0, (state?.yesCount ?? 0) + (recommend ? 1 : 0) - (state?.mine === true ? 1 : 0)),
      noCount: Math.max(0, (state?.noCount ?? 0) + (recommend ? 0 : 1) - (state?.mine === false ? 1 : 0)),
      mine: recommend,
      isNews: false,
      authorId: state?.authorId ?? null,
    };
    if (state?.mine === recommend) {
      // Second tap clears.
      optimistic.mine = null;
      optimistic.yesCount = Math.max(0, (state.yesCount ?? 0) - (recommend ? 1 : 0));
      optimistic.noCount = Math.max(0, (state.noCount ?? 0) - (recommend ? 0 : 1));
    }
    setState(optimistic);
    try {
      const next = await setArticleRecommend(
        articleId,
        optimistic.mine === null ? null : recommend,
      );
      setState(next);
    } catch (error) {
      setState(previous);
      const message = error instanceof WorkerApiError
        ? (error.code === 'UNAUTHORIZED'
          ? (t('articleRecommendSignIn') || 'Inicia sessão para recomendar.')
          : (t('articleRecommendError') || 'Não foi possível guardar a recomendação.'))
        : (t('articleRecommendError') || 'Não foi possível guardar a recomendação.');
      addToast(message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={cn(
        'not-prose rounded-[var(--radius-lg,16px)] border border-border bg-surface-2 px-4 py-3',
        placement === 'top' ? 'mb-6' : 'mt-8',
      )}
      data-testid={`article-recommend-${placement}`}
    >
      <p className="text-sm font-bold text-foreground">
        {t('articleRecommendAsk') || 'Recomendas este conteúdo?'}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        {t('articleRecommendHint') || 'O teu Sim ajuda companheiros e acompanhados a descobrir este especialista.'}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy || !user}
          aria-pressed={state?.mine === true}
          onClick={() => void ask(true)}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-bold transition',
            state?.mine === true
              ? 'border-accent bg-accent text-accent-text'
              : 'border-border bg-input text-foreground hover:border-accent',
          )}
        >
          <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
          {t('articleRecommendYes') || 'Sim'}
          {state ? <span className="tabular-nums opacity-80">{state.yesCount}</span> : null}
        </button>
        <button
          type="button"
          disabled={busy || !user}
          aria-pressed={state?.mine === false}
          onClick={() => void ask(false)}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-bold transition',
            state?.mine === false
              ? 'border-border bg-surface text-foreground'
              : 'border-border bg-input text-foreground hover:border-border',
          )}
        >
          <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
          {t('articleRecommendNo') || 'Não'}
          {state ? <span className="tabular-nums opacity-80">{state.noCount}</span> : null}
        </button>
        {!user && (
          <span className="text-xs text-muted-foreground">
            {t('articleRecommendSignIn') || 'Inicia sessão para recomendar.'}
          </span>
        )}
      </div>
    </div>
  );
}

export default ArticleRecommendPrompt;
