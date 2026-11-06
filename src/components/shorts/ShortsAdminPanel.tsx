import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Ban, Check, Eye, Loader2, RefreshCw, RotateCcw, Trash2, X,
} from 'lucide-react';
import { useToast } from '../../lib/ToastContext';
import { formatShortDuration } from '../../lib/shortsConfig';
import type { ShortModerationDecision, ShortsAdminRow } from '../../lib/shortsClient';
import {
  fetchPlaybackTokens, fetchShortsAdminList, fetchShortsOverview, moderateShort,
  retryShortProcessing, setShortsPageSuspension, shortMediaUrl, shortsErrorMessage,
  updateShortsSettings,
} from '../../lib/shortsClient';
import { uploadPoster } from '../../lib/shortsUpload';
import { encodePosterFrame } from '../../lib/resumableUpload';
import { DashCard, DashFigure, DashSearch, DashTabs } from '../../dashboard/DashKit';
import '../../dashboard/content.css';

import { mediaSrc } from '../../lib/platform';
interface Overview {
  totals?: Record<string, number>;
  month?: Record<string, number>;
  top_pages?: Array<{
    business_page_id: string; page_name: string | null; shorts: number;
    storage_bytes: number; views: number; suspended: boolean;
  }>;
  limits?: Record<string, unknown>;
}

const MODERATION_FILTERS = [
  { value: 'pending', label: 'Por rever' },
  { value: 'under_review', label: 'Em revisão' },
  { value: 'approved', label: 'Aprovados' },
  { value: 'rejected', label: 'Recusados' },
  { value: 'removed', label: 'Removidos' },
] as const;

function formatBytes(bytes: number | null | undefined): string {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(0)} KB`;
  if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(1)} MB`;
  return `${(value / 1024 ** 3).toFixed(2)} GB`;
}

/**
 * Shorts moderation and cost dashboard.
 *
 * Reachable by an admin, or by a worker holding the dedicated 'shorts' permission — which
 * is deliberately narrower than the general approvals/reports permissions. Every action
 * here calls an RPC that re-checks that authorization in Postgres; nothing is trusted
 * because this component rendered.
 *
 * Drawn with the dashboard kit: its own `dash-grid` of cards, so it stands alone inside the
 * console's <main>. The two dialogs (preview, rejection) sit beside the cards, not inside one.
 */
