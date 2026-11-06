import React, { useState } from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import { useCommunityAudit } from '../../hooks/queries/useCommunityManagement';
import type { CommunityTabProps } from './types';
import {
  Badge, EmptyState, ListRow, Pagination, RowsSkeleton, SectionCard, formatDateTime,
} from './CommunityShared';

const PAGE_SIZE = 50;

export function CommunityAuditTab({ scope }: CommunityTabProps) {
  const { t } = useLanguage();
  const [offset, setOffset] = useState(0);
  const { data, isLoading, error } = useCommunityAudit({
    countryId: scope.countryId,
    city: scope.city,
    limit: PAGE_SIZE,
    offset,
  });

  const rows = data ?? [];
  const total = rows[0]?.total_count ?? 0;

  return (
    <div className="ui-list-page">
      <SectionCard title={t('cmTabAudit')}>
        {isLoading ? (
          <RowsSkeleton rows={6} />
        ) : error ? (
          <EmptyState message={t('cmForbidden')} />
        ) : rows.length === 0 ? (
          <EmptyState message={t('cmNoAudit')} />
        ) : (
          <>
            {/* Append-only: there is no edit or delete control here by design, and
                the table itself rejects UPDATE/DELETE at the database level. */}
            {rows.map((row) => (
              <ListRow
                key={row.audit_id}
                title={row.action}
                hints={[
                  `${row.actor_name || '—'} (${row.actor_role})${row.target_name || row.target_resource ? ` → ${row.target_name || row.target_resource}` : ''}`,
                  `${row.city ? `${row.city} · ` : ''}${formatDateTime(row.created_at)}`,
                ]}
                badges={
                  <Badge tone={row.outcome === 'denied' ? 'danger' : 'muted'}>
                    {row.outcome === 'denied' ? t('cmOutcomeDenied') : t('cmOutcomeSuccess')}
                  </Badge>
                }
              />
            ))}
            <Pagination
              offset={offset}
              limit={PAGE_SIZE}
              total={total}
              onChange={setOffset}
              labels={{
                previous: t('cmPrevious'),
                next: t('cmNext'),
                range: (from, to, n) => `${from}–${to} / ${n}`,
              }}
            />
          </>
        )}
      </SectionCard>
    </div>
  );
}
