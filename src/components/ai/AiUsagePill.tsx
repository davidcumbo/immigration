import React from 'react';
import { Link } from 'react-router-dom';
import { Zap } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import type { AiUsageStatus } from '../../lib/aiUsageClient';

/**
 * Compact header badge for AI chat surfaces — mirrors the small credit-balance pill that used to
 * be hardcoded in each chat header, now driven by the shared usage snapshot. Shows the plan's
 * session-window usage when a paid/free plan is active (the number people actually watch, same
 * as Claude Code's status line), falling back to the raw credit balance if no plan data has
 * loaded yet.
 */
export const AiUsagePill: React.FC<{ usage: AiUsageStatus | null; className?: string }> = ({ usage, className }) => {
  const { t } = useLanguage();

  const label = usage?.session?.limit
    ? `${usage.session.remaining}/${usage.session.limit}`
    : (usage?.credits.balance ?? '—');

  return (
    <Link
      to="/credits"
      title={t('aiCredits')}
      className={
        className ??
        'flex items-center gap-1.5 px-3 py-2 bg-background border border-border hover:border-accent/40 rounded-sm transition-all h-8 sm:h-9'
      }
    >
      <Zap size={12} className="text-accent shrink-0" />
      <span className="text-xs font-semibold text-foreground whitespace-nowrap">{label}</span>
    </Link>
  );
};

export default AiUsagePill;
