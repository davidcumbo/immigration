#!/usr/bin/env node
/**
 * The 5 000 000-user capacity model.
 *
 * THIS IS A MODEL CALIBRATED BY LOCAL MEASUREMENTS, NOT A PRODUCTION TEST. It takes the per-action
 * database costs that gen.mjs measured against the Worker running locally (wrangler dev + the fake
 * Supabase), multiplies them by an assumed population and behaviour, and compares the result with
 * what the same behaviour costs on today's direct-read path and with the one production number we
 * have: the read-path knee of ~200–300 req/s measured on the Micro instance on 2026-10-05 (c=48,
 * zero errors). It says nothing about Cloudflare's global throughput, Postgres' real hardware, or
 * the write paths, chat and media that are not modelled.
 *
 *   node scripts/load/model.mjs --results scripts/load/out/feed-browse-….json \
 *     --results scripts/load/out/shorts-token-….json [--results …] [--before before.json] [--peak-share 0.15]
 *
 * Every assumption is a flag with a documented default (DEFAULT_ASSUMPTIONS); every BEFORE count is
 * either read from --before or taken from DEFAULT_BEFORE; every AFTER cost is measured when a
 * results file covers that action and otherwise falls back to ASSUMED_AFTER — the table says which.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, usage } from './cli.mjs';
import { formatMs, formatNumber, formatPercent, formatRatio, markdownTable } from './stats.mjs';

/**
 * @typedef {object} Assumptions
 * @property {number} activeUsers              people who use the platform in a day
 * @property {number} sessionsPerUserPerDay    app opens per person per day
 * @property {number} feedPagesPerSession      Home open counts as the first page
 * @property {number} shortsPerSession         Shorts watched (one engagement batch each)
 * @property {number} profilesPerSession
 * @property {number} inboxOpensPerSession     messages_inbox() — a direct browser RPC, same before and after
 * @property {number} sidebarOpensPerSession   one per Home open
 * @property {number} peakHourShare            share of a day's traffic that lands in the busiest hour
 * @property {number} postgresCeilingRps       requests/s the database tier sustains (Micro knee, 2026-10-05)
 * @property {number | null} workerCeilingRps  null = not modelled (Cloudflare scales the Worker)
 * @property {number} shortsPerTokenMint       ids per playback-token request (one feed window)
 * @property {boolean} includeAuth             count GET /auth/v1/user confirmations as database load
 * @property {boolean} aggregator              Home served by the aggregator (/api/home/page, worker/feed/):
 *                                             feed pages cost what the home-page scenario measured
 */

/** @type {Assumptions} */
export const DEFAULT_ASSUMPTIONS = Object.freeze({
  activeUsers: 5_000_000,
  sessionsPerUserPerDay: 4,
  feedPagesPerSession: 3,
  shortsPerSession: 12,
  profilesPerSession: 1,
  inboxOpensPerSession: 1,
  sidebarOpensPerSession: 1,
  // A social app's busiest hour carries roughly a sixth of the day: 15% is the conventional planning figure.
  peakHourShare: 0.15,
  // The read-path knee measured on the Micro instance (docs/load-testing.md): ~200–300 req/s at c=48, zero errors.
  postgresCeilingRps: 250,
  workerCeilingRps: null,
  shortsPerTokenMint: 12,
  includeAuth: true,
  aggregator: false,
});

/**
 * Today's direct-read path — what the browser asks Postgres for, per action, when the Worker's
 * cached routes are not used (the numbers the architecture audit of 2026-10-05 counted).
 * @typedef {object} BeforeCosts
 * @property {number} homeOpenReads        Home open: feed fan-out + sidebar lists + session rows = 7 direct reads
 * @property {number} extraFeedPageReads   each further feed page: the five table reads the feed falls back to
 *                                         (supabase/migrations/20261007101000, "five direct PostgREST reads")
 * @property {number} shortWatchedRpc      shorts_record_engagement: 1 RPC per Short watched
 * @property {number} tokenMintRpc         1 RPC (shorts_get_one per id, before shorts_playback_facts) per 12 Shorts
 * @property {number} profileReads         historical before: profile + posts + reposts + journeys + stats + business = 6
 * @property {number} inboxReads           the four whole-history reads messages_inbox() replaced
 *                                         (supabase/migrations/20261005331000)
 */

