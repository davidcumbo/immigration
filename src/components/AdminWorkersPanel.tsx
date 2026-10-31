import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, ShieldOff, ArrowLeft, Loader2, CheckCircle2, XCircle } from 'lucide-react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import * as fin from '../lib/financeClient';
import type { EmployeeRosterRow, PendingModuleRow, WorkerRosterRow, WorkerStats, WorkerPermission } from '../lib/financeClient';
import { WORKER_PERMISSIONS as PERMISSIONS } from '../lib/workerPermissions';
import { workerActivityRows } from './WorkerActivityStats';
import { DashAvatar, DashCard, DashFigure, DashSearch } from '../dashboard/DashKit';
import '../dashboard/people.css';

/** The financial role as people read it (the database keeps `finance_admin`). */
const FINANCIAL_ROLES: Record<EmployeeRosterRow['financial_role'], readonly [key: string, fallback: string]> = {
  employee: ['finRoleEmployee', 'Colaborador'],
  finance_admin: ['finRoleFinanceAdmin', 'Administrador Financeiro'],
  ceo: ['finRoleCeo', 'CEO/Fundador'],
};

/**
 * One person of the staff, once: what the panel lets them open (the workers) and their shift and
 * results (the financial roster) read side by side. They used to be two lists of the same people.
 */
interface StaffRow {
  id: string;
  name: string | null;
  email: string | null;
  worker: WorkerRosterRow | null;
  shifts: EmployeeRosterRow | null;
}

function mergeStaff(workers: WorkerRosterRow[], shifts: EmployeeRosterRow[]): StaffRow[] {
  const byId = new Map<string, StaffRow>();
  for (const worker of workers) byId.set(worker.worker_id, { id: worker.worker_id, name: worker.full_name, email: worker.email, worker, shifts: null });
  for (const row of shifts) {
    const known = byId.get(row.employee_id);
    if (known) known.shifts = row;
    else byId.set(row.employee_id, { id: row.employee_id, name: row.full_name, email: null, worker: null, shifts: row });
  }
  // On shift first, then who approved most this month, then by name.
  return [...byId.values()].sort((a, b) =>
    Number(b.shifts?.shift_status === 'open') - Number(a.shifts?.shift_status === 'open')
    || (b.shifts?.month_approvals ?? 0) - (a.shifts?.month_approvals ?? 0)
    || (a.name ?? '').localeCompare(b.name ?? ''));
}

/**
 * "Funcionários": the people who work on the platform — numbers on top, what waits for them, then
 * the one roster (shift, results, permissions). Admins only; the detail of a worker opens in place.
 */
