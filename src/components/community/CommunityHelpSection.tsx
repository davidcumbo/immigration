import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../lib/LanguageContext';
import { useAuth } from '../../lib/AuthContext';
import { useHelpPublicList } from '../../hooks/queries/useCommunityManagement';
import type { HelpPublicListRow } from '../../lib/communityClient';
import { Badge, EmptyState, ListRow, PersonLead, RowsSkeleton, SectionCard, helpStageLabel, primaryButtonClass } from './CommunityShared';
import { formatMoney } from '../../lib/money';
import { CommunityHelpCreateModal } from './CommunityHelpCreateModal';
import { CommunityHelpContributeModal } from './CommunityHelpContributeModal';

/**
 * Approved Community Help requests, for the /community page. Reads only the
 * public-safe columns the server RPC exposes (community_help_public_list) —
 * never leader_note/rejection_reason/etc, which that RPC never returns to a
 * non-leader caller in the first place.
 */
export function CommunityHelpSection() {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const [creating, setCreating] = useState(false);
  const [contributing, setContributing] = useState<HelpPublicListRow | null>(null);

  const { data, isLoading, refetch } = useHelpPublicList({ limit: 12, offset: 0 });
  const rows = data ?? [];

  return (
    <>
      <SectionCard
        title={t('cmHelpSectionTitle')}
        right={user && (
          <button type="button" onClick={() => setCreating(true)} className="ui-list-link">
            {t('cmHelpCreateCta')}
          </button>
        )}
      >
        {isLoading ? (
          <RowsSkeleton rows={3} />
        ) : rows.length === 0 ? (
          <EmptyState message={t('cmHelpSectionEmpty')} />
        ) : (
          rows.map((row) => {
            const reachedGoal = row.status === 'goal_reached' || row.progress_pct >= 100;
            const place = [row.city, row.country_name].filter(Boolean).join(', ');
            return (
              <ListRow
                key={row.id}
                lead={<PersonLead url={row.requester_avatar_url} />}
                title={<Link to={`/ajuda-comunidade/${row.id}`} className="text-inherit">{row.title}</Link>}
                hints={[
                  <Link key="who" to={`/profile/${row.requester_id}`} className="text-inherit">
                    {row.requester_name || row.requester_username || '—'}{place ? ` · ${place}` : ''}
                  </Link>,
                  `${row.category === 'other' && row.category_other ? row.category_other : t(`cmHelpCategory_${row.category}`)} · ${formatMoney(row.confirmed_gross, row.currency, language)} / ${formatMoney(row.target_amount, row.currency, language)} (${row.progress_pct}%)`,
                  row.requester_trust_count > 0 && t('cmHelpTrustCount').replace('{n}', String(row.requester_trust_count)),
                  t('cmHelpApprovedBadge'),
                ]}
                badges={<Badge tone="muted">{helpStageLabel(t, row.fulfillment_stage)}</Badge>}
                actions={
                  <button type="button" disabled={reachedGoal} onClick={() => setContributing(row)} className={`${primaryButtonClass} disabled:opacity-40`}>
                    {reachedGoal ? t('cmHelpGoalReached') : t('cmHelpContributeCta')}
                  </button>
                }
              />
            );
          })
        )}
      </SectionCard>

      {creating && (
        <CommunityHelpCreateModal onClose={() => setCreating(false)} onSaved={() => refetch()} />
      )}
      {contributing && (
        <CommunityHelpContributeModal
          requestId={contributing.id}
          title={contributing.title}
          currency={contributing.currency}
          remaining={Math.max(0, contributing.target_amount - contributing.confirmed_gross)}
          onClose={() => setContributing(null)}
          onContributed={() => refetch()}
        />
      )}
    </>
  );
}
