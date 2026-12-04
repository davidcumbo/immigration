import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { Avatar } from '../Avatar';
import { useLanguage } from '../../lib/LanguageContext';
import type { NationalLeader } from '../../lib/nationalLeaders';
import '../ui/listRows.css';

/**
 * "Janeth Bekombe — Líder Oficial HIMMIH — Portugal": a country's national leader, as the
 * Comunidade page shows them when a country is opened, leading to their profile.
 */
export function NationalLeaderCard({ leader, countryName }: { leader: NationalLeader; countryName: string }) {
  const { t } = useLanguage();
  return (
    <Link to={`/profile/${leader.id}`} data-testid="national-leader" className="ui-card ui-list-row">
      <span className="ui-row-thumb ui-row-thumb--round shrink-0">
        <Avatar src={leader.avatar_url} alt={leader.full_name || ''} userId={leader.id} className="h-full w-full" iconClassName="h-5 w-5" />
      </span>
      <span className="ui-list-main">
        <span className="ui-list-title">{leader.full_name || '—'}</span>
        <span className="ui-list-desc">{t('officialNationalLeaderBadge')} — {countryName}</span>
      </span>
      <ChevronRight className="ui-list-chevron" aria-hidden="true" />
    </Link>
  );
}
