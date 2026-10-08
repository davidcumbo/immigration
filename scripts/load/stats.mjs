/**
 * Pure arithmetic and formatting for the generator and the model: percentiles, counter diffs,
 * SLO evaluation, report assembly and the Markdown tables. No I/O, so every function is testable.
 */

/**
 * @typedef {object} LatencySummary
 * @property {number} count
 * @property {number} min
 * @property {number} mean
 * @property {number} p50
 * @property {number} p95
 * @property {number} p99
 * @property {number} max
 */

/**
 * @typedef {object} FakeCounters   what GET /__stats returns (fake-supabase.mjs)
 * @property {Record<string, number>} calls     "<METHOD> <kind>/<name>" → count
 * @property {Record<string, number>} byName    "<kind>/<name>" → count
 * @property {{ rpc: number, table: number, auth: number, jwks: number, unknown: number }} kinds
 * @property {number} db       rpc + table — the PostgREST calls, i.e. database work
 * @property {number} auth     GET /auth/v1/user confirmations (Supabase Auth, which also reads Postgres)
 * @property {number} total
 * @property {Record<string, number>} byStatus
 */

/**
 * @typedef {object} ThreadStepResult   one thread's share of one step
 * @property {number} requests
 * @property {number} actions
 * @property {number} units
 * @property {Float64Array | number[]} latencies         request latencies, ms
 * @property {Float64Array | number[]} actionLatencies   whole-action latencies, ms
 * @property {Record<string, number>} byStatus
 * @property {Record<string, number>} byOutcome
 * @property {Array<{ status: number, body: string }>} errorSamples
 * @property {Uint32Array | number[]} users             distinct user ids touched
 * @property {number} tokensMinted
 * @property {number} firstRequestAt      ms since epoch, 0 when no request was made
 * @property {number} lastResponseAt
 */

/**
 * Nearest-rank percentile over an ascending array. `p` in [0, 100].
 * @param {ArrayLike<number>} sorted
 * @param {number} p
 * @returns {number}
 */
export function percentile(sorted, p) {
  const n = sorted.length;
  if (n === 0) return 0;
  const rank = Math.ceil((p / 100) * n);
  return sorted[Math.min(n - 1, Math.max(0, rank - 1))];
}

/**
 * @param {ArrayLike<number>} values   any order; not mutated
 * @returns {LatencySummary}
 */
export function summarize(values) {
  const sorted = Float64Array.from(values).sort();
  const n = sorted.length;
  if (n === 0) return { count: 0, min: 0, mean: 0, p50: 0, p95: 0, p99: 0, max: 0 };
  let sum = 0;
  for (let i = 0; i < n; i += 1) sum += sorted[i];
  return {
    count: n,
    min: sorted[0],
    mean: sum / n,
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
    max: sorted[n - 1],
  };
}

/**
 * @param {Record<string, number> | undefined} a
 * @param {Record<string, number> | undefined} b
 * @returns {Record<string, number>}  b − a per key, dropping zeros
 */
function diffRecord(a = {}, b = {}) {
  /** @type {Record<string, number>} */
  const out = {};
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const delta = (b[key] ?? 0) - (a[key] ?? 0);
    if (delta !== 0) out[key] = delta;
  }
  return out;
}

/**
 * What the fake saw between two /__stats reads.
 * @param {FakeCounters} before
 * @param {FakeCounters} after
 * @returns {FakeCounters}
 */
export function diffCounters(before, after) {
  const kinds = /** @type {FakeCounters['kinds']} */ (diffRecord(before.kinds, after.kinds));
  return {
    calls: diffRecord(before.calls, after.calls),
    byName: diffRecord(before.byName, after.byName),
    kinds: { rpc: kinds.rpc ?? 0, table: kinds.table ?? 0, auth: kinds.auth ?? 0, jwks: kinds.jwks ?? 0, unknown: kinds.unknown ?? 0 },
    db: (after.db ?? 0) - (before.db ?? 0),
    auth: (after.auth ?? 0) - (before.auth ?? 0),
    total: (after.total ?? 0) - (before.total ?? 0),
    byStatus: diffRecord(before.byStatus, after.byStatus),
  };
}

/**
 * @param {Record<string, number>[]} records
 * @returns {Record<string, number>}
 */
export function sumRecords(records) {
  /** @type {Record<string, number>} */
  const out = {};
  for (const record of records) {
    for (const [key, value] of Object.entries(record)) out[key] = (out[key] ?? 0) + value;
  }
  return out;
}

