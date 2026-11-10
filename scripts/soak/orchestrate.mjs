#!/usr/bin/env node
/**
 * Orchestrate a multi-colo 100k soak via himmih-soak + immigration workers.dev window.
 *
 *   LOAD_I_AUTHORIZE_PROD_RAMP=YES node scripts/soak/orchestrate.mjs
 *
 * Steps:
 *   1. Ensure token pool (scripts/load/out/load-tokens.json) — mint more if short
 *   2. Enable immigration workers.dev (bypass Bot Fight on immitrip.com)
 *   3. POST /start on himmih-soak with ramp 1000,10000,50000,100000
 *   4. Wait for waves; write scripts/load/out/soak-100k-evidence.json
 *   5. Disable workers.dev again
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const TOKENS_FILE = path.join(REPO, 'scripts/load/out/load-tokens.json');
const OUT = path.join(REPO, 'scripts/load/out/soak-100k-evidence.json');
const ACCOUNT = '17c5b1e08e1e88ce1d6490ab28ddc4a3';
const SCRIPT = 'immigration';

if (process.env.LOAD_I_AUTHORIZE_PROD_RAMP !== 'YES') {
  console.error('Refusing: set LOAD_I_AUTHORIZE_PROD_RAMP=YES');
  process.exit(2);
}

function readCfToken() {
  if (process.env.CF_API_TOKEN) return process.env.CF_API_TOKEN;
  const envPath = path.join(REPO, '.env');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
      const m = /^\s*CF_API_TOKEN\s*=\s*(.*)\s*$/.exec(line);
      if (m) return m[1].replace(/^["']|["']$/g, '');
    }
  }
  throw new Error('CF_API_TOKEN missing');
}

async function cf(method, apiPath, body) {
  const token = readCfToken();
  const res = await fetch(`https://api.cloudflare.com/client/v4${apiPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!json.success) throw new Error(`${method} ${apiPath}: ${JSON.stringify(json.errors || json).slice(0, 300)}`);
  return json.result;
}

async function setWorkersDev(enabled) {
  await cf('POST', `/accounts/${ACCOUNT}/workers/scripts/${SCRIPT}/subdomain`, {
    enabled,
    previews_enabled: enabled,
  });
  const sub = await cf('GET', `/accounts/${ACCOUNT}/workers/subdomain`);
  const host = `https://${SCRIPT}.${sub.subdomain}.workers.dev`;
  return host;
}

function loadTokens() {
  if (!fs.existsSync(TOKENS_FILE)) return [];
  const raw = JSON.parse(fs.readFileSync(TOKENS_FILE, 'utf8'));
  return (raw.tokens || []).map((t) => t.access_token || t).filter(Boolean);
}

function ensureTokenPool(minCount) {
  let tokens = loadTokens();
  if (tokens.length >= minCount) return tokens;
  console.error(`[orch] token pool ${tokens.length} < ${minCount}; minting…`);
  const r = spawnSync(
    process.execPath,
    [path.join(REPO, 'scripts/load/mint-load-token-pool.mjs'), '--count', String(minCount)],
    { cwd: REPO, encoding: 'utf8', stdio: 'inherit' },
  );
  tokens = loadTokens();
  if (tokens.length >= Math.min(30, minCount)) return tokens;
  // GoTrue often 429s mid-pool; HOME_RATE_LIMIT is bypassed for soak HMAC, so a smaller
  // pool still measures Worker/DB capacity. Refuse only when we have almost nothing.
  if (tokens.length >= 15) {
    console.error(`[orch] proceeding with ${tokens.length} tokens after mint status=${r.status}`);
    return tokens;
  }
  throw new Error(`only ${tokens.length} tokens after mint (need ≥15)`);
}

async function queryAeByStep(runId) {
  const token = readCfToken();
  const sql = `SELECT
  double8 AS step,
  double1 AS concurrent,
  sum(_sample_interval) AS batches,
  sum(double2 * _sample_interval) AS sum_vus,
  sum(double3 * _sample_interval) AS completed,
  sum(double4 * _sample_interval) AS failures,
  avg(double6) AS avg_p50,
  avg(double7) AS avg_p95,
  sum(double11 * _sample_interval) AS failNet,
  sum(double13 * _sample_interval) AS s2xx,
  sum(double14 * _sample_interval) AS s4xx,
  sum(double15 * _sample_interval) AS s5xx,
  sum(double16 * _sample_interval) AS s401,
  sum(double17 * _sample_interval) AS s403,
  sum(double18 * _sample_interval) AS s429
FROM himmih_soak
WHERE index1 = '${runId.replace(/'/g, "''")}'
GROUP BY double8, double1
ORDER BY step
FORMAT JSON`;
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/analytics_engine/sql`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'text/plain; charset=utf-8',
    },
    body: sql,
  });
  const text = await res.text();
  if (!res.ok) {
    console.error(`[orch] AE sql ${res.status}: ${text.slice(0, 300)}`);
    return [];
  }
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed?.data) ? parsed.data : (Array.isArray(parsed) ? parsed : []);
  } catch {
    console.error(`[orch] AE parse fail: ${text.slice(0, 200)}`);
    return [];
  }
}

function parseArgs(argv) {
  const out = {
    steps: [1000, 10_000, 50_000, 100_000],
    durationSec: 25,
    thinkMs: 3000,
    vusPerJob: 400,
    routes: /** @type {Array<'feed'|'home'>|null} */ (null),
    soakBase: process.env.SOAK_WORKER_URL || '',
    orchSecret: process.env.SOAK_ORCHESTRATOR_SECRET || '',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--steps') out.steps = String(argv[++i]).split(',').map(Number).filter((n) => n > 0);
    else if (a === '--duration') out.durationSec = Number(argv[++i]);
    else if (a === '--think-ms') out.thinkMs = Number(argv[++i]);
    else if (a === '--vus-per-job') out.vusPerJob = Number(argv[++i]);
    else if (a === '--routes') {
      out.routes = String(argv[++i]).split(',').map((s) => s.trim()).filter((s) => s === 'feed' || s === 'home');
    }
    else if (a === '--soak-url') out.soakBase = argv[++i];
  }
  return out;
}

