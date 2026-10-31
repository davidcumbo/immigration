import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ShieldCheck, ShieldOff, ArrowLeft, Loader2, CheckCircle2, XCircle } from 'lucide-react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import * as fin from '../lib/financeClient';
import type { WorkerRosterRow, WorkerStats, WorkerPermission } from '../lib/financeClient';
import { WORKER_PERMISSIONS as PERMISSIONS } from '../lib/workerPermissions';
import { workerActivityRows } from './WorkerActivityStats';
import { DashAvatar, DashCard, DashSearch } from '../dashboard/DashKit';
import '../dashboard/people.css';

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
  const [loadFailed, setLoadFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<WorkerRosterRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const rows = await fin.getWorkerRoster();
      setRoster(rows);
    } catch (err: any) {
      setLoadFailed(true);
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
    <div className="dash-grid dash-people">
      <DashCard span={12}>
        <div className="dash-toolbar">
          <DashSearch value={search} onChange={setSearch} label={t('searchByNameOrEmail') || 'Pesquisar por nome ou email'} />
        </div>

        {loading ? (
          <div className="dash-skeleton" style={{ height: 220 }} aria-busy="true" />
        ) : loadFailed ? (
          <p className="people-error text-error" role="alert">
            {t('adminDashLoadError')}
            <button type="button" className="dash-btn" onClick={() => void load()}>{t('tryAgain')}</button>
          </p>
        ) : filtered.length === 0 ? (
          <p className="dash-empty">{t('noWorkersYet') || 'Nenhum funcionário ainda.'}</p>
        ) : (
          <ul className="dash-rows">
            {filtered.map((w) => (
              <li key={w.worker_id} className="dash-row dash-row--wrap">
                <DashAvatar name={w.full_name || w.email || '?'} />
                <span className="dash-row-main">
                  <span className="dash-row-title">{w.full_name || '—'}</span>
                  <span className="dash-row-desc">{w.email}</span>
                  <span className="people-chips" style={{ marginTop: 4 }}>
                    {w.permissions.length === 0 && <span className="people-muted">—</span>}
                    {w.permissions.map((p) => (
                      <span key={p} className="dash-chip">
                        {t(PERMISSIONS.find((x) => x.key === p)?.labelKey || p) || PERMISSIONS.find((x) => x.key === p)?.fallback || p}
                      </span>
                    ))}
                  </span>
                </span>
                <span className="dash-row-actions">
                  {!w.is_active && <span className="dash-chip">{t('inactive') || 'Inativo'}</span>}
                  <span className="dash-row-meta">
                    {t('lastLogin') || 'Último login'}: {w.last_login_at ? new Date(w.last_login_at).toLocaleString('pt-PT') : (t('neverLoggedIn') || 'Nunca')}
                  </span>
                  <button type="button" className="dash-btn" onClick={() => setSelected(w)}>
                    {t('permissions') || 'Permissões'}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </DashCard>
    </div>
  );
};

/** "Quantas aprovou, quantas rejeitou" per permission — the same rows the worker's own dashboard draws. */
const ActivityCard: React.FC<{ stats: WorkerStats | null; loading: boolean; index: number }> = ({ stats, loading, index }) => {
  const { t } = useLanguage();
  const rows = workerActivityRows(stats);
  return (
    <DashCard span={6} index={index} title={t('activityByPermission') || 'Atividade por permissão'}>
      {loading ? (
        <div className="dash-skeleton" style={{ height: 140 }} aria-busy="true" />
      ) : rows.length === 0 ? (
        <p className="dash-empty">{t('noActivityYet') || 'Ainda sem atividade registada.'}</p>
      ) : (
        <ul className="dash-rows">
          {rows.map((row) => (
            <li key={row.key} className="dash-row dash-row--wrap">
              <span className="dash-row-main">
                <span className="dash-row-title">{t(row.labelKey) || row.fallback}</span>
              </span>
              <span className="dash-row-actions">
                {row.outcomes ? (
                  <>
                    <span className="dash-chip dash-chip--good">
                      <CheckCircle2 size={12} aria-hidden="true" />
                      <span className="dash-sr-only">{t('filterApproved') || 'Aprovadas'}</span> {row.outcomes.approved}
                    </span>
                    <span className="dash-chip">
                      <XCircle size={12} aria-hidden="true" />
                      <span className="dash-sr-only">{t('filterRejected') || 'Rejeitadas'}</span> {row.outcomes.rejected}
                    </span>
                  </>
                ) : (
                  <span className="dash-row-value">{row.total} {t('actionsPerformed') || 'ações realizadas'}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </DashCard>
  );
};

/** The worker's latest sign-ins. */
const SessionsCard: React.FC<{ stats: WorkerStats | null; loading: boolean; index: number }> = ({ stats, loading, index }) => {
  const { t } = useLanguage();
  return (
    <DashCard span={6} index={index} title={t('sessionHistory') || 'Histórico de Sessões'}>
      {loading ? (
        <div className="dash-skeleton" style={{ height: 140 }} aria-busy="true" />
      ) : stats && stats.recent_logins.length > 0 ? (
        <ul className="dash-rows">
          {stats.recent_logins.map((l, i) => (
            <li key={i} className="dash-row">
              <span className="dash-row-main">
                <span className="dash-row-title">{new Date(l.logged_in_at).toLocaleString('pt-PT')}</span>
                {l.user_agent && <span className="dash-row-desc">{l.user_agent}</span>}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="dash-empty">{t('neverLoggedIn') || 'Nunca iniciou sessão.'}</p>
      )}
    </DashCard>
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

  return (
    <div className="dash-grid dash-people">
      <DashCard span={12} index={0}>
        <div className="people-bar">
          <button type="button" className="dash-btn" onClick={onBack}>
            <ArrowLeft size={15} aria-hidden="true" /> {t('backToWorkers') || 'Voltar aos funcionários'}
          </button>
          <div className="people-actions">
            <button
              type="button"
              className={cn('dash-btn', !isActive && 'dash-btn--ink')}
              onClick={toggleActive}
              disabled={togglingActive}
            >
              {togglingActive
                ? <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                : isActive ? <ShieldOff size={15} aria-hidden="true" /> : <ShieldCheck size={15} aria-hidden="true" />}
              {isActive ? (t('revokeAccess') || 'Revogar acesso') : (t('reactivateAccess') || 'Reativar acesso')}
            </button>
          </div>
        </div>

        <div className="people-identity">
          <DashAvatar name={worker.full_name || worker.email || '?'} />
          <div className="people-who">
            <h2 className="people-name">{worker.full_name}</h2>
            <p className="dash-card-desc">{worker.email}</p>
          </div>
        </div>
      </DashCard>

      {/* Permissions, grouped by category — one category today, structured for more later */}
      <DashCard span={12} index={1} title={t('adminPanelCategory') || 'Painel Administrativo'}>
        <div className="people-checks">
          {PERMISSIONS.map((p) => (
            <label key={p.key} className="people-check">
              <input
                type="checkbox"
                checked={permissions.includes(p.key)}
                onChange={() => togglePermission(p.key)}
              />
              <span>{t(p.labelKey) || p.fallback}</span>
            </label>
          ))}
        </div>
        <div className="dash-actions">
          <button type="button" className="dash-btn dash-btn--ink" onClick={savePermissions} disabled={saving}>
            {saving ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <ShieldCheck size={15} aria-hidden="true" />}
            {t('savePermissions') || 'Guardar permissões'}
          </button>
        </div>
      </DashCard>

      <ActivityCard stats={stats} loading={loadingStats} index={2} />
      <SessionsCard stats={stats} loading={loadingStats} index={3} />
    </div>
  );
};
