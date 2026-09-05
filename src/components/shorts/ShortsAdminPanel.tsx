import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Ban, Check, Eye, HardDrive, Loader2, RefreshCw, RotateCcw, Search, Trash2, X,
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
import { Skeleton } from '../ui/Skeleton';
import { cn } from '../../lib/utils';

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

  const stats = useMemo(() => ([
    { label: 'Publicados', value: totals.published ?? 0 },
    { label: 'Por rever', value: totals.awaiting_moderation ?? 0 },
    { label: 'Em pipeline', value: totals.in_pipeline ?? 0 },
    { label: 'Falhados', value: totals.failed ?? 0 },
  ]), [totals]);

  return (
    <div className="flex flex-col gap-8">
      {/* Cost and capacity: the numbers that answer "is this about to cost me money". */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-sm border border-border bg-surface p-8">
            <div className="mb-1 text-3xl font-semibold text-foreground">{stat.value}</div>
            <div className="text-sm font-semibold text-muted-foreground">{stat.label}</div>
          </div>
        ))}
      </div>

      <div className="rounded-sm border border-border bg-surface p-4">
        <div className="mb-3 flex items-center gap-2">
          <HardDrive size={16} className="text-accent" />
          <h3 className="text-sm font-semibold text-foreground">Armazenamento e custo</h3>
        </div>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <div>
            <p className="text-xs font-bold text-muted-foreground">Total em R2</p>
            <p className="text-sm font-semibold text-foreground">{formatBytes(totals.storage_bytes)}</p>
          </div>
          <div>
            <p className="text-xs font-bold text-muted-foreground">Enviado este mês</p>
            <p className="text-sm font-semibold text-foreground">{formatBytes(month.source_bytes)}</p>
          </div>
          <div>
            <p className="text-xs font-bold text-muted-foreground">Tamanho médio</p>
            <p className="text-sm font-semibold text-foreground">{formatBytes(totals.avg_processed_bytes)}</p>
          </div>
          <div>
            <p className="text-xs font-bold text-muted-foreground">Visualizações</p>
            <p className="text-sm font-semibold text-foreground">{totals.total_views ?? 0}</p>
          </div>
        </div>

        {overview.top_pages && overview.top_pages.length > 0 && (
          <div className="mt-4 divide-y divide-border border-t border-border">
            {overview.top_pages.slice(0, 6).map((page) => (
              <div key={page.business_page_id} className="flex items-center justify-between p-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">{page.page_name ?? '—'}</p>
                  <p className="mt-0.5 text-xs font-bold text-muted-foreground">
                    {page.shorts} Shorts · {formatBytes(page.storage_bytes)} · {page.views} visualizações
                  </p>
                </div>
                {page.suspended && (
                  <span className="flex items-center gap-1 rounded-sm border border-border bg-surface-2 px-2 py-1 text-xs font-bold text-muted-foreground">
                    <Ban size={12} /> Suspenso
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Staged rollout switches. */}
      <div className="rounded-sm border border-border bg-surface p-4">
        <h3 className="mb-3 text-sm font-semibold text-foreground">Ativação por fases</h3>
        <div className="flex flex-wrap gap-2">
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
              className={cn(
                'flex items-center gap-1.5 rounded-sm border px-3 py-2 text-xs font-semibold transition-colors',
                limits[key]
                  ? 'border-accent bg-accent/10 text-accent'
                  : 'border-border bg-surface-2 text-muted-foreground hover:text-foreground'
              )}
              aria-pressed={Boolean(limits[key])}
            >
              {limits[key] ? <Check size={12} /> : <X size={12} />}
              {label}
            </button>
          ))}
        </div>
        {limits.auto_publish_after_moderation && (
          <p className="mt-3 flex items-start gap-2 text-xs font-bold text-muted-foreground">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            Com esta opção ativa, novos Shorts ficam visíveis sem passarem pela fila de
            revisão. A validação técnica do ficheiro continua a ser feita sempre.
          </p>
        )}
      </div>

      {/* Moderation queue */}
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {MODERATION_FILTERS.map((filter) => (
            <button
              key={filter.value}
              type="button"
              onClick={() => setModerationStatus(filter.value)}
              className={cn(
                'rounded-sm border px-3 py-2 text-xs font-semibold transition-colors',
                moderationStatus === filter.value
                  ? 'border-accent bg-accent text-accent-foreground'
                  : 'border-border bg-surface text-muted-foreground hover:text-foreground'
              )}
            >
              {filter.label}
            </button>
          ))}
          <div className="ml-auto flex items-center gap-2">
            <div className="flex items-center gap-2 rounded-sm border border-border bg-surface px-3 py-2">
              <Search size={14} className="text-muted-foreground" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Procurar na legenda…"
                className="w-40 bg-transparent text-sm font-semibold text-foreground outline-none placeholder:text-muted-foreground"
              />
            </div>
            <button
              type="button"
              onClick={() => void load()}
              aria-label="Atualizar"
              className="flex h-9 w-9 items-center justify-center rounded-sm border border-border bg-surface text-muted-foreground transition-colors hover:text-foreground"
            >
              <RefreshCw size={14} />
            </button>
          </div>
        </div>

        <p className="text-xs font-bold text-muted-foreground">{total} resultado(s)</p>

        {loading ? (
          <div className="flex flex-col gap-2">
            {[0, 1, 2].map((index) => (
              <div key={index} className="flex items-center justify-between rounded-sm border border-border bg-surface p-4">
                <div className="space-y-2">
                  <Skeleton className="h-4 w-48" />
                  <Skeleton className="h-3 w-32" />
                </div>
                <Skeleton className="h-8 w-24" />
              </div>
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="rounded-sm border border-border bg-surface p-8 text-center">
            <p className="text-sm font-semibold text-muted-foreground">Nada para rever aqui.</p>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {rows.map((row) => (
              <div key={row.id} className="rounded-sm border border-border bg-surface p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-foreground">
                      {row.caption || '(sem legenda)'}
                    </p>
                    <p className="mt-1 text-xs font-bold text-muted-foreground">
                      {row.page_name ?? '—'} · {row.author_name ?? '—'} ·{' '}
                      {formatShortDuration(row.duration_seconds)} · {row.width}×{row.height} ·{' '}
                      {formatBytes(row.processed_size_bytes ?? row.source_size_bytes)}
                    </p>
                    <p className="mt-1 text-xs font-bold text-muted-foreground">
                      {row.status} / {row.moderation_status} · {row.views_count} visualizações ·{' '}
                      {row.impressions_count} impressões · qualidade {Number(row.quality_score).toFixed(3)} ·
                      fase {row.exploration_stage}
                    </p>
                    {row.pending_reports > 0 && (
                      <p className="mt-1 flex items-center gap-1 text-xs font-bold text-foreground">
                        <AlertTriangle size={12} />
                        {row.pending_reports} denúncia(s) por tratar
                      </p>
                    )}
                    {row.failure_reason && (
                      <p className="mt-1 text-xs font-bold text-muted-foreground">
                        Falha: {row.failure_reason}
                      </p>
                    )}
                    {row.moderation_reason && (
                      <p className="mt-1 text-xs font-bold text-muted-foreground">
                        Motivo: {row.moderation_reason}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void openPreview(row)}
                      className="flex items-center gap-1 rounded-sm border border-border bg-surface-2 px-2.5 py-2 text-xs font-semibold text-foreground transition-colors hover:border-accent/40"
                    >
                      <Eye size={12} /> Ver
                    </button>

                    {row.moderation_status !== 'approved' && (
                      <button
                        type="button"
                        disabled={busyId === row.id}
                        onClick={() => void act(row, 'approve')}
                        className="flex items-center gap-1 rounded-sm border border-accent bg-accent px-2.5 py-2 text-xs font-semibold text-accent-foreground transition-all active:scale-95 disabled:opacity-60"
                      >
                        {busyId === row.id ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                        Aprovar
                      </button>
                    )}

                    {row.moderation_status !== 'rejected' && row.moderation_status !== 'removed' && (
                      <button
                        type="button"
                        disabled={busyId === row.id}
                        onClick={() => { setRejectFor(row); setRejectReason(''); }}
                        className="flex items-center gap-1 rounded-sm border border-border bg-surface-2 px-2.5 py-2 text-xs font-semibold text-foreground transition-colors hover:border-accent/40 disabled:opacity-60"
                      >
                        <Trash2 size={12} /> Recusar
                      </button>
                    )}

                    {(row.moderation_status === 'rejected' || row.moderation_status === 'removed') && (
                      <button
                        type="button"
                        disabled={busyId === row.id}
                        onClick={() => void act(row, 'restore')}
                        className="flex items-center gap-1 rounded-sm border border-border bg-surface-2 px-2.5 py-2 text-xs font-semibold text-foreground transition-colors hover:border-accent/40 disabled:opacity-60"
                      >
                        <RotateCcw size={12} /> Repor
                      </button>
                    )}

                    {row.status === 'failed' && (
                      <button
                        type="button"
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
                        className="flex items-center gap-1 rounded-sm border border-border bg-surface-2 px-2.5 py-2 text-xs font-semibold text-foreground transition-colors hover:border-accent/40 disabled:opacity-60"
                      >
                        <RefreshCw size={12} /> Repetir
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={busyId === row.id}
                      onClick={() => void toggleSuspension(row)}
                      className="flex items-center gap-1 rounded-sm border border-border bg-surface-2 px-2.5 py-2 text-xs font-semibold text-foreground transition-colors hover:border-accent/40 disabled:opacity-60"
                    >
                      <Ban size={12} />
                      {row.page_suspended ? 'Reativar página' : 'Suspender página'}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Preview */}
      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={() => setPreview(null)}>
          <div className="flex flex-col gap-3" onClick={(event) => event.stopPropagation()}>
            <video
              ref={previewVideoRef}
              src={preview.url}
              controls
              autoPlay
              playsInline
              crossOrigin="anonymous"
              className="max-h-[75vh] w-auto rounded-sm border border-border bg-black"
            />

            {/* Repairing a missing thumbnail. Only offered when there is none: the frame is
                taken from the video ALREADY playing here, so no re-upload and no second
                download — and it is the one place a moderator is already looking at the
                content they are about to illustrate. */}
            {!preview.row.poster_path && (
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  disabled={generatingPoster}
                  onClick={generatePoster}
                  className="flex items-center justify-center gap-2 rounded-sm border border-accent/20 bg-accent px-4 py-2.5 text-xs font-semibold text-accent-foreground transition-opacity hover:opacity-90 disabled:opacity-40"
                >
                  {generatingPoster ? <Loader2 size={13} className="animate-spin" /> : null}
                  {generatingPoster ? 'A gerar miniatura…' : 'Gerar miniatura a partir deste fotograma'}
                </button>
                <p className="text-[11px] font-semibold leading-snug text-muted-foreground">
                  Este Short não tem miniatura. Avance o vídeo até ao fotograma que quer usar
                  e clique aqui.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setPreview(null)}
              className="rounded-sm border border-border bg-surface px-4 py-2.5 text-xs font-semibold text-foreground"
            >
              Fechar
            </button>
          </div>
        </div>
      )}

      {/* Rejection reason. The reason reaches the creator as a notification, so it is
          required rather than optional — "rejected, no explanation" is a support ticket. */}
      {rejectFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-sm border border-border bg-surface p-6">
            <h3 className="text-base font-semibold text-foreground">Recusar Short</h3>
            <p className="mt-1 text-sm font-semibold text-muted-foreground">
              O motivo é enviado ao autor por notificação.
            </p>
            <textarea
              value={rejectReason}
              onChange={(event) => setRejectReason(event.target.value.slice(0, 2000))}
              rows={3}
              placeholder="Motivo da recusa…"
              className="mt-4 w-full resize-none rounded-sm border border-border bg-surface-2 px-3 py-2.5 text-sm font-semibold text-foreground placeholder:text-muted-foreground"
            />
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => { setRejectFor(null); setRejectReason(''); }}
                className="flex-1 rounded-sm border border-border bg-surface-2 px-4 py-3 text-xs font-semibold text-foreground"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!rejectReason.trim()}
                onClick={() => void act(rejectFor, 'reject', rejectReason.trim())}
                className="flex-1 rounded-sm border border-accent bg-accent px-4 py-3 text-xs font-semibold text-accent-foreground disabled:opacity-60"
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