/** @type {BeforeCosts} */
export const DEFAULT_BEFORE = Object.freeze({
  homeOpenReads: 7,
  extraFeedPageReads: 5,
  shortWatchedRpc: 1,
  tokenMintRpc: 1,
  profileReads: 6,
  inboxReads: 4,
});

/**
 * @typedef {object} ActionCost
 * @property {number} db       PostgREST calls per unit
 * @property {number} auth     GET /auth/v1/user confirmations per unit
 * @property {string} source   'measured …' or 'assumed …'
 * @property {{ p50: number, p95: number } | null} latencyMs   edge latency at the highest healthy concurrency
 */

/**
 * Fallbacks when no results file covers an action — derived from reading the Worker, NOT measured.
 * Each `source` says where the number comes from so the table never presents a guess as a fact.
 * @type {Record<string, ActionCost>}
 */
export const ASSUMED_AFTER = Object.freeze({
  feedPage: { db: 1.0, auth: 0.5, latencyMs: null, source: 'assumed: 1 rec_blocked_among per page on a cache hit (worker/index.ts stripBlockedFromFeedPage); 1 auth confirmation per 2 pages' },
  sidebar: { db: 0.0, auth: 1.0, latencyMs: null, source: 'assumed: cache hit (5 reads per 120 s shared by everyone); 1 auth confirmation' },
  profile: { db: 1.0, auth: 1.0, latencyMs: null, source: 'assumed: 1 users_are_blocked per view on a cache hit (handleProfileView); 1 auth confirmation' },
  shortWatched: { db: 0.01, auth: 1.0, latencyMs: null, source: 'assumed: 1 shorts_ingest_engagement_batch per 100 queued messages (worker/events/consumer.ts); 1 auth confirmation' },
  tokenMint: { db: 1.0, auth: 1.0, latencyMs: null, source: 'assumed: 1 rec_blocked_among per mint on a playback-facts cache hit (handleShortsPlaybackToken); 1 auth confirmation' },
  inbox: { db: 1.0, auth: 0.0, latencyMs: null, source: 'assumed: messages_inbox() is one direct browser RPC — not a Worker route, not measurable here' },
  // Only used when --aggregator: a Home page served by /api/home/page. The overlay (lists + live
  // counters) per page plus the viewer's vector once per 10 minutes; the pools, settings and cards
  // are shared by everyone and refreshed in the background.
  homePage: { db: 1.5, auth: 0.5, latencyMs: null, source: 'assumed: feed_page_overlay per page + feed_viewer_vector per new viewer, over 2 pages (worker/feed/aggregator.ts)' },
});

/** Which measured scenario calibrates which action. */
export const SCENARIO_TO_ACTION = Object.freeze({
  'feed-browse': 'feedPage',
  'home-page': 'homePage',
  'home-sidebar': 'sidebar',
  'profile-view': 'profile',
  'shorts-engagement': 'shortWatched',
  'shorts-token': 'tokenMint',
});

export const ACTION_LABELS = Object.freeze({
  feedPage: 'feed page',
  homePage: 'Home page (aggregator)',
  sidebar: 'Home sidebar',
  profile: 'profile view',
  shortWatched: 'Short watched',
  tokenMint: 'token mint (12 Shorts)',
  inbox: 'inbox open',
});

/**
 * Reads gen.mjs reports and turns their summaries into per-action costs.
 * @param {Array<{ file?: string, report: any }>} reports
 * @returns {{ after: Record<string, ActionCost>, ignored: string[] }}
 */
export function costsFromReports(reports) {
  /** @type {Record<string, ActionCost>} */
  const after = { ...ASSUMED_AFTER };
  /** @type {string[]} */
  const ignored = [];
  for (const { file, report } of reports) {
    const action = SCENARIO_TO_ACTION[report?.scenario];
    const summary = report?.summary;
    if (!action || !summary) {
      ignored.push(`${file ?? '(inline)'}: scenario "${report?.scenario}" does not calibrate a modelled action`);
      continue;
    }
    const where = file ? path.basename(file) : 'inline results';
    const steps = summary.stepsConsidered?.join(',') ?? '?';
    after[action] = {
      db: Number(summary.dbCallsPerUnit) || 0,
      auth: Number(summary.authCallsPerUnit) || 0,
      latencyMs: summary.latencyAtMaxHealthy ? { p50: summary.latencyAtMaxHealthy.p50, p95: summary.latencyAtMaxHealthy.p95 } : null,
      source: `measured: ${where} (steps c=${steps}${summary.basedOnHealthyStepsOnly ? '' : ', NO step met the SLO'})`,
    };
  }
  return { after, ignored };
}