/** Outcomes that count against the error budget. Everything the scenario did not reclassify and is not 2xx/3xx. */
export const ERROR_OUTCOMES = new Set(['error', 'network_error', 'action_error', 'rate_limited', 'unauthorized']);

/**
 * Default classification of a response: the scenario may override per request.
 * @param {number} status   0 = no response
 * @returns {string}
 */
export function defaultOutcome(status) {
  if (status === 0) return 'network_error';
  if (status >= 200 && status < 400) return 'ok';
  if (status === 429) return 'rate_limited';
  if (status === 401 || status === 403) return 'unauthorized';
  return 'error';
}

/**
 * @param {Record<string, number>} byOutcome
 * @param {number} requests
 * @returns {number}  fraction in [0, 1]
 */
export function errorRate(byOutcome, requests) {
  if (requests === 0) return 0;
  let errors = 0;
  for (const [outcome, count] of Object.entries(byOutcome)) if (ERROR_OUTCOMES.has(outcome)) errors += count;
  return errors / requests;
}

/**
 * @typedef {object} SloRules
 * @property {number} maxErrorRate   fraction, e.g. 0.02
 * @property {number} maxP95Ms
 */

/**
 * @param {{ requests: number, errorRate: number, latencyMs: LatencySummary }} step
 * @param {SloRules} slo
 * @returns {{ ok: boolean, violations: string[] }}
 */
export function evaluateSlo(step, slo) {
  const violations = [];
  if (step.requests === 0) violations.push('no request completed in this step');
  if (step.errorRate > slo.maxErrorRate) violations.push(`error rate ${formatPercent(step.errorRate)} > ${formatPercent(slo.maxErrorRate)}`);
  // Exact milliseconds, so a 3 003 ms p95 never reads as "3.00 s > 3.00 s".
  if (step.latencyMs.p95 > slo.maxP95Ms) violations.push(`p95 ${Math.round(step.latencyMs.p95)} ms > ${Math.round(slo.maxP95Ms)} ms`);
  return { ok: violations.length === 0, violations };
}

/**
 * Splits `total` virtual users over `parts` threads as evenly as possible: 10 over 3 → [4, 3, 3].
 * @param {number} total
 * @param {number} parts
 * @returns {number[]}
 */
export function splitEvenly(total, parts) {
  if (!Number.isInteger(parts) || parts < 1) throw new RangeError('splitEvenly: parts must be a positive integer');
  const base = Math.floor(total / parts);
  const remainder = total % parts;
  return Array.from({ length: parts }, (_unused, i) => base + (i < remainder ? 1 : 0));
}

/**
 * "1,2,4,8" → [1, 2, 4, 8]; every entry a positive integer, in the order given.
 * @param {string | string[]} input
 * @returns {number[]}
 */
export function parseConcurrency(input) {
  const parts = Array.isArray(input) ? input : String(input).split(',');
  const levels = parts.map((part) => Number(String(part).trim()));
  if (levels.length === 0 || levels.some((n) => !Number.isInteger(n) || n < 1)) {
    throw new Error(`--concurrency must be a comma-separated list of positive integers, got "${parts.join(',')}"`);
  }
  return levels;
}

/**
 * Assembles one step of the report from every thread's result and the fake's counter diff.
 *
 * @param {object} input
 * @param {number} input.concurrency
 * @param {ThreadStepResult[]} input.threads
 * @param {FakeCounters | null} input.dbDiff        null when the fake could not be read
 * @param {number} input.unitsPerAction
 * @param {SloRules} input.slo
 * @param {number} input.nominalDurationMs
 */
