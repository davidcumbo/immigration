/**
 * Authenticated concurrent probe for the three cached Worker reads.
 * Required env: LOAD_BASE_URL, LOAD_AUTH_TOKEN.
 * Optional: LOAD_CONCURRENCY (default 5), LOAD_ROUNDS (default 4).
 *
 * Run this while observing pg_stat_activity and Worker logs. Each HTTP cache miss maps to
 * exactly one PostgREST RPC; the script intentionally never prints the bearer token.
 */
const required = ['LOAD_BASE_URL', 'LOAD_AUTH_TOKEN'];
for (const name of required) {
  if (!process.env[name]) throw new Error(`Missing ${name}`);
}

const baseUrl = process.env.LOAD_BASE_URL.replace(/\/$/, '');
const token = process.env.LOAD_AUTH_TOKEN;
const concurrency = Math.max(1, Math.min(50, Number(process.env.LOAD_CONCURRENCY || 5)));
const rounds = Math.max(1, Math.min(100, Number(process.env.LOAD_ROUNDS || 4)));
const routes = [
  (sequence) => `/api/feed/page?page=${sequence % 501}`,
  () => `/api/profile/view?id=${crypto.randomUUID()}`,
  () => `/api/business/suggestions?id=${crypto.randomUUID()}`,
];

const timings = [];
let failures = 0;
let active = 0;
let maxActive = 0;

async function probe(route, sequence) {
  active += 1;
  maxActive = Math.max(maxActive, active);
  const started = performance.now();
  try {
    const response = await fetch(`${baseUrl}${route(sequence)}`, {
      headers: { Authorization: `Bearer ${token}`, 'Cache-Control': 'no-cache' },
    });
    timings.push(performance.now() - started);
    if (!response.ok) failures += 1;
    await response.arrayBuffer();
  } catch {
    failures += 1;
  } finally {
    active -= 1;
  }
}

for (let round = 0; round < rounds; round += 1) {
  const batch = [];
  for (let i = 0; i < concurrency; i += 1) {
    const sequence = round * concurrency + i;
    for (const route of routes) batch.push(probe(route, sequence));
  }
  await Promise.all(batch);
}

timings.sort((a, b) => a - b);
const percentile = (ratio) => timings[Math.min(timings.length - 1, Math.floor(timings.length * ratio))] || 0;
console.log(JSON.stringify({
  requests: rounds * concurrency * routes.length,
  expectedPostgrestRpcCallsOnAllMisses: rounds * concurrency * routes.length,
  oldWorstCasePostgrestCalls: rounds * concurrency * 15,
  maxConcurrentHttpRequests: maxActive,
  failures,
  latencyMs: {
    p50: Math.round(percentile(0.50)),
    p95: Math.round(percentile(0.95)),
    max: Math.round(timings.at(-1) || 0),
  },
}));
if (failures > 0) process.exitCode = 1;