/**
 * @param {object} input
 * @param {Partial<Assumptions>} [input.assumptions]
 * @param {Partial<BeforeCosts>} [input.before]
 * @param {Record<string, ActionCost>} [input.after]
 */
export function computeModel(input = {}) {
  /** @type {Assumptions} */
  const a = { ...DEFAULT_ASSUMPTIONS, ...(input.assumptions ?? {}) };
  /** @type {BeforeCosts} */
  const before = { ...DEFAULT_BEFORE, ...(input.before ?? {}) };
  const after = { ...ASSUMED_AFTER, ...(input.after ?? {}) };
  // The aggregator replaces the feed-page route for Home: its measured cost stands in for every feed page.
  if (a.aggregator) after.feedPage = { ...after.homePage, source: `${after.homePage.source} — the aggregator serves Home` };

  const tokenMints = Math.ceil(a.shortsPerSession / a.shortsPerTokenMint);
  const sessionsPerDay = a.activeUsers * a.sessionsPerUserPerDay;
  const peakSessionsPerHour = sessionsPerDay * a.peakHourShare;
  const sessionsPerSecond = peakSessionsPerHour / 3600;

  /** @type {Record<string, number>} */
  const perSession = {
    feedPage: a.feedPagesPerSession,
    sidebar: a.sidebarOpensPerSession,
    shortWatched: a.shortsPerSession,
    tokenMint: tokenMints,
    profile: a.profilesPerSession,
    inbox: a.inboxOpensPerSession,
  };

  // BEFORE: everything is a direct browser → PostgREST read; the only Worker route was the token mint.
  /** @type {Record<string, number>} */
  const beforePerUnit = {
    feedPage: 0, // folded into homeOpen + extra pages below
    sidebar: before.homeOpenReads,
    shortWatched: before.shortWatchedRpc,
    tokenMint: before.tokenMintRpc,
    profile: before.profileReads,
    inbox: before.inboxReads,
  };
  const extraFeedPages = Math.max(0, a.feedPagesPerSession - 1) * a.sidebarOpensPerSession;
  const pgPerSessionBefore = beforePerUnit.sidebar * perSession.sidebar
    + extraFeedPages * before.extraFeedPageReads
    + beforePerUnit.shortWatched * perSession.shortWatched
    + beforePerUnit.tokenMint * perSession.tokenMint
    + beforePerUnit.profile * perSession.profile
    + beforePerUnit.inbox * perSession.inbox;
  const edgePerSessionBefore = perSession.tokenMint;

  // AFTER: the Worker fronts every modelled read except the inbox.
  const edgeActions = ['feedPage', 'sidebar', 'shortWatched', 'tokenMint', 'profile'];
  const edgePerSessionAfter = edgeActions.reduce((sum, action) => sum + perSession[action], 0);
  const postgrestPerSessionAfter = Object.keys(perSession).reduce((sum, action) => sum + perSession[action] * after[action].db, 0);
  const authPerSessionAfter = Object.keys(perSession).reduce((sum, action) => sum + perSession[action] * after[action].auth, 0);
  const pgPerSessionAfter = postgrestPerSessionAfter + (a.includeAuth ? authPerSessionAfter : 0);

  const pgRpsBefore = sessionsPerSecond * pgPerSessionBefore;
  const edgeRpsBefore = sessionsPerSecond * edgePerSessionBefore;
  const edgeRpsAfter = sessionsPerSecond * edgePerSessionAfter;
  const postgrestRpsAfter = sessionsPerSecond * postgrestPerSessionAfter;
  const authRpsAfter = sessionsPerSecond * authPerSessionAfter;
  const pgRpsAfter = sessionsPerSecond * pgPerSessionAfter;

  const perAction = Object.keys(perSession).map((action) => ({
    action,
    label: action === 'feedPage' && a.aggregator ? 'feed page (aggregator)' : ACTION_LABELS[action],
    perSession: perSession[action],
    beforeReadsPerUnit: action === 'feedPage' ? before.extraFeedPageReads : beforePerUnit[action],
    beforeNote: action === 'feedPage' ? `first page inside Home open (${before.homeOpenReads}); ${before.extraFeedPageReads} per further page` : '',
    afterDbPerUnit: after[action].db,
    afterAuthPerUnit: after[action].auth,
    afterLatencyMs: after[action].latencyMs,
    source: after[action].source,
    pgRpsAfter: sessionsPerSecond * perSession[action] * (after[action].db + (a.includeAuth ? after[action].auth : 0)),
  }));

  return {
    assumptions: a,
    before,
    tokenMintsPerSession: tokenMints,
    sessionsPerDay,
    peakSessionsPerHour,
    sessionsPerSecond,
    perSession: {
      edgeBefore: edgePerSessionBefore,
      edgeAfter: edgePerSessionAfter,
      postgresBefore: pgPerSessionBefore,
      postgrestAfter: postgrestPerSessionAfter,
      authAfter: authPerSessionAfter,
      postgresAfter: pgPerSessionAfter,
    },
    peak: {
      edgeRpsBefore,
      edgeRpsAfter,
      pgRpsBefore,
      postgrestRpsAfter,
      authRpsAfter,
      pgRpsAfter,
      // Of the requests the Worker answers, the share that never becomes a PostgREST call.
      servedWithoutPostgrestShare: edgeRpsAfter > 0 ? Math.max(0, 1 - postgrestRpsAfter / edgeRpsAfter) : 0,
      // Edge requests per database request (PostgREST + Auth when included).
      edgeToPostgresRatio: pgRpsAfter > 0 ? edgeRpsAfter / pgRpsAfter : Infinity,
      reductionFactor: pgRpsAfter > 0 ? pgRpsBefore / pgRpsAfter : Infinity,
      headroomMultipleBefore: a.postgresCeilingRps > 0 ? pgRpsBefore / a.postgresCeilingRps : Infinity,
      headroomMultipleAfter: a.postgresCeilingRps > 0 ? pgRpsAfter / a.postgresCeilingRps : Infinity,
      workerHeadroomMultiple: a.workerCeilingRps ? edgeRpsAfter / a.workerCeilingRps : null,
    },
    daily: {
      postgresBefore: sessionsPerDay * pgPerSessionBefore,
      postgresAfter: sessionsPerDay * pgPerSessionAfter,
      edgeAfter: sessionsPerDay * edgePerSessionAfter,
    },
    perAction,
  };
}

