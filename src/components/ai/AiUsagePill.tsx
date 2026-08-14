import React from 'react';
import { Link } from 'react-router-dom';
import { Zap } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';
import type { AiUsageStatus } from '../../lib/aiUsageClient';

const WARNING_THRESHOLD = 80;

/**
 * Compact header badge for AI chat surfaces. On an active plan it never shows raw session/week
 * counts — only how much of the allowance has been used, as a percentage (mirrors Claude Code's
 * own status line, which doesn't surface raw numbers either), lighting up in the accent color
 * only once there's actually something worth noticing. Credit-only users (no plan) still see
 * their raw balance, since there's no "percent of a limit" to show them.
 */
export const AiUsagePill: React.FC<{ usage: AiUsageStatus | null; className?: string }> = ({ usage, className }) => {
  const { t } = useLanguage();

  const plan = usage?.plan;
  const percent = plan ? Math.max(usage!.session.percent, usage!.week.percent) : null;
  const hot = percent !== null && percent >= WARNING_THRESHOLD;
  const label = percent !== null ? `${percent}%` : (usage?.credits.balance ?? '—');

  return (
    <Link
      to="/credits"
      title={t('aiCredits')}
      className={
        className ??
        cn(
          'flex items-center gap-1.5 px-3 py-2 bg-background border rounded-sm transition-all h-8 sm:h-9',
          hot ? 'border-accent/50' : 'border-border hover:border-accent/40'
        )
      }
    >
      <Zap size={12} className="text-accent shrink-0" />
      <span className={cn('text-xs font-semibold whitespace-nowrap', hot ? 'text-accent' : 'text-foreground')}>
        {label}
      </span>
    </Link>
  );
};

export default AiUsagePill;
