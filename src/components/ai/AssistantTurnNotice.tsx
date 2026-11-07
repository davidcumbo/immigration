import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleAlert, RotateCcw } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import type { TurnFailure } from '../../lib/assistantTurnRetry';

/**
 * Where a journey chat's answer would have been, when it did not come: why, in red (an error is
 * always red — AGENTS.md), and what the member can do — try again (now, or once a short wait is
 * over), sign in again, or nothing, when trying again cannot help. The question above it stays.
 */
export function AssistantTurnNotice({ failure, onRetry }: { failure: TurnFailure | null; onRetry: () => void }) {
  const { t } = useLanguage();
  const retryAt = failure?.retryAt ?? null;
  const [waiting, setWaiting] = useState(() => retryAt !== null && retryAt > Date.now());

  useEffect(() => {
    const remaining = retryAt === null ? 0 : retryAt - Date.now();
    setWaiting(remaining > 0);
    if (remaining <= 0) return;
    const timer = window.setTimeout(() => setWaiting(false), remaining);
    return () => window.clearTimeout(timer);
  }, [retryAt]);

  if (!failure) return null;
  const canRetry = failure.action === 'retry' || failure.action === 'retry_later';
  return (
    <div role="alert" className="mx-auto flex w-full max-w-3xl items-center gap-3 py-2">
      <CircleAlert size={16} className="shrink-0 text-error" aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
        <p className="min-w-0 text-xs font-semibold text-error">
          {t(failure.messageKey)}
          {failure.detail && <span className="block font-medium">{failure.detail}</span>}
        </p>
        {canRetry && (
          <button
            type="button"
            onClick={onRetry}
            disabled={waiting}
            className="flex shrink-0 items-center gap-1.5 rounded-full bg-cta px-3 py-1.5 text-xs font-bold text-cta-foreground transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-35"
          >
            <RotateCcw size={11} aria-hidden="true" /> {t('retry')}
          </button>
        )}
        {failure.action === 'signin' && (
          <Link
            to="/auth"
            className="flex shrink-0 items-center rounded-full bg-cta px-3 py-1.5 text-xs font-bold text-cta-foreground transition-colors hover:bg-accent-hover"
          >
            {t('signIn')}
          </Link>
        )}
      </div>
    </div>
  );
}
