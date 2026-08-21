import React from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { X, ArrowRight } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';
import { formatResetCountdown, type AiUsageStatus, type AiUsageWindow } from '../../lib/aiUsageClient';

const HOT_THRESHOLD = 80;

/**
 * One "Session (5h) ──────── 87% / Resets in 1h" meter, matching Claude Code's usage
 * panel: the bar only turns red once the allowance is nearly spent, so a healthy
 * window reads as neutral rather than alarming.
 */
const UsageMeter: React.FC<{ label: string; meter: AiUsageWindow }> = ({ label, meter }) => {
  const { t } = useLanguage();
  const hot = meter.percent >= HOT_THRESHOLD;
  const countdown = formatResetCountdown(meter.resets_at);

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-4">
        <span className="text-sm font-semibold text-foreground">{label}</span>
        <span className={cn('text-sm font-semibold', hot ? 'text-accent' : 'text-foreground')}>{meter.percent}%</span>
      </div>
      <div className="h-1.5 w-full bg-surface-2 rounded-full overflow-hidden">
        <div
          className={cn('h-full rounded-full transition-all', hot ? 'bg-accent' : 'bg-muted-foreground')}
          style={{ width: `${Math.min(100, Math.max(0, meter.percent))}%` }}
        />
      </div>
      {countdown && (
        <p className="text-xs font-semibold text-muted-foreground">
          {t('aiUsageResetsInCap')} {countdown}
        </p>
      )}
    </div>
  );
};

/**
 * The usage panel Claude Code opens from its "View usage" link — session and weekly
 * allowance meters plus the way out (buy credits / change plan). Rendered as an overlay
 * over the chat it was opened from, so the user never loses their conversation.
 */
export const AiUsageModal: React.FC<{ usage: AiUsageStatus | null; onClose: () => void }> = ({ usage, onClose }) => {
  const { t } = useLanguage();
  const plan = usage?.plan ?? null;
  // Credit-only users have no session/week allowance to chart — every AI call already comes
  // straight out of the wallet, so the balance IS their usage picture.
  const hasPlan = Boolean(plan) && (usage?.session.limit ?? 0) > 0;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
      className="fixed inset-0 z-[10000] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 16 }}
        onClick={(e) => e.stopPropagation()}
        className="bg-background border border-border rounded-sm w-full max-w-sm p-6 space-y-5"
      >
        <div className="flex items-center justify-between gap-4">
          <h3 className="text-xs font-semibold text-muted-foreground tracking-[0.15em] uppercase">
            {t('aiUsageModalTitle')}
          </h3>
          <button
            onClick={onClose}
            aria-label={t('aiUsageDismiss')}
            className="p-1 -m-1 text-muted-foreground hover:text-foreground transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        {hasPlan && usage ? (
          <div className="space-y-5">
            <UsageMeter
              label={`${t('aiUsageSessionMeter')} (${usage.session.window_hours}h)`}
              meter={usage.session}
            />
            <UsageMeter label={`${t('aiUsageWeeklyMeter')} (${t('aiUsage7Days')})`} meter={usage.week} />
            {usage.advanced.limit > 0 && (
              <UsageMeter label={`${t('aiUsageAdvancedMeter')} (${t('aiUsage7Days')})`} meter={usage.advanced} />
            )}
            <div className="pt-1 flex items-baseline justify-between gap-4 border-t border-border">
              <span className="text-xs font-semibold text-muted-foreground pt-4">{t('aiUsageExtraCredits')}</span>
              <span className="text-xs font-semibold text-foreground pt-4">{usage.credits.balance}</span>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-sm font-semibold text-foreground">{t('aiUsageNoPlanTitle')}</p>
            <p className="text-xs font-semibold text-muted-foreground leading-relaxed">
              {t('aiUsageNoPlanDesc')}
            </p>
            <p className="text-sm font-semibold text-foreground pt-2">
              {t('aiUsageExtraCredits')}: {usage?.credits.balance ?? 0}
            </p>
          </div>
        )}

        <Link
          to="/credits"
          onClick={onClose}
          className="flex items-center gap-1.5 text-xs font-semibold text-accent hover:opacity-80 transition-opacity"
        >
          {t('aiUsageManageLink')}
          <ArrowRight size={13} />
        </Link>
      </motion.div>
    </motion.div>
  );
};

export default AiUsageModal;
