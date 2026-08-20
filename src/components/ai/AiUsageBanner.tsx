import React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Zap, ShoppingCart, ArrowUpCircle } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';
import { AiLimitError } from '../../lib/aiClient';
import { formatResetClock, type AiUsageStatus } from '../../lib/aiUsageClient';

const WARNING_THRESHOLD = 80;

/**
 * Claude-Code-style in-chat usage notice: a soft "approaching your limit" warning while there's
 * still headroom, and a hard "limit reached" notice (with reset time + upsell) once consume_ai_usage
 * has actually refused a call. Self-hides when neither condition applies — safe to render
 * unconditionally at the bottom of any AI chat surface.
 */
export const AiUsageBanner: React.FC<{
  usage: AiUsageStatus | null;
  limitError: AiLimitError | null;
  onDismissLimitError?: () => void;
}> = ({ usage, limitError, onDismissLimitError }) => {
  const { t, language } = useLanguage();

  if (limitError) {
    const typeLabel =
      limitError.limit.type === 'session'
        ? t('aiLimitTypeSession')
        : limitError.limit.type === 'week'
        ? t('aiLimitTypeWeek')
        : limitError.limit.type === 'advanced'
        ? t('aiLimitTypeAdvanced')
        : t('aiLimitTypeCredits');
    const resetClock = formatResetClock(limitError.limit.resetsAt, language);

    return (
      <div className="mx-4 mt-3 flex flex-col gap-3 p-4 bg-surface-2 border border-border rounded-sm shrink-0">
        <div className="flex items-start gap-3">
          <AlertTriangle className="text-accent shrink-0 mt-0.5" size={18} />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">{t('aiUsageLimitReachedTitle')}: {typeLabel}</p>
            <p className="text-xs text-muted-foreground font-semibold mt-1">
              {resetClock ? `${t('aiUsageResetsAtPrefix')} ${resetClock}` : t('aiUsageLimitReachedGeneric')}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/credits"
            className="flex items-center gap-1.5 px-3 py-2 bg-accent text-accent-foreground border border-accent rounded-sm text-xs font-semibold hover:opacity-90 transition-all"
          >
            <ShoppingCart size={13} />
            {t('aiUsageBuyCredits')}
          </Link>
          <Link
            to="/credits"
            className="flex items-center gap-1.5 px-3 py-2 bg-background border border-border rounded-sm text-xs font-semibold text-foreground hover:border-accent/40 transition-all"
          >
            <ArrowUpCircle size={13} />
            {t('aiUsageViewPlans')}
          </Link>
          {onDismissLimitError && (
            <button
              onClick={onDismissLimitError}
              className="ml-auto text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors px-2 py-2"
            >
              {t('aiUsageDismiss')}
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!usage) return null;

  const sessionHot = usage.session.limit > 0 && usage.session.percent >= WARNING_THRESHOLD;
  const weekHot = usage.week.limit > 0 && usage.week.percent >= WARNING_THRESHOLD;
  const advancedHot = usage.advanced.limit > 0 && usage.advanced.percent >= WARNING_THRESHOLD;
  if (!sessionHot && !weekHot && !advancedHot) return null;

  const hottest = advancedHot ? usage.advanced : weekHot ? usage.week : usage.session;
  const hottestLabel = advancedHot ? t('aiLimitTypeAdvanced') : weekHot ? t('aiLimitTypeWeek') : t('aiLimitTypeSession');
  const resetClock = formatResetClock(hottest.resets_at, language);

  return (
    <div className="mx-4 mt-3 flex items-center gap-3 p-3 bg-surface-2 border border-border rounded-sm shrink-0">
      <Zap className="text-accent shrink-0" size={16} />
      <p className="text-xs font-semibold text-foreground min-w-0 flex-1">
        {t('aiUsageApproachingPrefix')} {hottestLabel} ({hottest.percent}%)
        {resetClock ? ` · ${t('aiUsageResetsAtPrefix')} ${resetClock}` : ''}
      </p>
      <Link
        to="/credits"
        className={cn(
          'shrink-0 text-xs font-semibold text-accent hover:opacity-80 transition-opacity whitespace-nowrap'
        )}
      >
        {t('aiUsageViewPlans')}
      </Link>
    </div>
  );
};

/** Compact single-line variant of the limit-reached notice, for embedding directly above a
 * chat composer (e.g. the Journey discovery chat) rather than at the top of a page. */
export const AiLimitInlineNotice: React.FC<{ limitError: AiLimitError | null }> = ({ limitError }) => {
  const { t, language } = useLanguage();
  if (!limitError) return null;

  const typeLabel =
    limitError.limit.type === 'session'
      ? t('aiLimitTypeSession')
      : limitError.limit.type === 'week'
      ? t('aiLimitTypeWeek')
      : limitError.limit.type === 'advanced'
      ? t('aiLimitTypeAdvanced')
      : t('aiLimitTypeCredits');
  const resetClock = formatResetClock(limitError.limit.resetsAt, language);

  return (
    <div className="mx-4 mb-3 flex items-center gap-3 p-3 bg-surface-2 border border-border rounded-sm shrink-0">
      <AlertTriangle className="text-accent shrink-0" size={16} />
      <p className="text-xs font-semibold text-foreground min-w-0 flex-1">
        {t('aiUsageLimitReachedTitle')}: {typeLabel}
        {resetClock ? ` · ${t('aiUsageResetsAtPrefix')} ${resetClock}` : ''}
      </p>
      <Link
        to="/credits"
        className="shrink-0 text-xs font-semibold text-accent hover:opacity-80 transition-opacity whitespace-nowrap"
      >
        {t('aiUsageBuyCredits')}
      </Link>
    </div>
  );
};

export default AiUsageBanner;
