import React, { useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { AlertCircle, X } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { nativeBridge } from '../../lib/nativeBridge';
import { AiLimitError } from '../../lib/aiClient';
import { formatResetCountdown, type AiLimitType, type AiUsageStatus } from '../../lib/aiUsageClient';
import { AiBuyModal, type AiBuyFocus } from './AiBuyModal';
import { AiUsageModal } from './AiUsageModal';

const WARNING_THRESHOLD = 80;

/** The way out a warning offers: the wallet ran out → buy credits; a plan's allowance ran out → change the plan. */
function buyFocusOf(type: AiLimitType): AiBuyFocus {
  return type === 'credits' ? 'credits' : 'plan';
}

/** Credits and plans are bought on the website only; the native app shows the limit and nothing to buy. */
const sellsHere = () => nativeBridge() === null;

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
 * instruction — red text and border, never a red fill (AGENTS.md) — this bar only ever appears
 * when something needs attention, so it never competes with the accent color used for ordinary UI.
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
  const [showBuy, setShowBuy] = useState(false);
  const [softDismissed, setSoftDismissed] = useState(false);

  let message: string | null = null;
  let onDismiss: (() => void) | undefined;
  // A plan's allowance running low is answered by changing the plan; an empty wallet, by buying credits.
  let focus: AiBuyFocus = 'plan';

  if (limitError) {
    message = limitReachedText(limitError.limit, t);
    onDismiss = onDismissLimitError;
    focus = buyFocusOf(limitError.limit.type);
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
        <div role="alert" className="mx-4 mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-2.5 border border-error rounded-[var(--ui-radius)] shrink-0">
          {/* The words keep a line of their own on a phone (the actions wrap under them) and share the line from 640 px. */}
          <p className="text-xs font-semibold text-error min-w-0" style={{ flex: '1 1 14rem' }}>{message}</p>
          <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1">
            {sellsHere() && (
              <button
                type="button"
                onClick={() => setShowBuy(true)}
                className="text-xs font-bold text-error underline underline-offset-2 hover:opacity-80 transition-opacity whitespace-nowrap"
              >
                {focus === 'credits' ? t('aiUsageBuyCredits') : t('aiBuyUpgradePlan')}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowUsage(true)}
              className="text-xs font-semibold text-error underline underline-offset-2 hover:opacity-80 transition-opacity whitespace-nowrap"
            >
              {t('aiUsageViewUsage')}
            </button>
            {onDismiss && (
              <button
                type="button"
                onClick={onDismiss}
                aria-label={t('aiUsageDismiss')}
                className="text-error hover:opacity-80 transition-opacity"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>
      )}

      <AnimatePresence>
        {showUsage && <AiUsageModal usage={usage} onClose={() => setShowUsage(false)} />}
      </AnimatePresence>
      {showBuy && <AiBuyModal focus={focus} onClose={() => setShowBuy(false)} />}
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
  const [showBuy, setShowBuy] = useState(false);
  if (!limitError) return null;
  const focus = buyFocusOf(limitError.limit.type);

  return (
    <div className="flex items-start gap-2.5 self-start max-w-[94%] py-1">
      <AlertCircle size={14} className="mt-0.5 shrink-0 text-error" aria-hidden="true" />
      <p className="text-xs font-semibold text-error leading-relaxed">
        {limitReachedText(limitError.limit, t)}
        {sellsHere() && (
          <>
            {' · '}
            <button
              type="button"
              onClick={() => setShowBuy(true)}
              className="font-bold underline underline-offset-2 hover:opacity-80 transition-opacity"
            >
              {focus === 'credits' ? t('aiUsageBuyCredits') : t('aiBuyUpgradePlan')}
            </button>
          </>
        )}
      </p>
      {showBuy && <AiBuyModal focus={focus} onClose={() => setShowBuy(false)} />}
    </div>
  );
};

export default AiUsageBanner;
