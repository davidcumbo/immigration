/**
 * Paths — admin observability panel.
 *
 * Mounted by AdminPage at `?tab=paths`, the same way ShortsAdminPanel and
 * AdminFinancialDashboard are. It reuses that page's authorization, layout, navigation and
 * design tokens rather than introducing a second admin surface.
 *
 * WHAT THIS IS FOR: deciding whether the intent thresholds are calibrated, and — more
 * urgently — whether the engine is starved of content rather than badly tuned. Those two
 * failures look identical from outside (nobody reaches HIGH) and have opposite fixes, so
 * the Calibration and Coverage sections are placed adjacent and are meant to be read
 * together.
 *
 * WHAT THIS IS NOT: a way to look at what any individual watched. Every number here is an
 * aggregate and no user id is fetched (§29).
 */

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, Compass, Loader2 } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { queryKeys } from '../../lib/queryKeys';
import { financialQueryOptions } from '../../lib/queryOptions';
import { cn } from '../../lib/utils';
import {
  asPercent,
  coverageLabel,
  fetchPathsCoverage,
  fetchPathsBreakdown,
  fetchPathsDistanceToHigh,
  fetchPathsFunnel,
  fetchPathsOverview,
  fetchPathsPerformance,
  runPathsEnrichment,
  type PathsAdminRange,
} from '../../lib/paths/pathsAdminClient';

const RANGES: Array<{ value: PathsAdminRange; labelKey: string; fallback: string }> = [
  { value: 1, labelKey: 'pathsRange24h', fallback: '24 horas' },
  { value: 7, labelKey: 'pathsRange7d', fallback: '7 dias' },
  { value: 30, labelKey: 'pathsRange30d', fallback: '30 dias' },
];

/** One headline number. Static shell — renders immediately, value fills in (§35). */
function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
}) {
  return (
    <div className="bg-surface border border-border rounded-sm p-4">
      <div className="text-3xl font-semibold mb-1 tabular-nums">{value}</div>
      <div className="text-muted-foreground text-sm font-semibold">{label}</div>
      {hint && <div className="text-xs font-bold text-muted-foreground/70 mt-1">{hint}</div>}
    </div>
  );
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mb-10">
      <h3 className="text-sm font-semibold text-foreground mb-1">{title}</h3>
      {description && (
        <p className="text-xs font-bold text-muted-foreground mb-3">{description}</p>
      )}
      {children}
    </section>
  );
}

