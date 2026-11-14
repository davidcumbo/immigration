import React, { useCallback, useEffect, useState } from 'react';
import { Eye, RefreshCw, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { DashCard } from '../../dashboard/DashKit';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import {
  listSourceFacts,
  orderSourceRefresh,
  readSourceRefresh,
  upsertSourceFact,
  type SourceFactUnit,
  type SourceRefreshStatus,
} from '../../lib/sourceRefreshClient';

function day(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

/** Admin → Panfilo.ai Intelligence → SCRAPPERS. Catalog tables, edit, order Apify update. */
export function SourceRefreshAdmin() {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [status, setStatus] = useState<SourceRefreshStatus | null>(null);
  const [units, setUnits] = useState<SourceFactUnit[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [ordering, setOrdering] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<SourceFactUnit | null>(null);
  const [draftBody, setDraftBody] = useState('');

  const load = useCallback(async () => {
    try {
      const [nextStatus, nextUnits] = await Promise.all([readSourceRefresh(), listSourceFacts()]);
      setStatus(nextStatus);
      setUnits(nextUnits);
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

  const openEdit = (unit: SourceFactUnit) => {
    setEditing(unit);
    setDraftBody(unit.body);
  };

  const saveEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      const saved = await upsertSourceFact({
        source_key: editing.source_key,
        scope: editing.scope,
        body: draftBody,
      });
      setUnits((prev) => prev.map((row) => (
        row.source_key === editing.source_key && row.scope === editing.scope
          ? { ...row, body: saved.body, fetched_at: saved.fetched_at }
          : row
      )));
      setEditing(null);
      addToast(t('scrapersSaved'), 'success');
    } catch {
      addToast(t('scrapersSaveError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const last = day(status?.last_done_at ?? null);
  const waiting = status?.open === true;
  const fresh = status?.fresh === true;

  return (
    <>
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

      <DashCard span={12} title={t('scrapersTablesTitle')} description={t('scrapersTablesDesc')}>
        {loading && units.length === 0 ? (
          <p className="dash-muted-text text-xs">{t('scrapersLoading')}</p>
        ) : units.length === 0 ? (
          <p className="dash-empty">{t('scrapersEmpty')}</p>
        ) : (
          <ul className="dash-rows">
            {units.map((unit) => (
              <li key={`${unit.source_key}:${unit.scope}`} className="dash-row dash-row--wrap">
                <span className="dash-row-main">
                  <span className="dash-row-title">{unit.source_key} · {unit.scope}</span>
                  <span className="dash-row-desc">{unit.body || t('scrapersNoBody')}</span>
                  <span className="flex flex-wrap items-center gap-1.5">
                    {unit.actor ? <span className="dash-chip">{unit.actor}</span> : null}
                    {unit.fetched_at ? (
                      <span className="dash-chip tabular-nums">{t('scrapersFetched').replace('{date}', day(unit.fetched_at))}</span>
                    ) : (
                      <span className="dash-chip">{t('scrapersPending')}</span>
                    )}
                  </span>
                </span>
                <span className="dash-row-actions">
                  <button
                    type="button"
                    className="dash-icon-btn"
                    title={t('scrapersEdit')}
                    aria-label={t('scrapersEdit')}
                    onClick={() => openEdit(unit)}
                  >
                    <Eye size={15} aria-hidden="true" />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </DashCard>

      <AnimatePresence>
        {editing && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 sm:p-6">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setEditing(null)} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
            <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="dash-dialog ui-liquid-dialog relative max-h-[calc(100dvh-3rem)] w-full max-w-2xl overflow-y-auto p-6 sm:p-8">
              <button type="button" className="dash-icon-btn dash-dialog-close" onClick={() => setEditing(null)} aria-label={t('cancel')}>
                <X size={18} aria-hidden="true" />
              </button>
              <h3 className="dash-dialog-title">{t('scrapersEditTitle')}</h3>
              <p className="dash-muted-text -mt-3 mb-4 text-xs">
                {editing.source_key} · {editing.scope}
                {editing.actor ? ` · ${editing.actor}` : ''}
              </p>
              <form onSubmit={(event) => { void saveEdit(event); }} className="dash-form">
                <label className="dash-field dash-field--wide">
                  <span className="dash-field-label">{t('scrapersBodyLabel')}</span>
                  <textarea
                    required
                    rows={12}
                    maxLength={2000}
                    className="dash-textarea"
                    value={draftBody}
                    onChange={(e) => setDraftBody(e.target.value)}
                  />
                  <span className="dash-muted-text text-xs tabular-nums">{draftBody.length}/2000</span>
                </label>
                <div className="dash-dialog-actions">
                  <button type="button" className="dash-btn" onClick={() => setEditing(null)}>{t('cancel')}</button>
                  <button type="submit" className="dash-btn dash-btn--ink" disabled={saving || draftBody.trim().length < 1}>
                    <RefreshCw size={14} aria-hidden="true" /> {t('scrapersSave')}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