export const AdminWorkersPanel: React.FC = () => {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const [workers, setWorkers] = useState<WorkerRosterRow[]>([]);
  const [shifts, setShifts] = useState<EmployeeRosterRow[]>([]);
  const [pending, setPending] = useState<PendingModuleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<WorkerRosterRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      // Whoever has no financial role simply has no shifts: those two reads never fail the page.
      const [w, s, p] = await Promise.all([
        fin.getWorkerRoster(),
        fin.getEmployeeRoster().catch(() => [] as EmployeeRosterRow[]),
        fin.getPendingApprovalModules().catch(() => [] as PendingModuleRow[]),
      ]);
      setWorkers(w);
      setShifts(s);
      setPending(p.filter((m) => m.pending_count > 0));
    } catch (err: any) {
      setLoadFailed(true);
      addToast(err?.message || t('finGenericError') || 'Erro ao carregar funcionários.', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast, t]);

  useEffect(() => { load(); }, [load]);

  const staff = useMemo(() => mergeStaff(workers, shifts), [workers, shifts]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return staff;
    return staff.filter((r) => r.name?.toLowerCase().includes(q) || r.email?.toLowerCase().includes(q));
  }, [staff, search]);

  const sum = (pick: (row: EmployeeRosterRow) => number) => shifts.reduce((total, row) => total + pick(row), 0);
  const number = (value: number) => new Intl.NumberFormat(language).format(Math.round(value));

  if (selected) {
    return (
      <WorkerDetail
        worker={selected}
        onBack={() => { setSelected(null); load(); }}
        onUpdated={(updated) => setSelected(updated)}
      />
    );
  }

  const figures = [
    { key: 'active', label: t('employeesStatActive') || 'Pessoas ativas', value: staff.filter((r) => (r.worker ? r.worker.is_active : true)).length },
    { key: 'open', label: t('employeesStatOpenShifts') || 'Turnos abertos', value: shifts.filter((r) => r.shift_status === 'open').length },
    { key: 'today', label: t('employeesStatToday') || 'Aprovações hoje', value: sum((r) => r.today_approvals) },
    { key: 'month', label: t('employeesStatMonth') || 'Aprovações este mês', value: sum((r) => r.month_approvals) },
  ];

  return (
    <div className="dash-grid dash-people">
      {figures.map((figure, index) => (
        <DashCard key={figure.key} span={3} pair index={index} tone={figure.key === 'open' ? 'accent' : 'default'} title={figure.label}>
          {loading ? <div className="dash-skeleton" style={{ height: 30 }} /> : <DashFigure value={figure.value} format={number} small />}
        </DashCard>
      ))}

      {pending.length > 0 && (
        <DashCard span={12} index={4} title={t('finPendingModules') || 'Módulos com aprovações pendentes'}>
          <div className="people-tiles">
            {pending.map((m) => (
              <div key={m.module} className="dash-tile">
                <span className="dash-tile-label">{t(`finModule_${m.module}`) || m.module}</span>
                <span className="dash-figure dash-figure--sm people-attn">{m.pending_count}</span>
              </div>
            ))}
          </div>
        </DashCard>
      )}

      <DashCard
        span={12}
        index={5}
        title={t('employeesRosterTitle') || 'Equipa'}
        description={t('employeesRosterDesc') || 'Cada pessoa uma só vez: turno, desempenho e permissões do painel.'}
        action={<Link to="/employee" className="dash-btn">{t('finMyDashboard') || 'O meu painel de colaborador →'}</Link>}
      >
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
            {filtered.map((row) => {
              const open = row.shifts?.shift_status === 'open';
              const [roleKey, roleFallback] = row.shifts ? (FINANCIAL_ROLES[row.shifts.financial_role] ?? ['', row.shifts.financial_role]) : ['', ''];
              return (
                <li key={row.id} className="dash-row dash-row--wrap" style={{ alignItems: 'flex-start' }}>
                  <DashAvatar name={row.name || row.email || '?'} />
                  <span className="dash-row-main">
                    <span className="dash-row-title">{row.name || '—'}</span>
                    {row.email && <span className="dash-row-desc">{row.email}</span>}
                    <span className="people-chips" style={{ marginTop: 4 }}>
                      {row.shifts && <span className="dash-chip">{t(roleKey) || roleFallback}</span>}
                      {row.shifts && (
                        <span className={cn('dash-chip', open && 'dash-chip--good')}>
                          {open ? (t('finShiftOpen') || 'Aberto') : (t('finShiftClosed') || 'Fechado')}
                        </span>
                      )}
                      {row.worker && !row.worker.is_active && <span className="dash-chip">{t('inactive') || 'Inativo'}</span>}
                      {row.worker?.permissions.map((p) => (
                        <span key={p} className="dash-chip">
                          {t(PERMISSIONS.find((x) => x.key === p)?.labelKey || p) || PERMISSIONS.find((x) => x.key === p)?.fallback || p}
                        </span>
                      ))}
                    </span>
                  </span>
                  {row.shifts && (
                    <dl className="people-figs">
                      {([
                        [t('finRangeToday') || 'Hoje', row.shifts.today_approvals, row.shifts.today_revenue_usd],
                        [t('finRangeWeek') || 'Semana', row.shifts.week_approvals, row.shifts.week_revenue_usd],
                        [t('finRangeMonth') || 'Mês', row.shifts.month_approvals, row.shifts.month_revenue_usd],
                      ] as const).map(([label, approvals, revenue]) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{number(approvals)} · {fin.formatUsd(revenue)}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  {row.worker && (
                    <span className="dash-row-actions">
                      <span className="dash-row-meta">
                        {t('lastLogin') || 'Último login'}: {row.worker.last_login_at ? new Date(row.worker.last_login_at).toLocaleString(language) : (t('neverLoggedIn') || 'Nunca')}
                      </span>
                      <button type="button" className="dash-btn" onClick={() => setSelected(row.worker)}>
                        {t('permissions') || 'Permissões'}
                      </button>
                    </span>
                  )}
                </li>
              );
            })}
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