/**
 * @param {ReturnType<typeof computeModel>} model
 * @param {string[]} [ignored]
 * @returns {string}
 */
export function renderModel(model, ignored = []) {
  const a = model.assumptions;
  const lines = [];
  lines.push(`## Capacity model for ${formatNumber(a.activeUsers)} active users — calibrated locally, NOT a production test`);
  lines.push('');
  lines.push('Per-action database costs come from gen.mjs runs against the Worker in `wrangler dev` with a fake Supabase; the population, behaviour and the Postgres ceiling are assumptions you can change with flags. Cloudflare\'s global throughput and the real database hardware are not measured by anything here.');
  lines.push('');
  lines.push('### Assumptions');
  lines.push('');
  lines.push(markdownTable(['Assumption', 'Value'], [
    ['Active users / day', formatNumber(a.activeUsers)],
    ['Sessions per user per day', formatNumber(a.sessionsPerUserPerDay)],
    ['Per session', `${a.feedPagesPerSession} feed pages, ${a.sidebarOpensPerSession} Home sidebar, ${a.shortsPerSession} Shorts (${model.tokenMintsPerSession} token mint${model.tokenMintsPerSession === 1 ? '' : 's'} of ${a.shortsPerTokenMint}), ${a.profilesPerSession} profile, ${a.inboxOpensPerSession} inbox`],
    ['Peak hour share of daily traffic', formatPercent(a.peakHourShare)],
    ['Sessions at peak', `${formatNumber(model.peakSessionsPerHour)} / h = ${formatNumber(model.sessionsPerSecond, 1)} / s`],
    ['Postgres ceiling (Micro knee, 2026-10-05)', `${formatNumber(a.postgresCeilingRps)} req/s`],
    ['Worker ceiling', a.workerCeilingRps ? `${formatNumber(a.workerCeilingRps)} req/s` : 'not modelled (Cloudflare scales it)'],
    ['Auth confirmations counted as database load', a.includeAuth ? 'yes (GET /auth/v1/user reads auth.users/sessions)' : 'no'],
  ]));
  lines.push('');
  lines.push('### Cost per action');
  lines.push('');
  lines.push(markdownTable(
    ['Action', 'Per session', 'BEFORE: direct reads / unit', 'AFTER: PostgREST / unit', 'AFTER: Auth / unit', 'Edge p50 / p95', 'Peak DB req/s (after)', 'Source'],
    model.perAction.map((row) => [
      row.label,
      formatNumber(row.perSession),
      row.beforeNote ? `${row.beforeNote}` : formatRatio(row.beforeReadsPerUnit),
      formatRatio(row.afterDbPerUnit),
      formatRatio(row.afterAuthPerUnit),
      row.afterLatencyMs ? `${formatMs(row.afterLatencyMs.p50)} / ${formatMs(row.afterLatencyMs.p95)}` : '-',
      formatNumber(row.pgRpsAfter),
      row.source,
    ]),
  ));
  lines.push('');
  lines.push('### Peak hour');
  lines.push('');
  const p = model.peak;
  lines.push(markdownTable(['Metric', 'BEFORE (direct reads)', 'AFTER (Worker-fronted, measured)'], [
    ['Edge (Worker) requests / s', formatNumber(p.edgeRpsBefore), formatNumber(p.edgeRpsAfter)],
    ['PostgREST requests / s', formatNumber(p.pgRpsBefore), formatNumber(p.postgrestRpsAfter)],
    ['Auth confirmations / s', '— (session refresh only)', formatNumber(p.authRpsAfter)],
    [`Postgres requests / s${a.includeAuth ? ' (PostgREST + Auth)' : ''}`, formatNumber(p.pgRpsBefore), formatNumber(p.pgRpsAfter)],
    ['Postgres requests / day', formatNumber(model.daily.postgresBefore), formatNumber(model.daily.postgresAfter)],
    ['Worker requests answered without PostgREST', '-', formatPercent(p.servedWithoutPostgrestShare)],
    ['Edge : Postgres request ratio', '-', Number.isFinite(p.edgeToPostgresRatio) ? `${p.edgeToPostgresRatio.toFixed(1)} : 1` : '∞'],
    ['Reduction in Postgres load', '-', Number.isFinite(p.reductionFactor) ? `${p.reductionFactor.toFixed(1)}×` : '∞'],
    [`Headroom needed over the ${formatNumber(a.postgresCeilingRps)} req/s ceiling`, `${p.headroomMultipleBefore.toFixed(1)}×`, `${p.headroomMultipleAfter.toFixed(1)}×`],
  ]));
  lines.push('');
  lines.push('Reading the last line: the Postgres tier must sustain that many times the measured Micro knee at the busiest hour. A multiple above 1 means a bigger instance, read replicas, or fewer database calls per action — in that order of cost. Auth confirmations dominate the AFTER column whenever identities are distinct at scale: the Worker remembers a token for 60 s in one isolate, so at five million people nearly every first request of a session pays one `GET /auth/v1/user`.');
  lines.push('');
  lines.push('Not modelled: writes (posts, comments, likes), chat delivery, media bytes (R2 + edge cache, no database), Realtime, the AI assistant, and the Business/Ads hosts.');
  if (ignored.length) {
    lines.push('');
    lines.push(`Ignored inputs: ${ignored.join('; ')}`);
  }
  return lines.join('\n');
}

