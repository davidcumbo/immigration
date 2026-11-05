import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence } from 'motion/react';
import { X } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { nativeBridge } from '../../lib/nativeBridge';
import { AiLimitError } from '../../lib/aiClient';
import { formatResetCountdown, type AiLimitType, type AiUsageStatus } from '../../lib/aiUsageClient';
import { AiUsageModal } from './AiUsageModal';

const WARNING_THRESHOLD = 80;

type Translate = (key: string) => string;

function windowLabel(type: AiLimitType, t: Translate): string {
  if (type === 'session') return t('aiWindowSession');
  if (type === 'week') return t('aiWindowWeek');
  if (type === 'advanced') return t('aiWindowAdvanced');
  return t('aiWindowCredits');
}

/** "You've hit your weekly limit · resets in 5d" — Claude Code's exact one-line phrasing. */
function limitReachedText(limit: AiLimitError['limit'], t: Translate): string {
  // "You've hit your AI credits" doesn't parse — the wallet gets its own sentence.
  const head =
    limit.type === 'credits'
      ? t('aiUsageOutOfCredits')
      : `${t('aiUsageHitPrefix')} ${windowLabel(limit.type, t)}`;
  const countdown = formatResetCountdown(limit.resetsAt);
  return countdown ? `${head} · ${t('aiUsageResetsIn')} ${countdown}` : head;
}

/** "You've used 59% of your weekly limit · resets in 5d" */
function approachingText(percent: number, type: AiLimitType, resetsAt: string | null, t: Translate): string {
  const head = `${t('aiUsageUsedPrefix')} ${percent}% ${t('aiUsageOfYour')} ${windowLabel(type, t)}`;
  const countdown = formatResetCountdown(resetsAt);
  return countdown ? `${head} · ${t('aiUsageResetsIn')} ${countdown}` : head;
}

/**
 * The in-chat usage notice, styled after Claude Code's: a single compact line pinned
 * directly above the composer, with a "View usage" link that opens the usage panel and an
 * × to dismiss. Kept red in both states (approaching AND reached) per the owner's explicit
 * instruction — this bar only ever appears when something needs attention, so it never
 * competes with the accent color used for ordinary UI.
 *
 * Self-hides when there's nothing to say, so it's safe to render unconditionally at the
 * bottom of any AI chat surface.
 */
export const AiUsageBanner: React.FC<{
  usage: AiUsageStatus | null;
  limitError: AiLimitError | null;
  onDismissLimitError?: () => void;
}> = ({ usage, limitError, onDismissLimitError }) => {
  const { t } = useLanguage();
  const [showUsage, setShowUsage] = useState(false);
  const [softDismissed, setSoftDismissed] = useState(false);

  let message: string | null = null;
  let onDismiss: (() => void) | undefined;

  if (limitError) {
    message = limitReachedText(limitError.limit, t);
    onDismiss = onDismissLimitError;
  } else if (usage && !softDismissed) {
    const sessionHot = usage.session.limit > 0 && usage.session.percent >= WARNING_THRESHOLD;
    const weekHot = usage.week.limit > 0 && usage.week.percent >= WARNING_THRESHOLD;
    const advancedHot = usage.advanced.limit > 0 && usage.advanced.percent >= WARNING_THRESHOLD;

    if (sessionHot || weekHot || advancedHot) {
      // Lead with whichever allowance is closest to running out — that's the one about to
      // interrupt them, even if another is also past the threshold.
      const type: AiLimitType = advancedHot ? 'advanced' : weekHot ? 'week' : 'session';
      const hottest = advancedHot ? usage.advanced : weekHot ? usage.week : usage.session;
      message = approachingText(hottest.percent, type, hottest.resets_at, t);
      onDismiss = () => setSoftDismissed(true);
    }
  }

  return (
    <>
      {message && (
        <div className="mx-4 mt-3 flex items-center gap-4 px-4 py-2.5 bg-red-500/10 border border-red-500/50 rounded-sm shrink-0">
          <p className="text-xs font-semibold text-red-400 min-w-0 flex-1 truncate">{message}</p>
          <button
            onClick={() => setShowUsage(true)}
            className="shrink-0 text-xs font-semibold text-red-300 underline underline-offset-2 hover:text-red-200 transition-colors whitespace-nowrap"
          >
            {t('aiUsageViewUsage')}
          </button>
          {onDismiss && (
            <button
              onClick={onDismiss}
              aria-label={t('aiUsageDismiss')}
              className="shrink-0 text-red-400/70 hover:text-red-300 transition-colors"
            >
              <X size={14} />
            </button>
          )}
        </div>
      )}

      <AnimatePresence>
        {showUsage && <AiUsageModal usage={usage} onClose={() => setShowUsage(false)} />}
      </AnimatePresence>
    </>
  );
};

/**
 * The same limit message as a dim bullet line inside the transcript itself, standing in for
 * the assistant reply that was refused — so a user scrolling back sees WHY the conversation
 * stopped there, instead of an unexplained gap. Mirrors how Claude Code prints its limit
 * notice into the message stream.
 */
export const AiLimitInlineNotice: React.FC<{ limitError: AiLimitError | null }> = ({ limitError }) => {
  const { t } = useLanguage();
  if (!limitError) return null;

  return (
    <div className="flex items-start gap-2.5 self-start max-w-[94%] py-1">
      <span className="mt-[7px] w-1.5 h-1.5 rounded-full bg-red-500 shrink-0" />
      <p className="text-xs font-semibold text-red-400 leading-relaxed">
        {limitReachedText(limitError.limit, t)}
        {/* Credits are bought on the website only; the native app shows the limit and nothing to buy. */}
        {!nativeBridge() && (
          <>
            {' · '}
            <Link to="/credits" className="underline underline-offset-2 hover:text-red-300 transition-colors">
              {t('aiUsageBuyCredits')}
            </Link>
          </>
        )}
      </p>
    </div>
  );
};

export default AiUsageBanner;