function Table({
  headers,
  children,
}: {
  headers: string[];
  children: React.ReactNode;
}) {
  return (
    // Wide tables scroll inside their own container so the admin page never scrolls
    // horizontally on a phone.
    <div className="bg-surface border border-border rounded-sm overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border">
            {headers.map((h) => (
              <th
                key={h}
                className="text-left px-3 py-2 text-xs font-bold text-muted-foreground whitespace-nowrap"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">{children}</tbody>
      </table>
    </div>
  );
}

export function PathsAdminPanel() {
  const { t } = useLanguage();
  const { session } = useAuth();
  const viewerId = session?.user.id;
  const [range, setRange] = useState<PathsAdminRange>(30);

  // financialQueryOptions: always stale, revalidate on mount. Operational dashboards
  // should never show a cached number that quietly went out of date.
  const opts = financialQueryOptions();

  const overview = useQuery({
    ...opts,
    queryKey: [...queryKeys.paths.adminOverview(viewerId, range), 'overview'],
    queryFn: () => fetchPathsOverview(range),
  });
  const distance = useQuery({
    ...opts,
    queryKey: [...queryKeys.paths.adminOverview(viewerId, 0), 'distance'],
    queryFn: fetchPathsDistanceToHigh,
  });
  const breakdown = useQuery({
    ...opts,
    queryKey: [...queryKeys.paths.adminOverview(viewerId, range), 'breakdown'],
    queryFn: () => fetchPathsBreakdown(range),
  });
  const performance = useQuery({
    ...opts,
    queryKey: [...queryKeys.paths.adminOverview(viewerId, range), 'performance'],
    queryFn: () => fetchPathsPerformance(range, 25, 0),
  });
  const coverage = useQuery({
    ...opts,
    queryKey: [...queryKeys.paths.adminOverview(viewerId, 0), 'coverage'],
    queryFn: fetchPathsCoverage,
  });
  const funnel = useQuery({
    ...opts,
    queryKey: [...queryKeys.paths.adminOverview(viewerId, range), 'funnel'],
    queryFn: () => fetchPathsFunnel(range),
  });

  const o = overview.data;
  const d = distance.data;
  const c = coverage.data;

  const [enriching, setEnriching] = useState(false);
  const [enrichResult, setEnrichResult] = useState<string | null>(null);

  /**
   * Fetches missing video titles, then refreshes the coverage numbers.
   *
   * Deliberately not a mutation with optimistic state: the run makes one outbound request
   * per video and its real outcome (how many resolved, how many were deleted or private)
   * is the whole point, so the reported counts come back from the server.
   */
  const runEnrichment = async () => {
    setEnriching(true);
    setEnrichResult(null);
    try {
      const result = await runPathsEnrichment(25);
      setEnrichResult(
        `${result.stored} ${t('pathsEnrichStored') || 'títulos obtidos'}` +
          (result.failed > 0
            ? `, ${result.failed} ${t('pathsEnrichUnavailable') || 'indisponíveis'}`
            : '')
      );
      await Promise.all([coverage.refetch(), overview.refetch()]);
    } catch (error) {
      setEnrichResult(
        error instanceof Error ? error.message : t('pathsAdminError') || 'Falhou.'
      );
    } finally {
      setEnriching(false);
    }
  };

  /**
   * The headline diagnosis.
   *
   * This is the panel's whole reason for existing, so it is computed once and stated in
   * plain language at the top rather than left for the reader to infer from six tables.
   */
  const diagnosis = useMemo(() => {
    if (!d || !c) return null;
    const noVideos = c.path_coverage.none;
    const totalPaths = c.path_coverage.total_paths;
    const classified = c.totals.classified;

    // Content starvation dominates every other explanation: with almost no classified
    // video there is nothing for the engine to accumulate evidence from, and no threshold
    // change would help.
    if (classified < 10 || noVideos > totalPaths * 0.5) {
      return {
        tone: 'content' as const,
        titleKey: 'pathsDiagContentTitle',
        titleFallback: 'O motor está limitado pelo conteúdo, não pelos limiares',
        bodyFallback:
          `Só ${classified} vídeos classificados e ${noVideos} de ${totalPaths} Paths sem qualquer vídeo. ` +
          'Publicar vídeos com títulos descritivos é o que desbloqueia a inferência — mexer nos limiares não.',
      };
    }
    if (d.buckets.total === 0) {
      return {
        tone: 'nodata' as const,
        titleKey: 'pathsDiagNoDataTitle',
        titleFallback: 'Ainda sem sinais suficientes para avaliar a calibração',
        bodyFallback:
          'Nenhum utilizador gerou ainda intenção registada. Volta quando houver atividade.',
      };
    }
    if (d.buckets.high === 0 && d.buckets.b75_99 > 0) {
      return {
        tone: 'threshold' as const,
        titleKey: 'pathsDiagThresholdTitle',
        titleFallback: 'Há utilizadores perto de HIGH sem lá chegar',
        bodyFallback:
          `${d.buckets.b75_99} intenções estão acima de 75% do limiar. ` +
          'Vale a pena rever a calibração com estes dados reais.',
      };
    }
    return {
      tone: 'ok' as const,
      titleKey: 'pathsDiagOkTitle',
      titleFallback: 'O motor está a produzir intenção',
      bodyFallback: `${d.buckets.high} intenções em HIGH de ${d.buckets.total} no total.`,
    };
  }, [d, c]);

  const distanceChart = useMemo(() => {
    if (!d) return [];
    return [
      { name: '0-25%', value: d.buckets.b0_25 },
      { name: '25-50%', value: d.buckets.b25_50 },
      { name: '50-75%', value: d.buckets.b50_75 },
      { name: '75-99%', value: d.buckets.b75_99 },
      { name: 'HIGH', value: d.buckets.high },
    ];
  }, [d]);

  const anyError = overview.error || distance.error || coverage.error;

  return (
    <div>
      {/* Range selector. Static, always interactive, never blocked by a pending query. */}
      <div className="flex items-center gap-2 mb-6">
        {RANGES.map((r) => (
          <button
            key={r.value}
            type="button"
            onClick={() => setRange(r.value)}
            className={cn(
              'px-3 py-1.5 text-xs font-semibold rounded-sm border transition-colors',
              range === r.value
                ? 'bg-accent text-accent-foreground border-accent'
                : 'bg-surface text-muted-foreground border-border hover:text-foreground'
            )}
          >
            {t(r.labelKey) || r.fallback}
          </button>
        ))}
        {(overview.isFetching || coverage.isFetching) && (
          <Loader2 size={14} className="animate-spin text-muted-foreground ml-1" />
        )}
      </div>

      {anyError && (
        <div className="mb-6 flex items-start gap-2 p-3 bg-surface border border-border rounded-sm">
          <AlertTriangle size={16} className="text-accent shrink-0 mt-0.5" />
          <p className="text-sm font-semibold text-foreground">
            {t('pathsAdminError') || 'Não foi possível carregar parte das métricas.'}
          </p>
        </div>
      )}

      {/* THE DIAGNOSIS — stated plainly, before any table. */}
      {diagnosis && (
        <div
          className={cn(
            'mb-8 p-4 rounded-sm border',
            diagnosis.tone === 'ok'
              ? 'bg-accent/10 border-accent/20'
              : 'bg-surface border-border'
          )}
        >
          <div className="flex items-start gap-3">
            <Compass size={18} className="text-accent shrink-0 mt-0.5" />
            <div>
              <p className="text-base font-semibold text-foreground mb-1">
                {t(diagnosis.titleKey) || diagnosis.titleFallback}
              </p>
              <p className="text-sm font-semibold text-muted-foreground leading-relaxed">
                {diagnosis.bodyFallback}
              </p>
            </div>
          </div>
        </div>
      )}

      <Section
        title={t('pathsAdminSignals') || 'Sinais'}
        description={
          t('pathsAdminSignalsDesc') ||
          'Se estes números forem zero, a ingestão não está a chegar à base de dados.'
        }
      >
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Stat label={t('pathsSignalsToday') || 'Sinais hoje'} value={o?.signals.today ?? '—'} />
          <Stat label={t('pathsSignals7d') || 'Sinais (7 dias)'} value={o?.signals.last_7d ?? '—'} />
          <Stat
            label={t('pathsActiveUsers') || 'Utilizadores ativos'}
            value={o?.signals.active_users ?? '—'}
          />
          <Stat
            label={t('pathsTotalIntents') || 'Intenções registadas'}
            value={o?.intent.total_intents ?? '—'}
          />
        </div>
      </Section>

      <Section
        title={t('pathsAdminIntent') || 'Distribuição de confiança'}
        description={
          t('pathsAdminIntentDesc') ||
          'LOW é interno, MEDIUM influencia o ranking em silêncio, HIGH pode mostrar um Path personalizado.'
        }
      >
        <div className="grid grid-cols-3 gap-4">
          <Stat
            label="LOW"
            value={o?.intent.low_users ?? '—'}
            hint={t('pathsUsersLabel') || 'utilizadores'}
          />
          <Stat
            label="MEDIUM"
            value={o?.intent.medium_users ?? '—'}
            hint={t('pathsUsersLabel') || 'utilizadores'}
          />
          <Stat
            label="HIGH"
            value={o?.intent.high_users ?? '—'}
            hint={t('pathsUsersLabel') || 'utilizadores'}
          />
        </div>
      </Section>

      {/* CALIBRATION — read together with Coverage below. */}
      <Section
        title={t('pathsAdminDistance') || 'Distância até HIGH'}
        description={
          t('pathsAdminDistanceDesc') ||
          'Onde estão realmente as intenções em relação ao limiar. Se estiverem todas em 0-25%, o limiar não é o problema.'
        }
      >
        <div className="bg-surface border border-border rounded-sm p-4 mb-4">
          <div style={{ width: '100%', height: 200 }}>
            <ResponsiveContainer>
              <BarChart data={distanceChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.1} />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} stroke="currentColor" opacity={0.6} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} stroke="currentColor" opacity={0.6} />
                <Tooltip
                  contentStyle={{
                    background: 'var(--color-surface, #fff)',
                    border: '1px solid var(--color-border, #ddd)',
                    borderRadius: 2,
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="value" radius={[2, 2, 0, 0]}>
                  {distanceChart.map((entry) => (
                    <Cell
                      key={entry.name}
                      className={entry.name === 'HIGH' ? 'fill-accent' : 'fill-muted-foreground'}
                      opacity={entry.name === 'HIGH' ? 1 : 0.45}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-4">
          <Stat label="média" value={d?.effective_score.avg ?? '—'} />
          <Stat label="p50" value={d?.effective_score.p50 ?? '—'} />
          <Stat label="p75" value={d?.effective_score.p75 ?? '—'} />
          <Stat label="p90" value={d?.effective_score.p90 ?? '—'} />
          <Stat label="máx" value={d?.effective_score.max ?? '—'} />
        </div>

        {/* Which condition is blocking — the field that separates "tune the threshold"
            from "publish more videos". */}
        {d && (
          <Table
            headers={[
              t('pathsBlockedBy') || 'Bloqueado por',
              t('pathsIntentsLabel') || 'Intenções',
            ]}
          >
            <tr>
              <td className="px-3 py-2 font-semibold text-foreground">
                {t('pathsBlockedScore') || 'Score insuficiente'}
              </td>
              <td className="px-3 py-2 tabular-nums">{d.blockers.blocked_by_score}</td>
            </tr>
            <tr>
              <td className="px-3 py-2 font-semibold text-foreground">
                {t('pathsBlockedSignals') || 'Poucos sinais'}
              </td>
              <td className="px-3 py-2 tabular-nums">{d.blockers.blocked_by_signals}</td>
            </tr>
            <tr>
              <td className="px-3 py-2 font-semibold text-foreground">
                {t('pathsBlockedEntities') || 'Poucos vídeos distintos'}
              </td>
              <td className="px-3 py-2 tabular-nums">{d.blockers.blocked_by_entities}</td>
            </tr>
          </Table>
        )}

        {/* Read-only configuration (§17). Deliberately not editable here: the secure
            editing path is paths_admin_update_settings, and V1 wants data before
            recalibration. */}
        {d && (
          <p className="text-xs font-bold text-muted-foreground mt-3">
            {t('pathsThresholdsLabel') || 'Configuração atual (só leitura)'}: HIGH ≥{' '}
            {d.thresholds.high} · {t('pathsMinSignals') || 'sinais'} ≥ {d.thresholds.min_signals} ·{' '}
            {t('pathsMinVideos') || 'vídeos distintos'} ≥ {d.thresholds.min_entities} · MEDIUM ≥{' '}
            {d.thresholds.medium} · k = {d.thresholds.confidence_k} ·{' '}
            {t('pathsHalfLife') || 'meia-vida'} {d.thresholds.half_life_days}d ·{' '}
            {t('pathsCooldown') || 'cooldown'} {d.thresholds.dismiss_cooldown_days}d
          </p>
        )}
      </Section>

      {/* COVERAGE — the other half of the calibration answer. */}
      <Section
        title={t('pathsAdminCoverage') || 'Cobertura de conteúdo'}
        description={
          t('pathsAdminCoverageDesc') ||
          'A inferência precisa de vídeos variados. Esta secção mostra se o problema é falta de conteúdo.'
        }
      >
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
          <Stat
            label={t('pathsClassifiedVideos') || 'Vídeos classificados'}
            value={c?.totals.classified ?? '—'}
          />
          <Stat
            label={t('pathsWithDestination') || 'Com destino'}
            value={c?.totals.with_destination ?? '—'}
          />
          <Stat
            label={t('pathsNoSignalVideos') || 'Sem correspondência'}
            value={c?.totals.no_signal ?? '—'}
            hint={t('pathsNoSignalHint') || 'têm texto, faltam keywords'}
          />
          <Stat
            label={t('pathsPathsNoVideos') || 'Paths sem vídeos'}
            value={c ? `${c.path_coverage.none}/${c.path_coverage.total_paths}` : '—'}
          />
        </div>

        {/*
          Enrichment. Separated from the counters above because it is the ACTION that fixes
          the most common cause of an empty content graph: a video post whose author pasted
          an embed and no text at all, leaving the classifier nothing to read.
        */}
        <div className="bg-surface border border-border rounded-sm p-4 mb-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground mb-1">
                {t('pathsEnrichTitle') || 'Metadados do YouTube'}
              </p>
              <p className="text-xs font-bold text-muted-foreground leading-relaxed max-w-xl">
                {t('pathsEnrichDesc') ||
                  'Vídeos sem título nem texto não podem ser classificados. Isto vai buscar o título real ao YouTube (endpoint público, sem API key) e guarda-o à parte — o post do autor não é alterado.'}
              </p>
              {c && (
                <p className="text-xs font-bold text-muted-foreground mt-2">
                  {c.totals.enriched} {t('pathsEnriched') || 'enriquecidos'} ·{' '}
                  {c.totals.awaiting_enrichment} {t('pathsAwaiting') || 'por processar'} ·{' '}
                  {c.totals.no_text_at_all} {t('pathsNoText') || 'sem texto nenhum'}
                  {c.totals.enrichment_failed > 0 &&
                    ` · ${c.totals.enrichment_failed} ${t('pathsEnrichFailed') || 'falharam'}`}
                </p>
              )}
              {enrichResult && (
                <p className="text-xs font-bold text-accent mt-2">{enrichResult}</p>
              )}
            </div>

            <button
              type="button"
              onClick={runEnrichment}
              disabled={enriching || !c || c.totals.awaiting_enrichment === 0}
              className="shrink-0 flex items-center justify-center gap-2 px-4 py-3 bg-accent text-accent-foreground border border-accent font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90 disabled:opacity-40 disabled:active:scale-100"
            >
              {enriching && <Loader2 size={14} className="animate-spin" />}
              {t('pathsEnrichRun') || 'Buscar títulos'}
            </button>
          </div>
        </div>

        {c && c.by_destination.length > 0 && (
          <div className="mb-4">
            <Table
              headers={[
                t('pathsDestination') || 'Destino',
                t('pathsTopic_visa') || 'Vistos',
                t('pathsTopic_documents') || 'Documentos',
                t('pathsTopic_jobs') || 'Trabalho',
                t('pathsTopic_accommodation') || 'Alojamento',
                t('pathsTopic_cost_of_living') || 'Custo de vida',
                'Total',
              ]}
            >
              {c.by_destination.map((row) => (
                <tr key={row.destination}>
                  <td className="px-3 py-2 font-semibold text-foreground whitespace-nowrap">
                    {row.destination}
                  </td>
                  <td className="px-3 py-2 tabular-nums">{row.visa}</td>
                  <td className="px-3 py-2 tabular-nums">{row.documents}</td>
                  <td className="px-3 py-2 tabular-nums">{row.work}</td>
                  <td className="px-3 py-2 tabular-nums">{row.housing}</td>
                  <td className="px-3 py-2 tabular-nums">{row.cost_of_living}</td>
                  <td className="px-3 py-2 tabular-nums font-semibold">{row.total}</td>
                </tr>
              ))}
            </Table>
          </div>
        )}

        {c && c.path_coverage.weakest.length > 0 && (
          <Table
            headers={[
              t('pathsPath') || 'Path',
              t('pathsDestination') || 'Destino',
              t('pathsVideos') || 'Vídeos',
              t('pathsCoverage') || 'Cobertura',
            ]}
          >
            {c.path_coverage.weakest.map((row) => {
              const label = coverageLabel(row.videos, c.path_coverage.thresholds);
              return (
                <tr key={row.slug}>
                  <td className="px-3 py-2 font-semibold text-foreground">{row.title_pt}</td>
                  <td className="px-3 py-2 text-muted-foreground">{row.destination ?? '—'}</td>
                  <td className="px-3 py-2 tabular-nums">{row.videos}</td>
                  <td className="px-3 py-2">
                    <span
                      className={cn(
                        'text-xs font-bold px-2 py-1 rounded-sm border',
                        label.tone === 'good'
                          ? 'bg-accent/10 text-accent border-accent/20'
                          : 'bg-surface-2 text-muted-foreground border-border'
                      )}
                    >
                      {t(label.key) || label.key}
                    </span>
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
      </Section>

      <Section
        title={t('pathsAdminSurfaces') || 'Superfícies'}
        description={
          t('pathsAdminSurfacesDesc') ||
          'Temático e personalizado são contados em separado: um clique numa etiqueta de tema não é o mesmo que aceitar uma inferência.'
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-surface border border-border rounded-sm p-4">
            <p className="text-sm font-semibold text-foreground mb-2">
              {t('pathsThematic') || 'Path temático'}
            </p>
            <p className="text-xs font-bold text-muted-foreground">
              {o?.surfaces.contextual.impressions ?? '—'} impressões ·{' '}
              {o?.surfaces.contextual.opens ?? '—'} aberturas
            </p>
            <p className="text-3xl font-semibold mt-2 tabular-nums">
              {asPercent(o?.surfaces.contextual.ctr)}
            </p>
          </div>
          <div className="bg-surface border border-border rounded-sm p-4">
            <p className="text-sm font-semibold text-foreground mb-2">
              {t('pathsPersonalized') || 'Path personalizado'}
            </p>
            <p className="text-xs font-bold text-muted-foreground">
              {o?.surfaces.personalized.impressions ?? '—'} impressões ·{' '}
              {o?.surfaces.personalized.dismissals ?? '—'} dispensas
            </p>
            <p className="text-3xl font-semibold mt-2 tabular-nums">
              {asPercent(o?.surfaces.personalized.ctr)}
            </p>
          </div>
          <div className="bg-surface border border-border rounded-sm p-4">
            <p className="text-sm font-semibold text-foreground mb-2">
              {t('pathsRelatedVideos') || 'Vídeos relacionados'}
            </p>
            <p className="text-xs font-bold text-muted-foreground">
              {o?.surfaces.related_videos.impressions ?? '—'} impressões ·{' '}
              {o?.surfaces.related_videos.clicks ?? '—'} cliques
            </p>
            <p className="text-3xl font-semibold mt-2 tabular-nums">
              {asPercent(o?.surfaces.related_videos.ctr)}
            </p>
          </div>
        </div>
      </Section>

      <Section
        title={t('pathsAdminFunnel') || 'Funil'}
        description={
          t('pathsAdminFunnelDesc') ||
          'Contado em pessoas distintas, não em eventos.'
        }
      >
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-4">
          <Stat label={t('pathsFunnelImpression') || 'Viram'} value={funnel.data?.funnel.impression ?? '—'} />
          <Stat label={t('pathsFunnelOpen') || 'Abriram'} value={funnel.data?.funnel.open ?? '—'} />
          <Stat label={t('pathsFunnelContent') || 'Clicaram conteúdo'} value={funnel.data?.funnel.content_interaction ?? '—'} />
          <Stat label={t('pathsFunnelAction') || 'Clicaram ação'} value={funnel.data?.funnel.action_click ?? '—'} />
          <Stat label={t('pathsFunnelModule') || 'Chegaram ao módulo'} value={funnel.data?.funnel.module_view ?? '—'} />
        </div>

        {/* Named as a proxy in the UI itself, not only in the code (§21). */}
        {funnel.data && (
          <div className="bg-surface border border-border rounded-sm p-4">
            <p className="text-sm font-semibold text-foreground mb-1">
              {t('pathsMismatchProxy') || 'Proxy de desajuste'}:{' '}
              {asPercent(funnel.data.mismatch.mismatch_proxy_rate)}
            </p>
            <p className="text-xs font-bold text-muted-foreground leading-relaxed">
              {t('pathsMismatchProxyDesc') ||
                'Paths personalizados mostrados que foram dispensados ou nunca abertos, sobre o total mostrado. NÃO é uma taxa de erro medida — alguém pode concordar com um Path e simplesmente não clicar. Serve para investigar, não para concluir.'}
            </p>
          </div>
        )}
      </Section>

      <Section
        title={t('pathsAdminActions') || 'Ações a partir de Paths'}
        description={t('pathsAdminActionsDesc') || 'Para onde os Paths encaminharam pessoas.'}
      >
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          <Stat label={t('pathsActionJobs') || 'Empregos'} value={o?.actions.jobs ?? '—'} />
          <Stat label={t('pathsActionAccommodation') || 'Alojamento'} value={o?.actions.accommodation ?? '—'} />
          <Stat label={t('pathsActionSpecialists') || 'Especialistas'} value={o?.actions.specialists ?? '—'} />
          <Stat label={t('pathsActionCommunities') || 'Comunidades'} value={o?.actions.communities ?? '—'} />
          <Stat label={t('pathsActionEvents') || 'Eventos'} value={o?.actions.events ?? '—'} />
        </div>
      </Section>

      {breakdown.data && breakdown.data.destinations.length > 0 && (
        <Section title={t('pathsAdminDestinations') || 'Destinos inferidos'}>
          <Table
            headers={[
              t('pathsDestination') || 'Destino',
              t('pathsUsersLabel') || 'Utilizadores',
              'LOW',
              'MEDIUM',
              'HIGH',
              t('pathsAvgScore') || 'Score médio',
              t('pathsAvgVideos') || 'Vídeos distintos',
            ]}
          >
            {breakdown.data.destinations.map((row) => (
              <tr key={row.destination}>
                <td className="px-3 py-2 font-semibold text-foreground whitespace-nowrap">
                  {row.destination}
                </td>
                <td className="px-3 py-2 tabular-nums">{row.users}</td>
                <td className="px-3 py-2 tabular-nums">{row.low}</td>
                <td className="px-3 py-2 tabular-nums">{row.medium}</td>
                <td className="px-3 py-2 tabular-nums">{row.high}</td>
                <td className="px-3 py-2 tabular-nums">{row.avg_score ?? '—'}</td>
                <td className="px-3 py-2 tabular-nums">{row.avg_distinct_videos ?? '—'}</td>
              </tr>
            ))}
          </Table>
        </Section>
      )}

      {performance.data && performance.data.rows.length > 0 && (
        <Section
          title={t('pathsAdminPerformance') || 'Desempenho por Path'}
          description={`${performance.data.total} ${t('pathsWithActivity') || 'Paths com atividade no período'}`}
        >
          <Table
            headers={[
              t('pathsPath') || 'Path',
              t('pathsDestination') || 'Destino',
              t('pathsThematicShort') || 'Temático',
              t('pathsPersonalizedShort') || 'Personalizado',
              t('pathsDismissals') || 'Dispensas',
              t('pathsActions') || 'Ações',
            ]}
          >
            {performance.data.rows.map((row) => (
              <tr key={row.slug}>
                <td className="px-3 py-2 font-semibold text-foreground">{row.title_pt}</td>
                <td className="px-3 py-2 text-muted-foreground">{row.destination ?? '—'}</td>
                <td className="px-3 py-2 tabular-nums whitespace-nowrap">
                  {row.ctx_opens}/{row.ctx_impressions} ({asPercent(row.ctx_ctr, 0)})
                </td>
                <td className="px-3 py-2 tabular-nums whitespace-nowrap">
                  {row.pers_opens}/{row.pers_impressions} ({asPercent(row.pers_ctr, 0)})
                </td>
                <td className="px-3 py-2 tabular-nums">{row.dismissals}</td>
                <td className="px-3 py-2 tabular-nums">{row.action_clicks}</td>
              </tr>
            ))}
          </Table>
        </Section>
      )}

      {funnel.data && funnel.data.transitions.length > 0 && (
        <Section
          title={t('pathsAdminTransitions') || 'Continuação entre vídeos'}
          description={
            t('pathsAdminTransitionsDesc') ||
            'Pares agregados a partir do rail de relacionados. Sem histórico individual.'
          }
        >
          <Table
            headers={[t('pathsFromVideo') || 'De', t('pathsToVideo') || 'Para', '#']}
          >
            {funnel.data.transitions.map((row, index) => (
              <tr key={`${row.from_video}-${row.to_video}-${index}`}>
                <td className="px-3 py-2 text-muted-foreground">{row.from_video}</td>
                <td className="px-3 py-2 font-semibold text-foreground">{row.to_video}</td>
                <td className="px-3 py-2 tabular-nums">{row.transitions}</td>
              </tr>
            ))}
          </Table>
        </Section>
      )}
    </div>
  );
}
