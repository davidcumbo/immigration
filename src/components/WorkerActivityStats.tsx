import React from 'react';
import { Activity, CheckCircle2, Clock, XCircle, Loader2 } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { WORKER_PERMISSIONS } from '../lib/workerPermissions';
import type { WorkerStats } from '../lib/financeClient';

/**
 * "Quantas aprovou, quantas rejeitou" per permission — shared between the
 * admin viewing a worker's detail (AdminWorkersPanel) and a worker viewing
 * their own activity (WorkerHomeTab), so the two views can never drift.
 */
export const ActivityByPermissionCard: React.FC<{ stats: WorkerStats | null; loading: boolean }> = ({ stats, loading }) => {
  const { t } = useLanguage();
  const approvalsCounts = stats?.action_counts?.approvals;
  const hasAnyActivity = Boolean(approvalsCounts) || Object.keys(stats?.action_counts || {}).length > 0;

  return (
    <div className="bg-background border border-border rounded-sm p-6 space-y-4">
      <h3 className="text-sm font-semibold text-foreground flex items-center gap-2"><Activity size={16} className="text-accent" /> {t('activityByPermission') || 'Atividade por permissão'}</h3>
      {loading ? (
        <div className="flex justify-center py-8"><Loader2 size={20} className="animate-spin text-muted-foreground" /></div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {approvalsCounts && (
            <div className="bg-surface-2 border border-border rounded-sm p-4 flex items-center justify-between gap-4">
              <span className="text-xs font-semibold text-muted-foreground">{t('permApprovals') || 'Aprovações'}</span>
              <div className="flex items-center gap-4">
                <span className="flex items-center gap-1.5 text-sm font-bold text-accent"><CheckCircle2 size={14} /> {approvalsCounts.approved || 0}</span>
                <span className="flex items-center gap-1.5 text-sm font-bold text-muted-foreground"><XCircle size={14} /> {approvalsCounts.rejected || 0}</span>
              </div>
            </div>
          )}
          {WORKER_PERMISSIONS.filter((p) => p.key !== 'approvals').map((p) => {
            const counts = stats?.action_counts?.[p.key];
            const total = counts ? Object.values(counts).reduce((sum, n) => sum + n, 0) : 0;
            if (!counts) return null;
            return (
              <div key={p.key} className="bg-surface-2 border border-border rounded-sm p-4 flex items-center justify-between gap-4">
                <span className="text-xs font-semibold text-muted-foreground">{t(p.labelKey) || p.fallback}</span>
                <span className="text-sm font-bold text-foreground">{total} {t('actionsPerformed') || 'ações realizadas'}</span>
              </div>
            );
          })}
          {!hasAnyActivity && (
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
