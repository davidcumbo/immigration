import React from 'react';
import { Link } from 'react-router-dom';
import { Crown } from 'lucide-react';
import { Avatar } from '../Avatar';
import { useLanguage } from '../../lib/LanguageContext';
import type { NationalLeader } from '../../lib/nationalLeaders';

/**
 * "Janeth Bekombe — Líder Oficial HIMMIH — Portugal": a country's national leader, as the
 * Comunidade page shows them when a country is opened, leading to their profile.
 */
export function NationalLeaderCard({ leader, countryName }: { leader: NationalLeader; countryName: string }) {
  const { t } = useLanguage();
  return (
    <Link
      to={`/profile/${leader.id}`}
      data-testid="national-leader"
      className="mb-3 flex items-center gap-4 rounded-sm border border-border bg-surface p-4 transition-colors hover:bg-surface-2"
    >
      <Avatar
        src={leader.avatar_url}
        alt={leader.full_name || ''}
        className="h-12 w-12 shrink-0 rounded-full border border-border"
        iconClassName="h-6 w-6"
      />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold text-foreground">{leader.full_name || '—'}</div>
        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Crown size={12} className="shrink-0 text-accent" />
          <span className="truncate">{t('officialNationalLeaderBadge')} — {countryName}</span>
        </div>
      </div>
    </Link>
  );
}
