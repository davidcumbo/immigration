import React, { useState } from 'react';
import { History } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useCommunityAudit } from '../../hooks/queries/useCommunityManagement';
import { Skeleton } from '../ui/Skeleton';
import type { CommunityTabProps } from './types';
import {
  Badge, EmptyState, MobileList, Pagination, ResponsiveTable, SectionCard, formatDateTime,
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
    <SectionCard title={t('cmTabAudit')} icon={<History size={16} className="text-accent shrink-0" />}>
      {isLoading ? (
        <div className="p-4 space-y-3">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
        </div>
      ) : error ? (
        <EmptyState message={t('cmForbidden')} />
      ) : rows.length === 0 ? (
        <EmptyState message={t('cmNoAudit')} />
      ) : (
        <>
          {/* Append-only: there is no edit or delete control here by design, and
              the table itself rejects UPDATE/DELETE at the database level. */}
          <ResponsiveTable
            head={
              <>
                <th className="px-6 py-3">{t('cmAction')}</th>
                <th className="px-6 py-3">{t('cmActor')}</th>
                <th className="px-6 py-3">{t('cmTarget')}</th>
                <th className="px-6 py-3">{t('city')}</th>
                <th className="px-6 py-3">{t('cmOutcome')}</th>
                <th className="px-6 py-3">{t('date') || t('cmPeriod')}</th>
              </>
            }
          >
            {rows.map((row) => (
              <tr key={row.audit_id}>
                <td className="px-6 py-3 text-sm font-semibold text-foreground">{row.action}</td>
                <td className="px-6 py-3 text-sm font-semibold text-muted-foreground">
                  {row.actor_name || '—'}
                  <span className="block text-xs font-bold text-muted-foreground/70">{row.actor_role}</span>
                </td>
                <td className="px-6 py-3 text-sm font-semibold text-muted-foreground">
                  {row.target_name || row.target_resource || '—'}
                </td>
                <td className="px-6 py-3 text-sm font-semibold text-muted-foreground">{row.city || '—'}</td>
                <td className="px-6 py-3">
                  <Badge tone={row.outcome === 'denied' ? 'danger' : 'muted'}>
                    {row.outcome === 'denied' ? t('cmOutcomeDenied') : t('cmOutcomeSuccess')}
                  </Badge>
                </td>
                <td className="px-6 py-3 text-xs font-bold text-muted-foreground">
                  {formatDateTime(row.created_at)}
                </td>
              </tr>
            ))}
          </ResponsiveTable>

          <MobileList>
            {rows.map((row) => (
              <div key={row.audit_id} className="p-4 space-y-1.5">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-semibold text-foreground break-words">{row.action}</p>
                  <Badge tone={row.outcome === 'denied' ? 'danger' : 'muted'}>
                    {row.outcome === 'denied' ? t('cmOutcomeDenied') : t('cmOutcomeSuccess')}
                  </Badge>
                </div>
                <p className="text-xs font-bold text-muted-foreground">
                  {row.actor_name || '—'} ({row.actor_role})
                  {row.target_name ? ` → ${row.target_name}` : ''}
                </p>
                <p className="text-xs font-bold text-muted-foreground/70">{formatDateTime(row.created_at)}</p>
              </div>
            ))}
          </MobileList>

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
  );
}
