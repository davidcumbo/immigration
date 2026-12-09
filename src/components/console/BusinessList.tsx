import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, MessageSquare, Trash2, XCircle } from 'lucide-react';
import { Avatar } from '../Avatar';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { queryKeys } from '../../lib/queryKeys';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { fillCopy } from '../../lib/bookingTime';
import { BUSINESS_STATUSES, CONSOLE_PAGE_SIZE, fetchConsoleBusinesses, type BusinessStatusFilter, type ConsoleBusiness } from '../../lib/consoleLists';
import { DashCard, DashPager, DashSearch, DashTabs } from '../../dashboard/DashKit';
import { useDebouncedValue } from '../../hooks/useDirectoryList';
import { statusChipClass } from './consoleUi';

export type BusinessAction = 'activate' | 'deactivate' | 'delete';

/**
 * The console's business pages, a page at a time, searched and filtered by the database (Negócios,
 * and "Desativados" held to one status). A page waiting for approval is decided in Aprovações, so
 * it offers no activation here; only an administrator reactivates or deletes (staff_set_business_status).
 */
export const BusinessList: React.FC<{
  title: string;
  fixedStatus?: BusinessStatusFilter;
  isAdmin: boolean;
  onOpen: (business: ConsoleBusiness) => void;
  onMessage: (business: ConsoleBusiness) => void;
  onAction: (business: ConsoleBusiness, action: BusinessAction) => void;
}> = ({ title, fixedStatus, isAdmin, onOpen, onMessage, onAction }) => {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const [status, setStatus] = useState<BusinessStatusFilter>(fixedStatus ?? 'all');
  const [searchText, setSearchText] = useState('');
  const search = useDebouncedValue(searchText.trim(), 300);
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [status, search]);

  const query = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.admin.businesses(user?.id, status, search, page),
    queryFn: () => fetchConsoleBusinesses({ page, status, search }),
    // Keep while paging/searching inside the same status — not across status tabs.
    placeholderData: (previousData, previousQuery) => {
      if (!previousData || !previousQuery) return undefined;
      const prevStatus = previousQuery.queryKey.at(-3);
      return prevStatus === status ? previousData : undefined;
    },
    enabled: Boolean(user),
  });
  const data = query.data;
  const statusLabel = (value: string) => (value === 'all' ? t('allUsersFilter') : t(value) || value);
  const number = (value: number) => new Intl.NumberFormat(language).format(value);

  return (
    <DashCard span={12} title={title} description={data ? fillCopy(t('consoleTotalBusinesses'), { count: number(data.total) }) : undefined}>
      <div className="dash-toolbar">
        <DashSearch value={searchText} onChange={setSearchText} label={t('consoleSearchBusinesses')} />
        {!fixedStatus && (
          <DashTabs label={t('status')} role="tablist">
            {BUSINESS_STATUSES.map((value) => (
              <button key={value} type="button" role="tab" className="dash-tab" aria-selected={status === value} onClick={() => setStatus(value)}>
                {statusLabel(value)}
              </button>
            ))}
          </DashTabs>
        )}
      </div>

      {query.isError && !data ? (
        <p className="flex flex-wrap items-center gap-3 text-sm font-semibold text-error" role="alert">
          {t('adminDashLoadError')}
          <button type="button" className="dash-btn" onClick={() => void query.refetch()}>{t('tryAgain')}</button>
        </p>
      ) : !data ? (
        <div className="dash-skeleton" style={{ height: 280 }} />
      ) : data.rows.length === 0 ? (
        <p className="dash-empty">{t('consoleNoBusinesses')}</p>
      ) : (
        <ul className="dash-rows" aria-busy={query.isFetching}>
          {data.rows.map((business) => {
            const name = business.name || '—';
            const owner = business.owner?.fullName || business.owner?.email;
            return (
              <li key={business.id} className="dash-row">
                <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => onOpen(business)}>
                  <Avatar src={business.logoUrl} alt="" className="dash-photo" />
                  <span className="dash-row-main">
                    <span className="dash-row-title">{name}</span>
                    <span className="dash-row-desc">{[business.category, owner].filter(Boolean).join(' · ')}</span>
                  </span>
                </button>
                <span className={statusChipClass(business.status)}>{statusLabel(business.status)}</span>
                <span className="dash-row-actions">
                  {business.owner && (
                    <button type="button" className="dash-icon-btn" aria-label={fillCopy(t('consoleActionOn'), { action: t('message'), name })} title={t('message')} onClick={() => onMessage(business)}>
                      <MessageSquare size={15} aria-hidden="true" />
                    </button>
                  )}
                  {business.status === 'active' && (
                    <button type="button" className="dash-icon-btn" aria-label={fillCopy(t('consoleActionOn'), { action: t('deactivate'), name })} title={t('deactivate')} onClick={() => onAction(business, 'deactivate')}>
                      <XCircle size={15} aria-hidden="true" />
                    </button>
                  )}
                  {isAdmin && business.status === 'deactivated' && (
                    <button type="button" className="dash-icon-btn" aria-label={fillCopy(t('consoleActionOn'), { action: t('activate'), name })} title={t('activate')} onClick={() => onAction(business, 'activate')}>
                      <CheckCircle2 size={15} aria-hidden="true" />
                    </button>
                  )}
                  {isAdmin && (
                    <button type="button" className="dash-icon-btn" aria-label={fillCopy(t('consoleActionOn'), { action: t('delete'), name })} title={t('delete')} onClick={() => onAction(business, 'delete')}>
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {data && (
        <DashPager page={page} pageSize={CONSOLE_PAGE_SIZE} total={data.total} onPage={setPage}
          previousLabel={t('previous')} nextLabel={t('next')}
          rangeLabel={(from, to, total) => fillCopy(t('consoleRange'), { from: number(from), to: number(to), total: number(total) })} />
      )}
    </DashCard>
  );
};