const SPEC = {
  results: { type: 'string', default: null, description: 'gen.mjs report(s); repeat the flag or separate with commas', repeatable: true },
  before: { type: 'string', default: null, description: 'JSON file overriding DEFAULT_BEFORE keys (homeOpenReads, extraFeedPageReads, shortWatchedRpc, tokenMintRpc, profileReads, inboxReads)' },
  'active-users': { type: 'number', default: DEFAULT_ASSUMPTIONS.activeUsers, description: 'people active in a day' },
  'sessions-per-user': { type: 'number', default: DEFAULT_ASSUMPTIONS.sessionsPerUserPerDay, description: 'sessions per user per day' },
  'feed-pages': { type: 'number', default: DEFAULT_ASSUMPTIONS.feedPagesPerSession, description: 'feed pages per session' },
  shorts: { type: 'number', default: DEFAULT_ASSUMPTIONS.shortsPerSession, description: 'Shorts watched per session' },
  profiles: { type: 'number', default: DEFAULT_ASSUMPTIONS.profilesPerSession, description: 'profile views per session' },
  inbox: { type: 'number', default: DEFAULT_ASSUMPTIONS.inboxOpensPerSession, description: 'inbox opens per session' },
  'sidebar-opens': { type: 'number', default: DEFAULT_ASSUMPTIONS.sidebarOpensPerSession, description: 'Home sidebar opens per session' },
  'peak-share': { type: 'number', default: DEFAULT_ASSUMPTIONS.peakHourShare, description: 'share of daily traffic in the peak hour' },
  'pg-ceiling': { type: 'number', default: DEFAULT_ASSUMPTIONS.postgresCeilingRps, description: 'Postgres ceiling, req/s' },
  'worker-ceiling': { type: 'number', default: null, description: 'Worker ceiling, req/s (default: not modelled)' },
  'shorts-per-mint': { type: 'number', default: DEFAULT_ASSUMPTIONS.shortsPerTokenMint, description: 'Short ids per playback-token request' },
  'include-auth': { type: 'boolean', default: DEFAULT_ASSUMPTIONS.includeAuth, description: 'count GET /auth/v1/user as database load (--no-include-auth to exclude)' },
  aggregator: { type: 'boolean', default: DEFAULT_ASSUMPTIONS.aggregator, description: 'Home served by the aggregator: feed pages cost what home-page.json measured' },
  json: { type: 'boolean', default: false, description: 'print the model as JSON instead of Markdown' },
  help: { type: 'boolean', default: false, description: 'show this help' },
};