export function ShortsAdminPanel() {
  const { addToast } = useToast();

  const [moderationStatus, setModerationStatus] = useState<string>('pending');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<ShortsAdminRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<Overview>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ row: ShortsAdminRow; url: string } | null>(null);
  const [rejectFor, setRejectFor] = useState<ShortsAdminRow | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [generatingPoster, setGeneratingPoster] = useState(false);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, stats] = await Promise.all([
        fetchShortsAdminList({ moderationStatus, search: search.trim() || null, limit: 40 }),
        fetchShortsOverview(),
      ]);
      setRows(list.items ?? []);
      setTotal(list.total ?? 0);
      setOverview((stats ?? {}) as Overview);
    } catch (error) {
      addToast(shortsErrorMessage(error), 'error');
    } finally {
      setLoading(false);
    }
  }, [moderationStatus, search, addToast]);

  useEffect(() => { void load(); }, [load]);

  const act = useCallback(async (row: ShortsAdminRow, decision: ShortModerationDecision, reason?: string) => {
    setBusyId(row.id);
    try {
      await moderateShort(row.id, decision, reason);
      addToast('Decisão aplicada.', 'success');
      await load();
    } catch (error) {
      addToast(shortsErrorMessage(error), 'error');
    } finally {
      setBusyId(null);
      setRejectFor(null);
      setRejectReason('');
    }
  }, [addToast, load]);

  const openPreview = useCallback(async (row: ShortsAdminRow) => {
    // Staff get a real playback token like anyone else: there is no privileged bypass of
    // the media route, so an unpublished short is watchable here only because RLS lets a
    // moderator see the row at all.
    const tokens = await fetchPlaybackTokens([row.id]);
    const url = shortMediaUrl(row.id, row.video_path, tokens[row.id]);
    if (!url) {
      addToast('Este Short ainda não tem vídeo reproduzível.', 'error');
      return;
    }
    setPreview({ row, url });
  }, [addToast]);

  /**
   * Captures the frame currently on screen and attaches it as the Short's poster.
   *
   * Exists because a poster could previously only be attached BEFORE publication, so a
   * Short whose poster upload failed (every one posted from an iPhone, while the route
   * demanded a WebP that Safari cannot encode) kept a blank tile with no way back. The
   * server-side function this reaches writes poster_path/thumbnail_path and nothing else.
   */
  const generatePoster = useCallback(async () => {
    const video = previewVideoRef.current;
    const row = preview?.row;
    if (!video || !row) return;

    setGeneratingPoster(true);
    try {
      const blob = await encodePosterFrame(video);
      if (!blob) {
        addToast('Não foi possível capturar este fotograma. Tente outro momento do vídeo.', 'error');
        return;
      }
      const ok = await uploadPoster(row.id, blob);
      if (!ok) {
        addToast('Não foi possível guardar a miniatura.', 'error');
        return;
      }
      addToast('Miniatura gerada.', 'success');
      setPreview(null);
      await load();
    } catch (error) {
      addToast(shortsErrorMessage(error), 'error');
    } finally {
      setGeneratingPoster(false);
    }
  }, [preview, addToast, load]);

  const toggleSuspension = useCallback(async (row: ShortsAdminRow) => {
    setBusyId(row.id);
    try {
      await setShortsPageSuspension(row.business_page_id, !row.page_suspended,
        row.page_suspended ? undefined : 'Suspenso pela moderação');
      addToast(row.page_suspended ? 'Publicação reativada.' : 'Publicação suspensa.', 'success');
      await load();
    } catch (error) {
      addToast(shortsErrorMessage(error), 'error');
    } finally {
      setBusyId(null);
    }
  }, [addToast, load]);

  const toggleGlobalFlag = useCallback(async (key: string, value: boolean) => {
    try {
      await updateShortsSettings({ [key]: value });
      addToast('Definição atualizada.', 'success');
      await load();
    } catch (error) {
      addToast(shortsErrorMessage(error), 'error');
    }
  }, [addToast, load]);

  const totals = overview.totals ?? {};
  const month = overview.month ?? {};
  const limits = (overview.limits ?? {}) as Record<string, boolean>;

  // `attention`: the figure turns the card orange while something waits for a person.
  const stats = useMemo(() => ([
    { label: 'Publicados', value: totals.published ?? 0, attention: false },
    { label: 'Por rever', value: totals.awaiting_moderation ?? 0, attention: true },
    { label: 'Em pipeline', value: totals.in_pipeline ?? 0, attention: false },
    { label: 'Falhados', value: totals.failed ?? 0, attention: false },
  ]), [totals]);

  return (
    <div className="dash-grid">
      {/* Cost and capacity: the numbers that answer "is this about to cost me money". */}
      {stats.map((stat, index) => (
        <DashCard key={stat.label} span={3} pair lift index={index} title={stat.label}
          tone={stat.attention && stat.value > 0 ? 'accent' : 'default'}>
          <DashFigure value={stat.value} />
        </DashCard>
      ))}

      <DashCard span={12} index={4} title="Armazenamento e custo">
        <div className="dc-tiles">
          {[
            { label: 'Total em R2', value: formatBytes(totals.storage_bytes) },
            { label: 'Enviado este mês', value: formatBytes(month.source_bytes) },
            { label: 'Tamanho médio', value: formatBytes(totals.avg_processed_bytes) },
            { label: 'Visualizações', value: String(totals.total_views ?? 0) },
          ].map((tile) => (
            <div key={tile.label} className="dash-tile dc-tile">
              <span className="dash-tile-label">{tile.label}</span>
              <span className="dash-figure dash-figure--sm">{tile.value}</span>
            </div>
          ))}
        </div>

        {overview.top_pages && overview.top_pages.length > 0 && (
          <div className="dc-divided dc-divided--rows">
            <ul className="dash-rows">
              {overview.top_pages.slice(0, 6).map((page) => (
                <li key={page.business_page_id} className="dash-row">
                  <span className="dash-row-main">
                    <span className="dash-row-title">{page.page_name ?? '—'}</span>
                    <span className="dash-row-desc">
                      {page.shorts} Shorts · {formatBytes(page.storage_bytes)} · {page.views} visualizações
                    </span>
                  </span>
                  {page.suspended && (
                    <span className="dash-chip dash-chip--bad">
                      <Ban size={12} aria-hidden="true" /> Suspenso
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </DashCard>

      {/* Staged rollout switches: the ones that are on are the active (ink) control. */}
      <DashCard span={12} index={5} title="Ativação por fases">
        <div className="dash-actions">
          {([
            ['shorts_enabled', 'Shorts ativos'],
            ['publishing_enabled', 'Publicação ativa'],
            ['auto_publish_after_moderation', 'Publicar sem revisão prévia'],
            ['sponsored_enabled', 'Shorts patrocinados'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => void toggleGlobalFlag(key, !limits[key])}
              className={limits[key] ? 'dash-btn dash-btn--ink' : 'dash-btn'}
              aria-pressed={Boolean(limits[key])}
            >
              {limits[key] ? <Check size={14} aria-hidden="true" /> : <X size={14} aria-hidden="true" />}
              {label}
            </button>
          ))}
        </div>
        {limits.auto_publish_after_moderation && (
          <p className="flex items-start gap-2 text-sm font-semibold text-error">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            Com esta opção ativa, novos Shorts ficam visíveis sem passarem pela fila de
            revisão. A validação técnica do ficheiro continua a ser feita sempre.
          </p>
        )}
      </DashCard>

      {/* Moderation queue */}
      <DashCard span={12} index={6} title="Moderação" description={`${total} resultado(s)`}
        action={(
          <button type="button" onClick={() => void load()} aria-label="Atualizar" className="dash-icon-btn">
            <RefreshCw size={14} aria-hidden="true" />
          </button>
        )}>
        <div className="dash-toolbar">
          <DashTabs label="Estado da moderação" role="tablist">
            {MODERATION_FILTERS.map((filter) => (
              <button key={filter.value} type="button" role="tab" className="dash-tab"
                aria-selected={moderationStatus === filter.value} onClick={() => setModerationStatus(filter.value)}>
                {filter.label}
              </button>
            ))}
          </DashTabs>
          <DashSearch value={search} onChange={setSearch} label="Procurar na legenda" placeholder="Procurar na legenda…" />
        </div>

        {loading ? (
          <div className="dash-skeleton" style={{ height: 240 }} />
        ) : rows.length === 0 ? (
          <p className="dash-empty">Nada para rever aqui.</p>
        ) : (
          <ul className="dash-rows">
            {rows.map((row) => (
              <li key={row.id} className="dash-row dash-row--wrap" style={{ alignItems: 'flex-start' }}>
                <span className="dash-row-main" style={{ gap: 6 }}>
                  <span className="dash-row-title">{row.caption || '(sem legenda)'}</span>
                  <span className="dash-row-desc dc-wrap">
                    {row.page_name ?? '—'} · {row.author_name ?? '—'} ·{' '}
                    {formatShortDuration(row.duration_seconds)} · {row.width}×{row.height} ·{' '}
                    {formatBytes(row.processed_size_bytes ?? row.source_size_bytes)}
                  </span>
                  <span className="dash-row-desc dc-wrap">
                    {row.status} / {row.moderation_status} · {row.views_count} visualizações ·{' '}
                    {row.impressions_count} impressões · qualidade {Number(row.quality_score).toFixed(3)} ·
                    fase {row.exploration_stage}
                  </span>
                  {row.pending_reports > 0 && (
                    <span className="flex">
                      <span className="dash-chip dash-chip--accent">
                        <AlertTriangle size={12} aria-hidden="true" />
                        {row.pending_reports} denúncia(s) por tratar
                      </span>
                    </span>
                  )}
                  {row.failure_reason && (
                    <span className="dash-row-desc dc-wrap">
                      <span className="font-semibold text-error">Falha: {row.failure_reason}</span>
                    </span>
                  )}
                  {row.moderation_reason && (
                    <span className="dash-row-desc dc-wrap">
                      Motivo: {row.moderation_reason}
                    </span>
                  )}
                </span>

                <span className="dash-row-actions">
                  <button type="button" className="dash-btn" onClick={() => void openPreview(row)}>
                    <Eye size={14} aria-hidden="true" /> Ver
                  </button>

                  {row.moderation_status !== 'approved' && (
                    <button type="button" className="dash-btn dash-btn--ink" disabled={busyId === row.id} onClick={() => void act(row, 'approve')}>
                      {busyId === row.id ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
                      Aprovar
                    </button>
                  )}

                  {row.moderation_status !== 'rejected' && row.moderation_status !== 'removed' && (
                    <button type="button" className="dash-btn" disabled={busyId === row.id} onClick={() => { setRejectFor(row); setRejectReason(''); }}>
                      <Trash2 size={14} aria-hidden="true" /> Recusar
                    </button>
                  )}

                  {(row.moderation_status === 'rejected' || row.moderation_status === 'removed') && (
                    <button type="button" className="dash-btn" disabled={busyId === row.id} onClick={() => void act(row, 'restore')}>
                      <RotateCcw size={14} aria-hidden="true" /> Repor
                    </button>
                  )}

                  {row.status === 'failed' && (
                    <button
                      type="button"
                      className="dash-btn"
                      disabled={busyId === row.id}
                      onClick={async () => {
                        setBusyId(row.id);
                        try {
                          await retryShortProcessing(row.id);
                          addToast('Reprocessamento agendado.', 'success');
                          await load();
                        } catch (error) {
                          addToast(shortsErrorMessage(error), 'error');
                        } finally {
                          setBusyId(null);
                        }
                      }}
                    >
                      <RefreshCw size={14} aria-hidden="true" /> Repetir
                    </button>
                  )}

                  <button type="button" className="dash-btn" disabled={busyId === row.id} onClick={() => void toggleSuspension(row)}>
                    <Ban size={14} aria-hidden="true" />
                    {row.page_suspended ? 'Reativar página' : 'Suspender página'}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </DashCard>

      {/* Preview */}
      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={() => setPreview(null)}>
          <div className="dash-card dc-preview" onClick={(event) => event.stopPropagation()}>
            <video
              ref={previewVideoRef}
              src={mediaSrc(preview.url)}
              controls
              autoPlay
              playsInline
              crossOrigin="anonymous"
            />

            {/* Repairing a missing thumbnail. Only offered when there is none: the frame is
                taken from the video ALREADY playing here, so no re-upload and no second
                download — and it is the one place a moderator is already looking at the
                content they are about to illustrate. */}
            {!preview.row.poster_path && (
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  disabled={generatingPoster}
                  onClick={generatePoster}
                  className="dash-btn dash-btn--ink"
                >
                  {generatingPoster ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}
                  {generatingPoster ? 'A gerar miniatura…' : 'Gerar miniatura a partir deste fotograma'}
                </button>
                <p className="dash-card-desc">
                  Este Short não tem miniatura. Avance o vídeo até ao fotograma que quer usar
                  e clique aqui.
                </p>
              </div>
            )}

            <button type="button" onClick={() => setPreview(null)} className="dash-btn">
              Fechar
            </button>
          </div>
        </div>
      )}

      {/* Rejection reason. The reason reaches the creator as a notification, so it is
          required rather than optional — "rejected, no explanation" is a support ticket. */}
      {rejectFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="ui-liquid-dialog dc-dialog w-full max-w-md p-6">
            <h3 className="dash-card-title">Recusar Short</h3>
            <p className="dash-card-desc">
              O motivo é enviado ao autor por notificação.
            </p>
            <textarea
              value={rejectReason}
              onChange={(event) => setRejectReason(event.target.value.slice(0, 2000))}
              rows={3}
              aria-label="Motivo da recusa"
              placeholder="Motivo da recusa…"
              className="dash-textarea mt-4"
            />
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => { setRejectFor(null); setRejectReason(''); }}
                className="dash-btn flex-1"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!rejectReason.trim()}
                onClick={() => void act(rejectFor, 'reject', rejectReason.trim())}
                className="dash-btn dash-btn--ink flex-1"
              >
                Recusar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ShortsAdminPanel;
