import React, { useCallback, useEffect, useState } from 'react';
import { Activity } from 'lucide-react';
import { DashCard } from '../../dashboard/DashKit';
import { useLanguage } from '../../lib/LanguageContext';
import { readPanfiloRuntimeStatus, type PanfiloRuntimeStatus } from '../../lib/panfiloRuntimeClient';

/** Admin → Panfilo.ai. Live 100k runtime path (flag + apps/ai). Never a toggle — status only. */
export function PanfiloRuntimeAdmin() {
  const { t } = useLanguage();
  const [status, setStatus] = useState<PanfiloRuntimeStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      setStatus(await readPanfiloRuntimeStatus());
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const runtimeOn = status?.runtime === 'on' && status.owns_turn;
  const graphOk = status?.ai.graph === 'langgraph_postgres';
  const healthy = runtimeOn && status?.queue_bound === true && status.ai.reachable && graphOk;

  return (
    <DashCard span={12} title={t('panfiloRuntimeTitle')} description={t('panfiloRuntimeDesc')}>
      {failed && (
        <p className="text-error border-error rounded-2xl border p-3 text-xs font-bold" role="alert">
          {t('panfiloRuntimeError')}
        </p>
      )}
      {loading && !status && (
        <p className="dash-muted-text text-xs">{t('panfiloRuntimeLoading')}</p>
      )}
      {status && (
        <div className="flex flex-col gap-2">
          <p className="flex flex-wrap items-center gap-2 text-xs">
            <span className={`dash-chip ${healthy ? 'dash-chip--good' : 'dash-chip--warn'}`}>
              <Activity size={12} aria-hidden="true" />
              {healthy ? t('panfiloRuntimeHealthy') : t('panfiloRuntimeDegraded')}
            </span>
          </p>
          <ul className="dash-muted-text m-0 list-none space-y-1 p-0 text-xs">
            <li>
              {t('panfiloRuntimeFlag')}:{' '}
              <strong className="text-white">{status.runtime === 'on' ? 'on' : status.runtime}</strong>
              {status.owns_turn ? ` · ${t('panfiloRuntimeOwnsTurn')}` : ` · ${t('panfiloRuntimeWorkerModel')}`}
            </li>
            <li>
              {t('panfiloRuntimeQueue')}:{' '}
              <strong className="text-white">{status.queue_bound ? t('panfiloRuntimeBound') : t('panfiloRuntimeUnbound')}</strong>
            </li>
            <li>
              {t('panfiloRuntimeAi')}:{' '}
              <strong className="text-white">
                {status.ai.reachable
                  ? `${status.ai.status || 'ok'} · ${status.ai.graph || '—'}`
                  : t('panfiloRuntimeAiDown')}
              </strong>
            </li>
          </ul>
          <p className="dash-muted-text mt-1 text-xs">{t('panfiloRuntimeAlwaysOn')}</p>
        </div>
      )}
      <button
        type="button"
        className="dash-btn dash-btn--ink mt-3"
        disabled={loading}
        onClick={() => { setLoading(true); void load(); }}
      >
        <Activity size={14} aria-hidden="true" /> {t('panfiloRuntimeRefresh')}
      </button>
    </DashCard>
  );
}
