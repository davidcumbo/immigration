import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { fillCopy } from '../lib/bookingTime';
import * as fin from '../lib/financeClient';
import type { EmployeeShift, WorkerStats } from '../lib/financeClient';
import { workerActivityRows } from './WorkerActivityStats';
import { ShiftCard } from './ShiftCard';
import {
  DashBars, DashCard, DashCluster, DashFigure, DashGreeting, DashGrid, DashPage, dayPart,
} from '../dashboard/DashKit';

const GREETING = { morning: 'dashGreetingMorning', afternoon: 'dashGreetingAfternoon', evening: 'dashGreetingEvening' } as const;

/**
 * "Início" — the landing tab for any worker inside the staff console, whichever permissions they
 * hold, in the dashboards' look (the reference video the owner chose, 2026-10-24): their shift
 * clock, validated server-side (employee_open_shift/close_shift — any active worker since
 * 20260813190000_shifts_for_all_workers.sql), and their own activity, read from the same
 * worker_stats rows the admin sees for this worker in Financeiro > Colaboradores.
 */
export const WorkerHomeTab: React.FC = () => {
  const { t, language } = useLanguage();
  const { profile, user } = useAuth();
  const userId = user?.id;
  const [shift, setShift] = useState<EmployeeShift | null>(null);
  const [stats, setStats] = useState<WorkerStats | null>(null);
  const [loading, setLoading] = useState(true);

  // Keyed on the id, not the user object: a new object for the same person must not reload.
  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const [s, st] = await Promise.all([
        fin.getMyOpenShift(),
        fin.getWorkerStats(userId),
      ]);
      setShift(s);
      setStats(st);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  const number = (value: number) => new Intl.NumberFormat(language).format(Math.round(value));
  const firstName = (profile?.full_name ?? '').trim().split(/\s+/)[0] || t('worker') || 'Funcionário';
  const rows = workerActivityRows(stats);
  const approvals = rows.find((row) => row.outcomes)?.outcomes;
  const sessions = stats?.recent_logins ?? [];
  const figures = [
    { key: 'actions', label: t('dashActions'), value: rows.reduce((sum, row) => sum + row.total, 0) },
    { key: 'approved', label: t('dashApproved'), value: approvals?.approved ?? 0 },
    { key: 'rejected', label: t('dashRejected'), value: approvals?.rejected ?? 0 },
    { key: 'sessions', label: t('dashSignIns'), value: sessions.length },
  ];

  return (
    <DashPage testId="worker-home">
      <DashGreeting text={fillCopy(t(GREETING[dayPart()]), { name: firstName })}
        subtitle={t('workerHomeDesc') || 'O teu turno e a tua atividade nesta plataforma.'} />
      <DashGrid>
        <ShiftCard shift={shift} loading={loading} index={0} onChanged={load} />

        <DashCluster span={4}>
          {figures.map((figure, index) => (
            <DashCard key={figure.key} index={index + 1} lift tone={index === 0 ? 'accent' : 'default'} title={figure.label}>
              {loading ? <div className="dash-skeleton" style={{ height: 28 }} /> : <DashFigure value={figure.value} format={number} small />}
            </DashCard>
          ))}
        </DashCluster>

        <DashCard span={4} index={5} title={t('activityByPermission') || 'Atividade por permissão'}>
          {loading ? <div className="dash-skeleton" style={{ height: 170 }} />
            : rows.length === 0 ? <p className="dash-empty">{t('noActivityYet') || 'Ainda sem atividade registada.'}</p>
              : <DashBars label={t('activityByPermission') || 'Atividade por permissão'} format={number}
                  data={rows.map((row) => ({ key: row.key, label: t(row.labelKey) || row.fallback, value: row.total }))} />}
        </DashCard>

        <DashCard span={12} index={6} title={t('sessionHistory') || 'Histórico de Sessões'}>
          {loading ? <div className="dash-skeleton" style={{ height: 120 }} />
            : sessions.length === 0 ? <p className="dash-empty">{t('neverLoggedIn') || 'Nunca iniciou sessão.'}</p> : (
              <ul className="dash-rows">
                {sessions.map((session, index) => (
                  <li key={index} className="dash-row">
                    <span className="dash-row-main">
                      <span className="dash-row-title">{new Date(session.logged_in_at).toLocaleString(language)}</span>
                      {session.user_agent && <span className="dash-row-desc">{session.user_agent}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
        </DashCard>
      </DashGrid>
    </DashPage>
  );
};