async function main() {
  const flags = parseArgs(process.argv.slice(2));
  if (!flags.soakBase) throw new Error('Pass --soak-url https://himmih-soak.<sub>.workers.dev or SOAK_WORKER_URL');
  if (!flags.orchSecret) throw new Error('SOAK_ORCHESTRATOR_SECRET required');

  // Soak bypasses HOME_RATE_LIMIT via HMAC. Prefer a wide pool when GoTrue allows;
  // fall back to whatever is already minted (min ~40) rather than blocking the ramp.
  const tokens = ensureTokenPool(Number(process.env.SOAK_MIN_TOKENS || 80));
  const runId = crypto.randomUUID();
  console.error(`[orch] runId=${runId} tokens=${tokens.length} steps=${flags.steps.join(',')}`);

  let targetBase = '';
  const evidence = {
    generatedAt: new Date().toISOString(),
    kind: 'multi-colo-soak',
    runId,
    steps: flags.steps,
    tokenUsers: tokens.length,
    flags: { ...flags, orchSecret: '[redacted]', tokens: undefined },
  };

  // Traffic goes Worker→immigration via service binding (CF 1042 blocks *.workers.dev fetch).
  // targetBase is only a label in metrics when TARGET binding is present.
  targetBase = 'service:immigration';
  evidence.targetBase = targetBase;
  evidence.transport = 'service-binding';

  const start = await fetch(`${flags.soakBase.replace(/\/$/, '')}/start`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${flags.orchSecret}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      runId,
      targetBase,
      tokens,
      steps: flags.steps,
      durationSec: flags.durationSec,
      thinkMs: flags.thinkMs,
      vusPerJob: flags.vusPerJob,
      ...(flags.routes?.length ? { routes: flags.routes } : {}),
    }),
  });
  const startBody = await start.json();
  evidence.enqueue = startBody;
  evidence.probeStatus = startBody.selfProbe?.status;
  if (!start.ok) throw new Error(`soak /start ${start.status}: ${JSON.stringify(startBody)}`);
  console.error(`[orch] enqueued ${startBody.enqueued} jobs selfProbe=${startBody.selfProbe?.status} via=${startBody.selfProbe?.via}`);

  const stepGapSec = flags.durationSec + 15;
  const waitSec = (flags.steps.length - 1) * stepGapSec + flags.durationSec + 90;
  console.error(`[orch] waiting ${waitSec}s for delayed waves to drain (gap=${stepGapSec}s)…`);
  await new Promise((r) => setTimeout(r, waitSec * 1000));

  evidence.theoreticalPeakVus = Math.min(
    250 * flags.vusPerJob,
    Math.max(...flags.steps),
  );

  // AE rows can lag a few minutes; poll until we see batches or give up.
  let byStep = [];
  for (let attempt = 0; attempt < 8; attempt += 1) {
    byStep = await queryAeByStep(runId);
    const batches = byStep.reduce((n, row) => n + Number(row.batches || 0), 0);
    console.error(`[orch] AE attempt ${attempt + 1}: rows=${byStep.length} batches≈${batches}`);
    if (batches >= Math.max(1, Math.floor((startBody.enqueued || 1) * 0.5))) break;
    await new Promise((r) => setTimeout(r, 45_000));
  }

  evidence.byStep = byStep.map((row) => {
    const completed = Number(row.completed || 0);
    const s2xx = Number(row.s2xx || 0);
    const s4xx = Number(row.s4xx || 0);
    const s5xx = Number(row.s5xx || 0);
    const s401 = Number(row.s401 || 0);
    const s403 = Number(row.s403 || 0);
    const s429 = Number(row.s429 || 0);
    const failNet = Number(row.failNet || 0);
    const denom = Math.max(1, s2xx + s4xx + s5xx + failNet);
    const okRate2xx = s2xx / denom;
    const p50Ms = Math.round(Number(row.avg_p50 || 0));
    const p95Ms = Math.round(Number(row.avg_p95 || 0));
    const concurrent = Number(row.concurrent || 0);
    let verdict = 'não';
    if (okRate2xx >= 0.99 && p50Ms < 1000) verdict = 'saudável';
    else if (okRate2xx >= 0.95 && p50Ms < 3000) verdict = 'melhor — ainda não saudável (p50/2xx)';
    else if (okRate2xx >= 0.9) verdict = 'parcial — 2xx ok-ish, latência/erros';
    else verdict = 'não — 4xx/5xx ou pool fino';
    return {
      concurrent,
      okRate2xx: Math.round(okRate2xx * 1000) / 1000,
      s2xx,
      s4xx,
      s5xx,
      s401,
      s403,
      s429,
      failNet,
      completed,
      sumVus: Number(row.sum_vus || 0),
      p50Ms,
      p95Ms,
      verdict,
    };
  });
  const healthy = evidence.byStep.filter((s) => s.verdict === 'saudável').map((s) => s.concurrent);
  evidence.kWithoutProblems = healthy.length ? Math.max(...healthy) : null;
  evidence.status = byStep.length ? 'completed' : 'waves_dispatched_ae_empty';
  evidence.note = 'Transport=service binding TARGET→immigration. Queue max_concurrency=250. Metrics from AE himmih_soak.';

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(JSON.stringify({
    ok: true,
    out: OUT,
    runId,
    theoreticalPeakVus: evidence.theoreticalPeakVus,
    kWithoutProblems: evidence.kWithoutProblems,
    byStep: evidence.byStep,
  }, null, 2));
}

main().catch((error) => {
  console.error('[orch]', error.message || error);
  process.exit(1);
});