export function buildStep({ concurrency, threads, dbDiff, unitsPerAction, slo, nominalDurationMs }) {
  const requests = threads.reduce((sum, t) => sum + t.requests, 0);
  const actions = threads.reduce((sum, t) => sum + t.actions, 0);
  const units = actions * unitsPerAction;
  const latencies = concatNumbers(threads.map((t) => t.latencies));
  const actionLatencies = concatNumbers(threads.map((t) => t.actionLatencies));
  const byStatus = sumRecords(threads.map((t) => t.byStatus));
  const byOutcome = sumRecords(threads.map((t) => t.byOutcome));
  const starts = threads.map((t) => t.firstRequestAt).filter((t) => t > 0);
  const ends = threads.map((t) => t.lastResponseAt).filter((t) => t > 0);
  const measuredMs = starts.length && ends.length ? Math.max(1, Math.max(...ends) - Math.min(...starts)) : nominalDurationMs;
  const seconds = measuredMs / 1000;
  const users = new Set();
  for (const t of threads) for (const id of t.users) users.add(id);
  const rate = errorRate(byOutcome, requests);
  const latencyMs = summarize(latencies);
  const step = {
    concurrency,
    durationMs: Math.round(measuredMs),
    requests,
    actions,
    units,
    rps: requests / seconds,
    actionsPerSecond: actions / seconds,
    latencyMs,
    actionLatencyMs: summarize(actionLatencies),
    errorRate: rate,
    byStatus,
    byOutcome,
    distinctUsers: users.size,
    tokensMinted: threads.reduce((sum, t) => sum + t.tokensMinted, 0),
    errorSamples: threads.flatMap((t) => t.errorSamples).slice(0, 8),
    db: dbDiff
      ? {
        calls: dbDiff.db,
        auth: dbDiff.auth,
        jwks: dbDiff.kinds.jwks,
        total: dbDiff.total,
        byName: dbDiff.byName,
        byStatus: dbDiff.byStatus,
        perAction: actions > 0 ? dbDiff.db / actions : 0,
        perUnit: units > 0 ? dbDiff.db / units : 0,
        authPerAction: actions > 0 ? dbDiff.auth / actions : 0,
        authPerUnit: units > 0 ? dbDiff.auth / units : 0,
        perSecond: dbDiff.db / seconds,
      }
      : null,
    slo: { ok: true, violations: /** @type {string[]} */ ([]) },
  };
  step.slo = evaluateSlo(step, slo);
  return step;
}

/**
 * @param {Array<ArrayLike<number>>} chunks
 * @returns {Float64Array}
 */