function main() {
  const { values, unknown } = parseArgs(process.argv.slice(2), SPEC);
  if (values.help) {
    console.log(usage('node scripts/load/model.mjs', SPEC));
    return 0;
  }
  if (unknown.length > 0) throw new Error(`Unknown option(s): ${unknown.join(' ')}\n\n${usage('node scripts/load/model.mjs', SPEC)}`);

  const files = /** @type {string[]} */ (values.results).flatMap((entry) => entry.split(',')).map((f) => f.trim()).filter(Boolean);
  const reports = files.map((file) => ({ file, report: JSON.parse(fs.readFileSync(path.resolve(file), 'utf8')) }));
  const { after, ignored } = costsFromReports(reports);
  const before = values.before ? JSON.parse(fs.readFileSync(path.resolve(values.before), 'utf8')) : {};
  const model = computeModel({
    assumptions: {
      activeUsers: values.activeUsers,
      sessionsPerUserPerDay: values.sessionsPerUser,
      feedPagesPerSession: values.feedPages,
      shortsPerSession: values.shorts,
      profilesPerSession: values.profiles,
      inboxOpensPerSession: values.inbox,
      sidebarOpensPerSession: values.sidebarOpens,
      peakHourShare: values.peakShare,
      postgresCeilingRps: values.pgCeiling,
      workerCeilingRps: values.workerCeiling,
      shortsPerTokenMint: values.shortsPerMint,
      includeAuth: values.includeAuth,
      aggregator: values.aggregator,
    },
    before,
    after,
  });
  if (files.length === 0) ignored.unshift('no --results given: every AFTER cost is an ASSUMED fallback, not a measurement');
  console.log(values.json ? JSON.stringify({ model, ignored }, null, 2) : renderModel(model, ignored));
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(`[model] error: ${error?.message ?? error}`);
    process.exitCode = 1;
  }
}
