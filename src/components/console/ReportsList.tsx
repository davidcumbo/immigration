import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CheckCircle2, XCircle } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { queryKeys } from '../../lib/queryKeys';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { fillCopy } from '../../lib/bookingTime';
import { reportReasonLabel } from '../../lib/reportReasons';
import { CONSOLE_PAGE_SIZE, REPORT_STATUSES, fetchConsoleReports, type ConsoleReport, type ReportStatusFilter } from '../../lib/consoleLists';
import { STAFF_REFUSAL_KEYS, resolveReport } from '../../lib/staffActions';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { DashCard, DashPager, DashTabs } from '../../dashboard/DashKit';

const KIND_LABEL: Record<ConsoleReport['kind'], [string, string]> = {
  post: ['postReportLabel', 'Publicação'],
  short: ['shorts', 'Shorts'],
  message: ['messageReportLabel', 'Mensagem'],
};

/**
 * Denúncias, a page at a time and the pending ones first (the console used to load every report
 * ever made, with each reported post's whole body). Each decision is staff_resolve_report's — it
 * refuses one already taken, and a ban is worker_manage_user's power; a ban asks first.
 */
export const ReportsList: React.FC = () => {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<ReportStatusFilter>('pending');
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [banning, setBanning] = useState<ConsoleReport | null>(null);
  useEffect(() => setPage(0), [status]);

  const query = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.admin.reports(user?.id, status, page),
    queryFn: () => fetchConsoleReports({ page, status }),
    // Keep while paging inside the same status — not across status tabs.
    placeholderData: (previousData, previousQuery) => {
      if (!previousData || !previousQuery) return undefined;
      const prevStatus = previousQuery.queryKey.at(-2);
      return prevStatus === status ? previousData : undefined;
    },
    enabled: Boolean(user),
  });
  const data = query.data;
  const number = (value: number) => new Intl.NumberFormat(language).format(value);
  const statusLabel = (value: string) => (value === 'all' ? t('allUsersFilter') : t(value) || value);

  const decide = async (report: ConsoleReport, action: 'resolve' | 'dismiss' | 'ban') => {
    setBusy(true);
    try {
      const result = await resolveReport(report.id, action);
      if ('refusal' in result) addToast(t(STAFF_REFUSAL_KEYS[result.refusal]), 'error');
      else addToast(t(action === 'ban' ? 'staffReportBanned' : action === 'dismiss' ? 'staffReportDismissed' : 'staffReportResolved'), 'success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.admin.reportLists(user?.id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.admin.overview(user?.id) }),
      ]);
    } finally {
      setBusy(false);
      setBanning(null);
    }
  };

  return (
    <DashCard span={12} title={t('reportsManagement')} description={t('reportsManagementDesc')}>
      <div className="dash-toolbar">
        <DashTabs label={t('status')} role="tablist">
          {REPORT_STATUSES.map((value) => (
            <button key={value} type="button" role="tab" className="dash-tab" aria-selected={status === value} onClick={() => setStatus(value)}>
              {statusLabel(value)}
            </button>
          ))}
        </DashTabs>
      </div>

      {query.isError && !data ? (
        <p className="flex flex-wrap items-center gap-3 text-sm font-semibold text-error" role="alert">
          {t('adminDashLoadError')}
          <button type="button" className="dash-btn" onClick={() => void query.refetch()}>{t('tryAgain')}</button>
        </p>
      ) : !data ? (
        <div className="dash-skeleton" style={{ height: 280 }} />
      ) : data.rows.length === 0 ? (
        <p className="dash-empty">{t('noReportsFound')}</p>
      ) : (
        <ul className="dash-rows" aria-busy={query.isFetching}>
          {data.rows.map((report) => {
            const [kindKey, kindFallback] = KIND_LABEL[report.kind];
            const name = report.reported?.fullName || report.reported?.email || '—';
            return (
              <li key={report.id} className="dash-row dash-row--wrap" style={{ alignItems: 'flex-start' }}>
                <span className="dash-row-main" style={{ gap: 6 }}>
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="dash-chip">{t(kindKey) || kindFallback}</span>
                    {report.reason && <span className="dash-row-title">{reportReasonLabel(report.reason, t)}</span>}
                    {report.status !== 'pending' && <span className="dash-chip">{statusLabel(report.status)}</span>}
                  </span>
                  {report.subject && <span className="dash-row-desc" style={{ whiteSpace: 'normal' }}>{report.subject}</span>}
                  <span className="dash-row-desc">
                    {t('reported')}: <strong>{name}</strong>
                    {report.reportsAgainst !== null && report.reportsAgainst > 1 && <> · {fillCopy(t('consoleReportsAgainst'), { count: number(report.reportsAgainst) })}</>}
                    {report.reported?.status === 'banned' && <> · {t('banned')}</>}
                  </span>
                  <span className="dash-row-desc">
                    {t('reporter')}: {report.reporter?.fullName || report.reporter?.email || '—'}
                    {report.createdAt && <> · <time dateTime={report.createdAt}>{new Date(report.createdAt).toLocaleString(language)}</time></>}
                  </span>
                </span>
                {report.status === 'pending' && (
                  <span className="dash-row-actions">
                    <button type="button" className="dash-btn dash-btn--ink" disabled={busy} onClick={() => void decide(report, 'resolve')}>
                      <CheckCircle2 size={15} aria-hidden="true" /> {t('markAsResolved')}
                    </button>
                    {report.reported && report.reported.status !== 'banned' && (
                      <button type="button" className="dash-btn" disabled={busy} onClick={() => setBanning(report)}>
                        <Ban size={15} aria-hidden="true" /> {t('banUser')}
                      </button>
                    )}
                    <button type="button" className="dash-btn" disabled={busy} onClick={() => void decide(report, 'dismiss')}>
                      <XCircle size={15} aria-hidden="true" /> {t('ignore')}
                    </button>
                  </span>
                )}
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

      <ConfirmDialog
        open={banning !== null}
        title={t('banUser')}
        message={fillCopy(t('consoleConfirmBanReported'), { name: banning?.reported?.fullName || banning?.reported?.email || '—' })}
        confirmLabel={t('ban')}
        destructive
        busy={busy}
        onConfirm={() => { if (banning) void decide(banning, 'ban'); }}
        onCancel={() => setBanning(null)}
      />
    </DashCard>
  );
};
