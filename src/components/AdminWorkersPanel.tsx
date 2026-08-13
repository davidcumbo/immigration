import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, ShieldCheck, ShieldOff, ArrowLeft, Loader2, Clock, CheckCircle2, XCircle, Activity } from 'lucide-react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import * as fin from '../lib/financeClient';
import type { WorkerRosterRow, WorkerStats, WorkerPermission } from '../lib/financeClient';

const PERMISSIONS: { key: WorkerPermission; labelKey: string; fallback: string }[] = [
  { key: 'users', labelKey: 'permUsers', fallback: 'Utilizadores' },
  { key: 'approvals', labelKey: 'permApprovals', fallback: 'Aprovações' },
  { key: 'ai_credits', labelKey: 'permAiCredits', fallback: 'Créditos IA' },
  { key: 'leadership', labelKey: 'permLeadership', fallback: 'Liderança' },
];

/**
 * "Funcionários" — the dashboard-permission roster, distinct from the
 * "Equipa financeira" (financial_role) table above it. Lives inside the same
 * Financeiro > Colaboradores section by design (no separate admin tab), so
 * an admin manages both flavors of staff access in one place.
 */
export const AdminWorkersPanel: React.FC = () => {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [roster, setRoster] = useState<WorkerRosterRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<WorkerRosterRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await fin.getWorkerRoster();
      setRoster(rows);
    } catch (err: any) {
      addToast(err?.message || t('finGenericError') || 'Erro ao carregar funcionários.', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast, t]);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return roster;
    return roster.filter((w) => w.full_name?.toLowerCase().includes(q) || w.email?.toLowerCase().includes(q));
  }, [roster, search]);

  if (selected) {
    return (
      <WorkerDetail
        worker={selected}
        onBack={() => { setSelected(null); load(); }}
        onUpdated={(updated) => setSelected(updated)}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="relative max-w-sm">
        <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('searchByNameOrEmail') || 'Pesquisar por nome ou email'}
          className="w-full pl-11 pr-4 py-3 bg-surface-2 border border-border rounded-sm text-sm text-foreground outline-none focus:border-accent/50 transition-all"
        />
      </div>

      <div className="bg-background border border-border rounded-sm overflow-hidden">
        {loading ? (
          <div className="flex justify-center py-12"><Loader2 size={24} className="animate-spin text-muted-foreground" /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-surface/60 text-xs font-semibold text-muted-foreground border-b border-border">
                  <th className="px-6 py-4">{t('finName') || 'Nome'}</th>
                  <th className="px-6 py-4">{t('email') || 'Email'}</th>
                  <th className="px-6 py-4">{t('workerPermissionsLabel') || 'Permissões'}</th>
                  <th className="px-6 py-4">{t('lastLogin') || 'Último login'}</th>
                  <th className="px-6 py-4 text-right">&nbsp;</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.length === 0 && (
                  <tr><td colSpan={5} className="p-8 text-center text-xs text-muted-foreground">{t('noWorkersYet') || 'Nenhum funcionário ainda.'}</td></tr>
                )}
                {filtered.map((w) => (
                  <tr key={w.worker_id} className="hover:bg-white/[0.01] transition-colors">
                    <td className="px-6 py-4 text-sm font-semibold text-foreground">
                      {w.full_name || '—'}
                      {!w.is_active && (
                        <span className="ml-2 px-2 py-0.5 rounded-sm text-xs font-semibold bg-muted-foreground/10 text-muted-foreground border border-muted-foreground/20">
                          {t('inactive') || 'Inativo'}
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-xs text-foreground/80">{w.email}</td>
                    <td className="px-6 py-4">
                      <div className="flex flex-wrap gap-1.5">
                        {w.permissions.length === 0 && <span className="text-xs text-muted-foreground">—</span>}
                        {w.permissions.map((p) => (
                          <span key={p} className="px-2 py-0.5 rounded-sm text-xs font-semibold bg-accent/10 text-accent border border-accent/20">
                            {t(PERMISSIONS.find((x) => x.key === p)?.labelKey || p) || PERMISSIONS.find((x) => x.key === p)?.fallback || p}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-xs text-muted-foreground">
                      {w.last_login_at ? new Date(w.last_login_at).toLocaleString('pt-PT') : (t('neverLoggedIn') || 'Nunca')}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <button
                        onClick={() => setSelected(w)}
                        className="px-4 py-2 bg-accent/10 hover:bg-accent/20 text-accent border border-accent/20 rounded-sm text-xs font-semibold transition-all"
                      >
                        {t('permissions') || 'Permissões'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

const WorkerDetail: React.FC<{ worker: WorkerRosterRow; onBack: () => void; onUpdated: (w: WorkerRosterRow) => void }> = ({ worker, onBack, onUpdated }) => {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [permissions, setPermissions] = useState<WorkerPermission[]>(worker.permissions);
  const [saving, setSaving] = useState(false);
  const [togglingActive, setTogglingActive] = useState(false);
  const [isActive, setIsActive] = useState(worker.is_active);
  const [stats, setStats] = useState<WorkerStats | null>(null);
  const [loadingStats, setLoadingStats] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoadingStats(true);
    fin.getWorkerStats(worker.worker_id)
      .then((s) => { if (!cancelled) setStats(s); })
      .catch(() => { if (!cancelled) setStats(null); })
      .finally(() => { if (!cancelled) setLoadingStats(false); });
    return () => { cancelled = true; };
  }, [worker.worker_id]);

  const togglePermission = (key: WorkerPermission) => {
    setPermissions((prev) => (prev.includes(key) ? prev.filter((p) => p !== key) : [...prev, key]));
  };

  const savePermissions = async () => {
    setSaving(true);
    try {
      await fin.setWorkerPermissions(worker.worker_id, permissions);
      addToast(t('permissionsSaved') || 'Permissões guardadas.', 'success');
      onUpdated({ ...worker, permissions });
    } catch (err: any) {
      addToast(err?.message || t('finGenericError') || 'Erro ao guardar permissões.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async () => {
    setTogglingActive(true);
    try {
      await fin.setWorkerActive(worker.worker_id, !isActive);
      setIsActive((v) => !v);
      addToast(!isActive ? (t('workerReactivated') || 'Funcionário reativado.') : (t('workerDeactivated') || 'Acesso de funcionário revogado.'), 'success');
      onUpdated({ ...worker, is_active: !isActive });
    } catch (err: any) {
      addToast(err?.message || t('finGenericError') || 'Erro ao atualizar estado.', 'error');
    } finally {
      setTogglingActive(false);
    }
  };

  const approvalsCounts = stats?.action_counts?.approvals;

  return (
    <div className="space-y-6">
      <button onClick={onBack} className="flex items-center gap-3 text-xs font-semibold text-muted-foreground hover:text-accent transition-colors">
        <span className="p-2 bg-surface border border-border rounded-sm"><ArrowLeft size={16} /></span>
        {t('backToWorkers') || 'Voltar aos funcionários'}
      </button>

      <div className="bg-background border border-border rounded-sm p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-foreground">{worker.full_name}</h3>
          <p className="text-xs text-muted-foreground mt-1">{worker.email}</p>
        </div>
        <button
          onClick={toggleActive}
          disabled={togglingActive}
          className={cn(
            "px-4 py-2 text-xs font-semibold rounded-sm border flex items-center gap-2 transition-all disabled:opacity-50",
            isActive ? "bg-surface-2 border-border text-muted-foreground hover:text-red-400" : "bg-accent/10 text-accent border-accent/20"
          )}
        >
          {togglingActive ? <Loader2 size={14} className="animate-spin" /> : isActive ? <ShieldOff size={14} /> : <ShieldCheck size={14} />}
          {isActive ? (t('revokeAccess') || 'Revogar acesso') : (t('reactivateAccess') || 'Reativar acesso')}
        </button>
      </div>

      {/* Permissions, grouped by category — one category today, structured for more later */}
      <div className="bg-background border border-border rounded-sm p-6 space-y-4">
        <h3 className="text-sm font-semibold text-foreground">{t('adminPanelCategory') || 'Painel Administrativo'}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {PERMISSIONS.map((p) => (
            <label
              key={p.key}
              className="flex items-center gap-2 p-3 bg-surface-2 border border-border rounded-sm cursor-pointer hover:border-accent/50 transition-colors"
            >
              <input
                type="checkbox"
                className="rounded-sm bg-surface border-border text-accent focus:ring-accent/50"
                checked={permissions.includes(p.key)}
                onChange={() => togglePermission(p.key)}
              />
              <span className="text-xs font-semibold text-foreground">{t(p.labelKey) || p.fallback}</span>
            </label>
          ))}
        </div>
        <button
          onClick={savePermissions}
          disabled={saving}
          className="px-4 py-2 bg-accent text-accent-foreground border border-accent rounded-sm text-xs font-semibold hover:opacity-90 transition-all disabled:opacity-50 flex items-center gap-2"
        >
          {saving ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
          {t('savePermissions') || 'Guardar permissões'}
        </button>
      </div>

      {/* Per-permission activity */}
      <div className="bg-background border border-border rounded-sm p-6 space-y-4">
        <h3 className="text-sm font-semibold text-foreground flex items-center gap-2"><Activity size={16} className="text-accent" /> {t('activityByPermission') || 'Atividade por permissão'}</h3>
        {loadingStats ? (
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
            {PERMISSIONS.filter((p) => p.key !== 'approvals').map((p) => {
              const counts = stats?.action_counts?.[p.key];
              const total = counts ? Object.values(counts).reduce((sum, n) => sum + n, 0) : 0;
              return (
                <div key={p.key} className="bg-surface-2 border border-border rounded-sm p-4 flex items-center justify-between gap-4">
                  <span className="text-xs font-semibold text-muted-foreground">{t(p.labelKey) || p.fallback}</span>
                  <span className="text-sm font-bold text-foreground">{total} {t('actionsPerformed') || 'ações realizadas'}</span>
                </div>
              );
            })}
            {!approvalsCounts && Object.keys(stats?.action_counts || {}).length === 0 && (
              <p className="text-xs text-muted-foreground sm:col-span-2 text-center py-4">{t('noActivityYet') || 'Ainda sem atividade registada.'}</p>
            )}
          </div>
        )}
      </div>

      {/* Login history — "hora e data toda vez que o funcionário inicia a sessão" */}
      <div className="bg-background border border-border rounded-sm overflow-hidden">
        <div className="p-6 border-b border-border">
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-2"><Clock size={16} className="text-accent" /> {t('sessionHistory') || 'Histórico de Sessões'}</h3>
        </div>
        {loadingStats ? (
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
    </div>
  );
};
