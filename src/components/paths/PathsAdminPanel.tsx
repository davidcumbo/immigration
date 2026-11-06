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
 *
 * Drawn with the dashboard kit: its own `dash-grid` of cards (one per section), so it stands
 * alone inside the console's <main>.
 */

import { useMemo, useState, type ReactNode } from 'react';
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
import { DashCard, DashFigure, DashTabs } from '../../dashboard/DashKit';
import '../../dashboard/content.css';

const RANGES: Array<{ value: PathsAdminRange; labelKey: string; fallback: string }> = [
  { value: 1, labelKey: 'pathsRange24h', fallback: '24 horas' },
  { value: 7, labelKey: 'pathsRange7d', fallback: '7 dias' },
  { value: 30, labelKey: 'pathsRange30d', fallback: '30 dias' },
];

/** What a path's coverage chip says it is: green when it has enough videos, orange when it has none. */
const COVERAGE_CHIP = {
  good: 'dash-chip dash-chip--good',
  none: 'dash-chip dash-chip--accent',
  ok: 'dash-chip',
  weak: 'dash-chip',
} as const;

/**
 * A headline number. A whole number counts up to its value (the kit's figure); anything else — a
 * score with decimals, "3/45", the dash of a number not yet loaded — is shown exactly as it is.
 */
function Figure({ value }: { value: ReactNode }) {
  const { language } = useLanguage();
  const format = useMemo(() => new Intl.NumberFormat(language), [language]);
  if (typeof value === 'number' && Number.isInteger(value)) {
    return <DashFigure value={value} format={(n) => format.format(Math.round(n))} small />;
  }
  return <p className="dash-figure dash-figure--sm">{value}</p>;
}

/** One small figure tile. Static shell — renders immediately, value fills in (§35). */
function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
}) {
  return (
    <div className="dash-tile dc-tile">
      <span className="dash-tile-label">{label}</span>
      <Figure value={value} />
      {hint && <span className="dc-tile-hint">{hint}</span>}
    </div>
  );
}

