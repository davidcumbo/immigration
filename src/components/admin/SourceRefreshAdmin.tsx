import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { DashCard } from '../../dashboard/DashKit';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { orderSourceRefresh, readSourceRefresh, type SourceRefreshStatus } from '../../lib/sourceRefreshClient';

function day(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

/** Admin → Panfilo.ai. Orders the weekly public-source update. The cron writes the base. */
export function SourceRefreshAdmin() {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [status, setStatus] = useState<SourceRefreshStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [ordering, setOrdering] = useState(false);

  const load = useCallback(async () => {
    try {
      setStatus(await readSourceRefresh());
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const order = async () => {
    setOrdering(true);
    try {
      const next = await orderSourceRefresh();
      setStatus(next);
      setFailed(false);
      if (next.reason === 'ordered') addToast(t('sourceRefreshOrdered'), 'success');
      else if (next.reason === 'already') addToast(t('sourceRefreshAlready'), 'success');
      else addToast(t('sourceRefreshFresh').replace('{date}', day(next.last_done_at)).replace('{next}', day(next.next_at)), 'success');
    } catch {
      setFailed(true);
      addToast(t('sourceRefreshError'), 'error');
    } finally {
      setOrdering(false);
    }
  };

  const last = day(status?.last_done_at ?? null);
  const waiting = status?.open === true;
  const fresh = status?.fresh === true;

  return (
    <DashCard span={12} title={t('sourceRefreshTitle')} description={t('sourceRefreshDesc')}>
      {failed && (
        <p className="text-error border-error rounded-2xl border p-3 text-xs font-bold" role="alert">{t('sourceRefreshError')}</p>
      )}
      {!loading && !last && !waiting && (
        <p className="dash-muted-text text-xs">{t('sourceRefreshEmpty')}</p>
      )}
      {last && (
        <p className="dash-muted-text text-xs">{t('sourceRefreshLast').replace('{date}', last)}</p>
      )}
      {waiting && (
        <p className="dash-muted-text text-xs">{t('sourceRefreshWaiting')}</p>
      )}
      {fresh && status?.next_at && (
        <p className="dash-muted-text text-xs">{t('sourceRefreshFresh').replace('{date}', last).replace('{next}', day(status.next_at))}</p>
      )}
      <button
        type="button"
        className="dash-btn dash-btn--ink mt-3"
        disabled={loading || ordering || waiting || fresh}
        onClick={() => { void order(); }}
      >
        <RefreshCw size={14} aria-hidden="true" /> {t('sourceRefreshOrder')}
      </button>
    </DashCard>
  );
}
