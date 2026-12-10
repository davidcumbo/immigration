import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Ban, CheckCircle2, MessageSquare, Trash2, XCircle } from 'lucide-react';
import { Avatar } from '../Avatar';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { queryKeys } from '../../lib/queryKeys';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { fillCopy } from '../../lib/bookingTime';
import { CONSOLE_PAGE_SIZE, PERSON_STATUSES, fetchConsolePeople, type ConsolePerson, type PersonStatusFilter } from '../../lib/consoleLists';
import { DashCard, DashPager, DashSearch, DashTabs } from '../../dashboard/DashKit';
import { useDebouncedValue } from '../../hooks/useDirectoryList';
import { statusChipClass } from './consoleUi';

export type PersonAction = 'ban' | 'activate' | 'deactivate' | 'delete';

/**
 * The console's people, a page at a time, searched and filtered by the database (Utilizadores, and
 * "Desativados" held to one status). The row opens the person; the actions are the page's own
 * (worker_manage_user, the deactivation dialog, the conversation).
 */
export const PeopleList: React.FC<{
  title: string;
  /** The "Desativados" view: the same list, held to one status. */
  fixedStatus?: PersonStatusFilter;
  canDelete: boolean;
  onOpen: (person: ConsolePerson) => void;
  onMessage: (person: ConsolePerson) => void;
  onAction: (person: ConsolePerson, action: PersonAction) => void;
}> = ({ title, fixedStatus, canDelete, onOpen, onMessage, onAction }) => {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const [status, setStatus] = useState<PersonStatusFilter>(fixedStatus ?? 'all');
  const [searchText, setSearchText] = useState('');
  const search = useDebouncedValue(searchText.trim(), 300);
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [status, search]);

  const query = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.admin.people(user?.id, status, search, page),
    queryFn: () => fetchConsolePeople({ page, status, search }),
    // Keep while paging/searching inside the same status — not across status tabs
    // (that flashed the previous filter's rows on open).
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
    <DashCard span={12} title={title} description={data ? fillCopy(t('consoleTotalPeople'), { count: number(data.total) }) : undefined}>
      <div className="dash-toolbar">
        <DashSearch value={searchText} onChange={setSearchText} label={t('searchByNameOrEmail')} />
        {!fixedStatus && (
          <DashTabs label={t('status')} role="tablist">
            {PERSON_STATUSES.map((value) => (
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
        <p className="dash-empty">{t('noResultsFound')}</p>
      ) : (
        <ul className="dash-rows" aria-busy={query.isFetching}>
          {data.rows.map((person) => {
            const name = person.fullName || person.email || '—';
            return (
              <li key={person.id} className="dash-row">
                <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => onOpen(person)}>
                  <Avatar src={person.avatarUrl} alt="" className="dash-photo" />
                  <span className="dash-row-main">
                    <span className="dash-row-title">{name}</span>
                    {person.email && <span className="dash-row-desc">{person.email}</span>}
                  </span>
                </button>
                <span className={statusChipClass(person.status)}>{statusLabel(person.status)}</span>
                <span className="dash-row-actions">
                  <button type="button" className="dash-icon-btn" aria-label={fillCopy(t('consoleActionOn'), { action: t('message'), name })} title={t('message')} onClick={() => onMessage(person)}>
                    <MessageSquare size={15} aria-hidden="true" />
                  </button>
                  {person.status === 'active' ? (
                    <button type="button" className="dash-icon-btn" aria-label={fillCopy(t('consoleActionOn'), { action: t('deactivate'), name })} title={t('deactivate')} onClick={() => onAction(person, 'deactivate')}>
                      <XCircle size={15} aria-hidden="true" />
                    </button>
                  ) : (
                    <button type="button" className="dash-icon-btn" aria-label={fillCopy(t('consoleActionOn'), { action: t('activate'), name })} title={t('activate')} onClick={() => onAction(person, 'activate')}>
                      <CheckCircle2 size={15} aria-hidden="true" />
                    </button>
                  )}
                  {person.status !== 'banned' && (
                    <button type="button" className="dash-icon-btn" aria-label={fillCopy(t('consoleActionOn'), { action: t('ban'), name })} title={t('ban')} onClick={() => onAction(person, 'ban')}>
                      <Ban size={15} aria-hidden="true" />
                    </button>
                  )}
                  {canDelete && (
                    <button type="button" className="dash-icon-btn" aria-label={fillCopy(t('consoleActionOn'), { action: t('delete'), name })} title={t('delete')} onClick={() => onAction(person, 'delete')}>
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