function Table({
  headers,
  children,
}: {
  headers: string[];
  children: ReactNode;
}) {
  return (
    // Wide tables scroll inside their own container so the admin page never scrolls
    // horizontally on a phone.
    <div className="dc-table-wrap">
      <table className="dc-table">
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h} scope="col">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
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
  // The result line is a count when the run worked and an error message when it did not; only the
  // latter is red.
  const [enrichFailed, setEnrichFailed] = useState(false);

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
    setEnrichFailed(false);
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
      setEnrichFailed(true);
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

  // Each card's place in the page's entrance.
  let order = 0;
  const next = () => order++;

  return (
    <div className="dash-grid">
      {/* Range selector. Static, always interactive, never blocked by a pending query. */}
      <div className="dash-span-12 dash-toolbar">
        <DashTabs label={t('cmPeriod') || 'Período'} role="tablist">
          {RANGES.map((r) => (
            <button
              key={r.value}
              type="button"
              role="tab"
              className="dash-tab"
              aria-selected={range === r.value}
              onClick={() => setRange(r.value)}
            >
              {t(r.labelKey) || r.fallback}
            </button>
          ))}
        </DashTabs>
        {(overview.isFetching || coverage.isFetching) && (
          <Loader2 size={14} className="dash-muted-text animate-spin" aria-hidden="true" />
        )}
      </div>

      {anyError && (
        <DashCard span={12} index={next()}>
          <p role="alert" className="flex items-start gap-2 text-sm font-semibold text-error">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            {t('pathsAdminError') || 'Não foi possível carregar parte das métricas.'}
          </p>
        </DashCard>
      )}

      {/* THE DIAGNOSIS — stated plainly, before any table. Orange when someone has to act on it. */}
      {diagnosis && (
        <DashCard
          span={12}
          index={next()}
          tone={diagnosis.tone === 'content' || diagnosis.tone === 'threshold' ? 'accent' : 'default'}
          className="dc-headline"
        >
          <div className="flex items-start gap-3">
            <Compass
              size={18}
              className={cn('mt-0.5 shrink-0', diagnosis.tone === 'ok' && 'dash-good-text')}
              aria-hidden="true"
            />
            <div className="dash-min0">
              <h2 className="dash-card-title">
                {t(diagnosis.titleKey) || diagnosis.titleFallback}
              </h2>
              <p className="dc-lead">{diagnosis.bodyFallback}</p>
            </div>
          </div>
        </DashCard>
      )}

      <DashCard
        span={8}
        index={next()}
        title={t('pathsAdminSignals') || 'Sinais'}
        description={
          t('pathsAdminSignalsDesc') ||
          'Se estes números forem zero, a ingestão não está a chegar à base de dados.'
        }
      >
        <div className="dc-tiles">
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
      </DashCard>

      <DashCard
        span={4}
        index={next()}
        title={t('pathsAdminIntent') || 'Distribuição de confiança'}
        description={
          t('pathsAdminIntentDesc') ||
          'LOW é interno, MEDIUM influencia o ranking em silêncio, HIGH pode mostrar um Path personalizado.'
        }
      >
        <div className="dc-tiles dc-tiles--3">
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
      </DashCard>

      {/* CALIBRATION — read together with Coverage below. */}
      <DashCard
        span={12}
        index={next()}
        title={t('pathsAdminDistance') || 'Distância até HIGH'}
        description={
          t('pathsAdminDistanceDesc') ||
          'Onde estão realmente as intenções em relação ao limiar. Se estiverem todas em 0-25%, o limiar não é o problema.'
        }
      >
        <div className="dc-chart">
          <ResponsiveContainer>
            <BarChart data={distanceChart}>
              <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.1} />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: 'var(--dash-muted)' }} stroke="currentColor" opacity={0.6} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--dash-muted)' }} stroke="currentColor" opacity={0.6} />
              <Tooltip
                cursor={{ fill: 'var(--dash-tile)' }}
                contentStyle={{
                  background: 'var(--dash-card)',
                  border: '1px solid var(--dash-border)',
                  borderRadius: 12,
                  fontSize: 12,
                }}
                itemStyle={{ color: 'var(--dash-text)' }}
                labelStyle={{ color: 'var(--dash-muted)' }}
              />
              <Bar isAnimationActive={false} dataKey="value" radius={[8, 8, 0, 0]} maxBarSize={44}>
                {distanceChart.map((entry) => (
                  <Cell
                    key={entry.name}
                    fill={entry.name === 'HIGH' ? 'var(--dash-accent)' : 'var(--dash-bar)'}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="dc-tiles">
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
              <td className="dc-strong">
                {t('pathsBlockedScore') || 'Score insuficiente'}
              </td>
              <td>{d.blockers.blocked_by_score}</td>
            </tr>
            <tr>
              <td className="dc-strong">
                {t('pathsBlockedSignals') || 'Poucos sinais'}
              </td>
              <td>{d.blockers.blocked_by_signals}</td>
            </tr>
            <tr>
              <td className="dc-strong">
                {t('pathsBlockedEntities') || 'Poucos vídeos distintos'}
              </td>
              <td>{d.blockers.blocked_by_entities}</td>
            </tr>
          </Table>
        )}

        {/* Read-only configuration (§17). Deliberately not editable here: the secure
            editing path is paths_admin_update_settings, and V1 wants data before
            recalibration. */}
        {d && (
          <p className="dash-card-desc">
            {t('pathsThresholdsLabel') || 'Configuração atual (só leitura)'}: HIGH ≥{' '}
            {d.thresholds.high} · {t('pathsMinSignals') || 'sinais'} ≥ {d.thresholds.min_signals} ·{' '}
            {t('pathsMinVideos') || 'vídeos distintos'} ≥ {d.thresholds.min_entities} · MEDIUM ≥{' '}
            {d.thresholds.medium} · k = {d.thresholds.confidence_k} ·{' '}
            {t('pathsHalfLife') || 'meia-vida'} {d.thresholds.half_life_days}d ·{' '}
            {t('pathsCooldown') || 'cooldown'} {d.thresholds.dismiss_cooldown_days}d
          </p>
        )}
      </DashCard>

      {/* COVERAGE — the other half of the calibration answer. */}
      <DashCard
        span={12}
        index={next()}
        title={t('pathsAdminCoverage') || 'Cobertura de conteúdo'}
        description={
          t('pathsAdminCoverageDesc') ||
          'A inferência precisa de vídeos variados. Esta secção mostra se o problema é falta de conteúdo.'
        }
      >
        <div className="dc-tiles">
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
        <div className="dc-panel">
          <div className="dc-panel-main">
            <p className="dc-panel-title">
              {t('pathsEnrichTitle') || 'Metadados do YouTube'}
            </p>
            <p className="dash-card-desc">
              {t('pathsEnrichDesc') ||
                'Vídeos sem título nem texto não podem ser classificados. Isto vai buscar o título real ao YouTube (endpoint público, sem API key) e guarda-o à parte — o post do autor não é alterado.'}
            </p>
            {c && (
              <p className="dash-card-desc">
                {c.totals.enriched} {t('pathsEnriched') || 'enriquecidos'} ·{' '}
                {c.totals.awaiting_enrichment} {t('pathsAwaiting') || 'por processar'} ·{' '}
                {c.totals.no_text_at_all} {t('pathsNoText') || 'sem texto nenhum'}
                {c.totals.enrichment_failed > 0 &&
                  ` · ${c.totals.enrichment_failed} ${t('pathsEnrichFailed') || 'falharam'}`}
              </p>
            )}
            {enrichResult && (
              enrichFailed
                ? <p role="alert" className="text-xs font-semibold text-error">{enrichResult}</p>
                : <p className="dash-good-text text-xs font-semibold">{enrichResult}</p>
            )}
          </div>

          <button
            type="button"
            onClick={runEnrichment}
            disabled={enriching || !c || c.totals.awaiting_enrichment === 0}
            className="dash-btn dash-btn--ink"
          >
            {enriching && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
            {t('pathsEnrichRun') || 'Buscar títulos'}
          </button>
        </div>

        {c && c.by_destination.length > 0 && (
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
                <td className="dc-strong dc-nowrap">{row.destination}</td>
                <td>{row.visa}</td>
                <td>{row.documents}</td>
                <td>{row.work}</td>
                <td>{row.housing}</td>
                <td>{row.cost_of_living}</td>
                <td className="dc-strong">{row.total}</td>
              </tr>
            ))}
          </Table>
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
                  <td className="dc-strong">{row.title_pt}</td>
                  <td className="dc-muted">{row.destination ?? '—'}</td>
                  <td>{row.videos}</td>
                  <td>
                    <span className={COVERAGE_CHIP[label.tone]}>
                      {t(label.key) || label.key}
                    </span>
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
      </DashCard>

      <DashCard
        span={12}
        index={next()}
        title={t('pathsAdminSurfaces') || 'Superfícies'}
        description={
          t('pathsAdminSurfacesDesc') ||
          'Temático e personalizado são contados em separado: um clique numa etiqueta de tema não é o mesmo que aceitar uma inferência.'
        }
      >
        <div className="dc-tiles">
          <div className="dash-tile dc-tile">
            <span className="dash-tile-label">{t('pathsThematic') || 'Path temático'}</span>
            <p className="dash-figure dash-figure--sm">{asPercent(o?.surfaces.contextual.ctr)}</p>
            <span className="dc-tile-hint">
              {o?.surfaces.contextual.impressions ?? '—'} impressões ·{' '}
              {o?.surfaces.contextual.opens ?? '—'} aberturas
            </span>
          </div>
          <div className="dash-tile dc-tile">
            <span className="dash-tile-label">{t('pathsPersonalized') || 'Path personalizado'}</span>
            <p className="dash-figure dash-figure--sm">{asPercent(o?.surfaces.personalized.ctr)}</p>
            <span className="dc-tile-hint">
              {o?.surfaces.personalized.impressions ?? '—'} impressões ·{' '}
              {o?.surfaces.personalized.dismissals ?? '—'} dispensas
            </span>
          </div>
          <div className="dash-tile dc-tile">
            <span className="dash-tile-label">{t('pathsRelatedVideos') || 'Vídeos relacionados'}</span>
            <p className="dash-figure dash-figure--sm">{asPercent(o?.surfaces.related_videos.ctr)}</p>
            <span className="dc-tile-hint">
              {o?.surfaces.related_videos.impressions ?? '—'} impressões ·{' '}
              {o?.surfaces.related_videos.clicks ?? '—'} cliques
            </span>
          </div>
        </div>
      </DashCard>

      <DashCard
        span={12}
        index={next()}
        title={t('pathsAdminFunnel') || 'Funil'}
        description={
          t('pathsAdminFunnelDesc') ||
          'Contado em pessoas distintas, não em eventos.'
        }
      >
        <div className="dc-tiles">
          <Stat label={t('pathsFunnelImpression') || 'Viram'} value={funnel.data?.funnel.impression ?? '—'} />
          <Stat label={t('pathsFunnelOpen') || 'Abriram'} value={funnel.data?.funnel.open ?? '—'} />
          <Stat label={t('pathsFunnelContent') || 'Clicaram conteúdo'} value={funnel.data?.funnel.content_interaction ?? '—'} />
          <Stat label={t('pathsFunnelAction') || 'Clicaram ação'} value={funnel.data?.funnel.action_click ?? '—'} />
          <Stat label={t('pathsFunnelModule') || 'Chegaram ao módulo'} value={funnel.data?.funnel.module_view ?? '—'} />
        </div>

        {/* Named as a proxy in the UI itself, not only in the code (§21). */}
        {funnel.data && (
          <div className="dc-panel">
            <div className="dc-panel-main">
              <p className="dc-panel-title">
                {t('pathsMismatchProxy') || 'Proxy de desajuste'}:{' '}
                {asPercent(funnel.data.mismatch.mismatch_proxy_rate)}
              </p>
              <p className="dash-card-desc">
                {t('pathsMismatchProxyDesc') ||
                  'Paths personalizados mostrados que foram dispensados ou nunca abertos, sobre o total mostrado. NÃO é uma taxa de erro medida — alguém pode concordar com um Path e simplesmente não clicar. Serve para investigar, não para concluir.'}
              </p>
            </div>
          </div>
        )}
      </DashCard>

      <DashCard
        span={12}
        index={next()}
        title={t('pathsAdminActions') || 'Ações a partir de Paths'}
        description={t('pathsAdminActionsDesc') || 'Para onde os Paths encaminharam pessoas.'}
      >
        <div className="dc-tiles">
          <Stat label={t('pathsActionJobs') || 'Empregos'} value={o?.actions.jobs ?? '—'} />
          <Stat label={t('pathsActionAccommodation') || 'Alojamento'} value={o?.actions.accommodation ?? '—'} />
          <Stat label={t('pathsActionSpecialists') || 'Especialistas'} value={o?.actions.specialists ?? '—'} />
          <Stat label={t('pathsActionCommunities') || 'Comunidades'} value={o?.actions.communities ?? '—'} />
          <Stat label={t('pathsActionEvents') || 'Eventos'} value={o?.actions.events ?? '—'} />
        </div>
      </DashCard>

      {breakdown.data && breakdown.data.destinations.length > 0 && (
        <DashCard span={12} index={next()} title={t('pathsAdminDestinations') || 'Destinos inferidos'}>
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
                <td className="dc-strong dc-nowrap">{row.destination}</td>
                <td>{row.users}</td>
                <td>{row.low}</td>
                <td>{row.medium}</td>
                <td>{row.high}</td>
                <td>{row.avg_score ?? '—'}</td>
                <td>{row.avg_distinct_videos ?? '—'}</td>
              </tr>
            ))}
          </Table>
        </DashCard>
      )}

      {performance.data && performance.data.rows.length > 0 && (
        <DashCard
          span={12}
          index={next()}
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
                <td className="dc-strong">{row.title_pt}</td>
                <td className="dc-muted">{row.destination ?? '—'}</td>
                <td className="dc-nowrap">
                  {row.ctx_opens}/{row.ctx_impressions} ({asPercent(row.ctx_ctr, 0)})
                </td>
                <td className="dc-nowrap">
                  {row.pers_opens}/{row.pers_impressions} ({asPercent(row.pers_ctr, 0)})
                </td>
                <td>{row.dismissals}</td>
                <td>{row.action_clicks}</td>
              </tr>
            ))}
          </Table>
        </DashCard>
      )}

      {funnel.data && funnel.data.transitions.length > 0 && (
        <DashCard
          span={12}
          index={next()}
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
                <td className="dc-muted">{row.from_video}</td>
                <td className="dc-strong">{row.to_video}</td>
                <td>{row.transitions}</td>
              </tr>
            ))}
          </Table>
        </DashCard>
      )}
    </div>
  );
}