export function concatNumbers(chunks) {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Float64Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/**
 * The per-unit costs the capacity model consumes: totals over the steps that met the SLO, so
 * one overloaded step does not skew "what an action costs the database".
 *
 * @param {ReturnType<typeof buildStep>[]} steps
 * @param {{ label: string, perAction: number }} unit
 */
export function buildSummary(steps, unit) {
  const healthy = steps.filter((step) => step.slo.ok && step.db);
  const considered = healthy.length > 0 ? healthy : steps.filter((step) => step.db);
  const actions = considered.reduce((sum, step) => sum + step.actions, 0);
  const units = considered.reduce((sum, step) => sum + step.units, 0);
  const db = considered.reduce((sum, step) => sum + (step.db ? step.db.calls : 0), 0);
  const auth = considered.reduce((sum, step) => sum + (step.db ? step.db.auth : 0), 0);
  const byName = sumRecords(considered.map((step) => step.db ? step.db.byName : {}));
  const best = healthy.reduce((top, step) => (!top || step.rps > top.rps ? step : top), /** @type {ReturnType<typeof buildStep> | null} */ (null));
  return {
    unitLabel: unit.label,
    unitsPerAction: unit.perAction,
    stepsConsidered: considered.map((step) => step.concurrency),
    basedOnHealthyStepsOnly: healthy.length > 0,
    actions,
    units,
    dbCalls: db,
    authCalls: auth,
    dbCallsPerAction: actions > 0 ? db / actions : 0,
    dbCallsPerUnit: units > 0 ? db / units : 0,
    authCallsPerAction: actions > 0 ? auth / actions : 0,
    authCallsPerUnit: units > 0 ? auth / units : 0,
    dbCallsByNamePerUnit: units > 0 ? Object.fromEntries(Object.entries(byName).map(([name, count]) => [name, count / units])) : {},
    maxHealthyConcurrency: best ? best.concurrency : null,
    maxHealthyRps: best ? best.rps : null,
    latencyAtMaxHealthy: best ? best.latencyMs : null,
  };
}

// --- Formatting -----------------------------------------------------------------------------

/** @param {number} ms */
export function formatMs(ms) {
  if (!Number.isFinite(ms)) return '-';
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${ms.toFixed(ms < 10 ? 1 : 0)} ms`;
}

/** @param {number} fraction */
export function formatPercent(fraction) {
  if (!Number.isFinite(fraction)) return '-';
  return `${(fraction * 100).toFixed(fraction * 100 < 10 ? 2 : 1)}%`;
}

/**
 * @param {number} n
 * @param {number} [digits]
 */
export function formatNumber(n, digits = 0) {
  if (!Number.isFinite(n)) return '-';
  return n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** @param {number} n   a rate like "DB calls per action" */
export function formatRatio(n) {
  if (!Number.isFinite(n)) return '-';
  if (n === 0) return '0';
  if (n < 0.01) return n.toExponential(1);
  return n.toFixed(n < 1 ? 3 : 2);
}

/**
 * @param {string[]} header
 * @param {string[][]} rows
 * @returns {string}
 */
export function markdownTable(header, rows) {
  const widths = header.map((cell, i) => Math.max(cell.length, ...rows.map((row) => (row[i] ?? '').length)));
  const line = (cells) => `| ${cells.map((cell, i) => (cell ?? '').padEnd(widths[i])).join(' | ')} |`;
  return [line(header), `| ${widths.map((w) => '-'.repeat(w)).join(' | ')} |`, ...rows.map(line)].join('\n');
}

/**
 * The ramp table printed after a run.
 * @param {{ scenario: string, unit: { label: string, perAction: number }, steps: ReturnType<typeof buildStep>[], aborted: null | { atConcurrency: number, violations: string[] }, summary: ReturnType<typeof buildSummary> }} report
 */
export function renderReport(report) {
  const rows = report.steps.map((step) => [
    String(step.concurrency),
    formatNumber(step.rps, 1),
    formatNumber(step.actionsPerSecond, 1),
    formatMs(step.latencyMs.p50),
    formatMs(step.latencyMs.p95),
    formatMs(step.latencyMs.p99),
    formatPercent(step.errorRate),
    step.db ? formatNumber(step.db.calls) : '-',
    step.db ? formatRatio(step.db.perUnit) : '-',
    step.db ? formatRatio(step.db.authPerUnit) : '-',
    step.slo.ok ? 'ok' : `ABORT: ${step.slo.violations.join('; ')}`,
  ]);
  const unitNote = report.unit.perAction === 1
    ? `1 action = 1 ${report.unit.label}`
    : `1 action = ${report.unit.perAction} × ${report.unit.label}`;
  const lines = [
    `### ${report.scenario} — ${unitNote}`,
    '',
    markdownTable(
      ['c', 'req/s', 'actions/s', 'p50', 'p95', 'p99', 'errors', 'DB calls', `DB/${report.unit.label}`, `Auth/${report.unit.label}`, 'SLO'],
      rows,
    ),
    '',
  ];
  const last = report.steps[report.steps.length - 1];
  if (last && last.db) {
    const byName = Object.entries(last.db.byName).sort((a, b) => b[1] - a[1]);
    lines.push(`Database calls in the last step (c=${last.concurrency}, ${last.actions} actions):`);
    for (const [name, count] of byName) lines.push(`  ${name.padEnd(44)} ${String(count).padStart(8)}   ${formatRatio(count / Math.max(1, last.units))} per ${report.unit.label}`);
    if (byName.length === 0) lines.push('  (none)');
    lines.push('');
  }
  if (last && last.byOutcome && Object.keys(last.byOutcome).some((o) => o !== 'ok')) {
    lines.push(`Outcomes in the last step: ${Object.entries(last.byOutcome).map(([o, n]) => `${o}=${n}`).join(', ')}`);
    lines.push('');
  }
  const s = report.summary;
  lines.push(`Per ${s.unitLabel}, over ${s.basedOnHealthyStepsOnly ? 'the steps that met the SLO' : 'ALL steps (none met the SLO)'} (c=${s.stepsConsidered.join(',')}): `
    + `${formatRatio(s.dbCallsPerUnit)} PostgREST calls + ${formatRatio(s.authCallsPerUnit)} Auth confirmations; `
    + `${formatNumber(s.units)} ${s.unitLabel}(s) from ${formatNumber(s.actions)} actions.`);
  if (s.maxHealthyConcurrency !== null && s.latencyAtMaxHealthy) {
    lines.push(`Highest concurrency inside the SLO: c=${s.maxHealthyConcurrency} at ${formatNumber(s.maxHealthyRps ?? 0, 1)} req/s (p50 ${formatMs(s.latencyAtMaxHealthy.p50)}, p95 ${formatMs(s.latencyAtMaxHealthy.p95)}).`);
  }
  if (report.aborted) {
    lines.push(`Ramp ABORTED at c=${report.aborted.atConcurrency}: ${report.aborted.violations.join('; ')}.`);
  }
  return lines.join('\n');
}
