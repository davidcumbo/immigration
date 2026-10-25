import React from 'react';
import { Activity, CheckCircle2, Clock, XCircle, Loader2 } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { WORKER_PERMISSIONS } from '../lib/workerPermissions';
import type { WorkerStats } from '../lib/financeClient';

export interface WorkerActivityRow {
  key: string;
  labelKey: string;
  fallback: string;
  total: number;
  /** Approvals only: what was approved and what was rejected. */
  outcomes?: { approved: number; rejected: number };
}

/**
 * One row per permission the worker has acted under, approvals first with its two outcomes. The
 * one reading of `worker_stats` every view draws from (this card, the worker's own dashboard), so
 * they can never show different numbers.
 */
export function workerActivityRows(stats: WorkerStats | null): WorkerActivityRow[] {
  const counts = stats?.action_counts ?? {};
  const ordered = [...WORKER_PERMISSIONS.filter((p) => p.key === 'approvals'), ...WORKER_PERMISSIONS.filter((p) => p.key !== 'approvals')];
  return ordered.flatMap((p) => {
    const actions = counts[p.key];
    if (!actions) return [];
    const total = Object.values(actions).reduce((sum, n) => sum + n, 0);
    const row: WorkerActivityRow = { key: p.key, labelKey: p.labelKey, fallback: p.fallback, total };
    return [p.key === 'approvals' ? { ...row, outcomes: { approved: actions.approved || 0, rejected: actions.rejected || 0 } } : row];
  });
}

/**
 * "Quantas aprovou, quantas rejeitou" per permission — shown to the admin viewing a worker's
 * detail (AdminWorkersPanel); the worker's own dashboard (WorkerHomeTab) draws the same rows.
 */
export const ActivityByPermissionCard: React.FC<{ stats: WorkerStats | null; loading: boolean }> = ({ stats, loading }) => {
  const { t } = useLanguage();
  const rows = workerActivityRows(stats);

  return (
    <div className="bg-background border border-border rounded-sm p-6 space-y-4">
      <h3 className="text-sm font-semibold text-foreground flex items-center gap-2"><Activity size={16} className="text-accent" /> {t('activityByPermission') || 'Atividade por permissão'}</h3>
      {loading ? (
        <div className="flex justify-center py-8"><Loader2 size={20} className="animate-spin text-muted-foreground" /></div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {rows.map((row) => (
            <div key={row.key} className="bg-surface-2 border border-border rounded-sm p-4 flex items-center justify-between gap-4">
              <span className="text-xs font-semibold text-muted-foreground">{t(row.labelKey) || row.fallback}</span>
              {row.outcomes ? (
                <div className="flex items-center gap-4">
                  <span className="flex items-center gap-1.5 text-sm font-bold text-accent"><CheckCircle2 size={14} /> {row.outcomes.approved}</span>
                  <span className="flex items-center gap-1.5 text-sm font-bold text-muted-foreground"><XCircle size={14} /> {row.outcomes.rejected}</span>
                </div>
              ) : (
                <span className="text-sm font-bold text-foreground">{row.total} {t('actionsPerformed') || 'ações realizadas'}</span>
              )}
            </div>
          ))}
          {rows.length === 0 && (
            <p className="text-xs text-muted-foreground sm:col-span-2 text-center py-4">{t('noActivityYet') || 'Ainda sem atividade registada.'}</p>
          )}
        </div>
      )}
    </div>
  );
};

export const SessionHistoryCard: React.FC<{ stats: WorkerStats | null; loading: boolean }> = ({ stats, loading }) => {
  const { t } = useLanguage();
  return (
    <div className="bg-background border border-border rounded-sm overflow-hidden">
      <div className="p-6 border-b border-border">
        <h3 className="text-sm font-semibold text-foreground flex items-center gap-2"><Clock size={16} className="text-accent" /> {t('sessionHistory') || 'Histórico de Sessões'}</h3>
      </div>
      {loading ? (
        <div className="flex justify-center py-8"><Loader2 size={20} className="animate-spin text-muted-foreground" /></div>
      ) : stats && stats.recent_logins.length > 0 ? (
        <div className="divide-y divide-border">
          {stats.recent_logins.map((l, i) => (
            <div key={i} className="p-4 px-6 flex items-center justify-between">
              <span className="text-sm font-semibold text-foreground">{new Date(l.logged_in_at).toLocaleString('pt-PT')}</span>
              {l.user_agent && <span className="text-xs text-muted-foreground truncate max-w-xs">{l.user_agent}</span>}
            </div>
          ))}
        </div>
      ) : (
        <div className="p-8 text-center text-xs text-muted-foreground">{t('neverLoggedIn') || 'Nunca iniciou sessão.'}</div>
      )}
    </div>
  );
};
