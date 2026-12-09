#!/usr/bin/env node
/**
 * Supabase Read Replicas + API load balancer for HIMMIH.
 *
 * The Primary stays the write authority (Auth, mutations, Hyperdrive edge writes).
 * Read Replicas take GET/PostgREST reads; the `-all` load-balancer host geo-routes
 * eligible Data API GETs to the nearest replica (or Primary), and sends non-GET to Primary.
 *
 * Custom vanity host (himmih.supabase.co) does NOT go through the load balancer —
 * Worker + Vite must use the `-all` URL once a replica exists (see docs/runbooks/read-replicas.md).
 *
 *   node scripts/supabase-read-replicas.mjs status
 *   node scripts/supabase-read-replicas.mjs setup --region eu-central-1 [--yes]
 *   node scripts/supabase-read-replicas.mjs remove --id <database_identifier> [--yes]
 *
 * Token: SUPABASE_ACCESS_TOKEN or gitignored .mcp.json (never printed).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const API_BASE = 'https://api.supabase.com';
export const PROJECT_REF = 'aqntoiismiwfjnknjhyk';
/** Geo load-balancer host once ≥1 Read Replica exists. */
export const LOAD_BALANCER_URL = `https://${PROJECT_REF}-all.supabase.co`;
/** Vanity custom domain — does NOT route through the LB (Supabase docs). */
export const VANITY_URL = 'https://himmih.supabase.co';
/** Primary API host (no LB). */
export const PRIMARY_URL = `https://${PROJECT_REF}.supabase.co`;

/**
 * Regions accepted by POST …/read-replicas/setup (Supabase docs, 2026).
 * Primary HIMMIH is eu-west-1 (Ireland); prefer a second EU region for capacity
 * without crossing an ocean for every European reader.
 */
export const REPLICA_REGIONS = Object.freeze([
  'eu-central-1',
  'eu-west-1',
  'eu-west-2',
  'eu-west-3',
  'us-east-1',
  'us-west-1',
  'ap-southeast-1',
  'ap-northeast-1',
  'ap-northeast-2',
  'ap-south-1',
  'sa-east-1',
  'ca-central-1',
]);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function readToken(env = process.env, repoRoot = REPO_ROOT) {
  if (env.SUPABASE_ACCESS_TOKEN) return env.SUPABASE_ACCESS_TOKEN;
  const file = path.join(repoRoot, '.mcp.json');
  try {
    const token = JSON.parse(fs.readFileSync(file, 'utf8'))?.mcpServers?.supabase?.env?.SUPABASE_ACCESS_TOKEN;
    if (typeof token === 'string' && token.length > 0) return token;
  } catch {
    // single error below
  }
  throw new Error('no SUPABASE_ACCESS_TOKEN in the environment and none in the repository\'s .mcp.json');
}

async function call(fetchImpl, token, method, pathname, body) {
  const response = await fetchImpl(`${API_BASE}${pathname}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/json',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${method} ${pathname} answered ${response.status}: ${text.slice(0, 400)}`);
  }
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${method} ${pathname} answered ${response.status} with a body that is not JSON`);
  }
}

/**
 * Region hint from a pooler row (identifier `…-rr-eu-central-1-dmorc` or
 * host `aws-1-eu-central-1.pooler.supabase.com`). Never invents a region.
 */
export function regionFromPoolerRow(row) {
  const id = String(row?.identifier ?? '');
  const host = String(row?.db_host ?? '');
  const fromId = id.match(/-rr-([a-z0-9-]+)-[a-z0-9]+$/i);
  if (fromId) return fromId[1];
  const fromHost = host.match(/(?:^|\.)(?:aws-\d+-)?([a-z]{2}-(?:central|east|west|north|south|northeast|southeast)-\d+)\./i);
  if (fromHost) return fromHost[1];
  return null;
}

/**
 * Inventory: project + billing addons + pooler rows.
 * Project GET only returns a singular `database` (host/version) — it does NOT
 * list Read Replicas. Replicas are visible on GET …/config/database/pooler
 * as rows with database_type=READ_REPLICA (Management API, 2026).
 */
export async function fetchStatus(fetchImpl, token, ref = PROJECT_REF) {
  const [project, addons, pooler] = await Promise.all([
    call(fetchImpl, token, 'GET', `/v1/projects/${ref}`),
    call(fetchImpl, token, 'GET', `/v1/projects/${ref}/billing/addons`).catch(() => null),
    call(fetchImpl, token, 'GET', `/v1/projects/${ref}/config/database/pooler`).catch(() => null),
  ]);
  const poolerRows = Array.isArray(pooler) ? pooler : [];
  // Prefer pooler inventory (PRIMARY + READ_REPLICA). Fall back only if the
  // older project.databases array ever appears.
  const legacy = Array.isArray(project?.databases) ? project.databases : [];
  const databases = poolerRows.length > 0 ? poolerRows : legacy;
  const selected = Array.isArray(addons?.selected_addons) ? addons.selected_addons
    : Array.isArray(addons?.addons) ? addons.addons
      : [];
  const replicaAddons = selected.filter((item) => {
    const type = String(item?.type ?? item?.variant?.id ?? item?.name ?? '').toLowerCase();
    return type.includes('replica') || type.includes('read_replica') || type.includes('rr_');
  });
  const poolerReplicas = poolerRows.filter((db) => {
    const type = String(db?.database_type ?? db?.type ?? '').toUpperCase();
    return type === 'READ_REPLICA' || type.includes('REPLICA');
  });
  const legacyReplicas = legacy.filter((db) => {
    const role = String(db?.type ?? db?.database_type ?? db?.status ?? db?.identifier ?? '').toLowerCase();
    return role.includes('replica');
  });
  // Prefer pooler replicas; do not double-count when both sources agree.
  const replicas = poolerReplicas.length > 0 ? poolerReplicas : [...legacyReplicas, ...replicaAddons];
  return {
    project,
    addons,
    pooler: poolerRows,
    databases,
    replicas,
    selectedAddons: selected,
    loadBalancerUrl: LOAD_BALANCER_URL,
    vanityUrl: VANITY_URL,
    primaryUrl: PRIMARY_URL,
  };
}

export async function setupReplica(fetchImpl, token, region, ref = PROJECT_REF) {
  if (!REPLICA_REGIONS.includes(region)) {
    throw new Error(`unknown region "${region}"; choose one of: ${REPLICA_REGIONS.join(', ')}`);
  }
  await call(fetchImpl, token, 'POST', `/v1/projects/${ref}/read-replicas/setup`, {
    read_replica_region: region,
  });
}

export async function removeReplica(fetchImpl, token, databaseIdentifier, ref = PROJECT_REF) {
  if (!databaseIdentifier || typeof databaseIdentifier !== 'string') {
    throw new Error('--id <database_identifier> is required');
  }
  await call(fetchImpl, token, 'POST', `/v1/projects/${ref}/read-replicas/remove`, {
    database_identifier: databaseIdentifier,
  });
}

function printStatus(status) {
  const p = status.project ?? {};
  console.log(`project  ${p.id ?? PROJECT_REF}  region=${p.region ?? '?'}  status=${p.status ?? '?'}`);
  console.log(`primary  ${status.primaryUrl}`);
  console.log(`vanity   ${status.vanityUrl}  (custom domain — NOT the load balancer)`);
  console.log(`lb       ${status.loadBalancerUrl}  (geo-routes Data API GETs once a replica exists)`);
  const dbs = status.databases;
  if (dbs.length === 0) {
    console.log('databases: (API did not list discrete databases; check dashboard Infrastructure)');
  } else {
    console.log(`databases (${dbs.length}):`);
    for (const db of dbs) {
      const id = db.identifier ?? db.id ?? '?';
      const type = db.database_type ?? db.type ?? db.status ?? '?';
      const region = db.region ?? regionFromPoolerRow(db) ?? db.cloud_provider ?? '?';
      const host = db.db_host ?? db.host ?? '';
      console.log(`  - ${id}  ${type}  region=${region}${host ? `  host=${host}` : ''}`);
    }
  }
  if (status.replicas.length > 0) {
    console.log(`replicas (${status.replicas.length}):`);
    for (const db of status.replicas) {
      const id = db.identifier ?? db.id ?? '?';
      const type = db.database_type ?? db.type ?? 'READ_REPLICA';
      const region = db.region ?? regionFromPoolerRow(db) ?? '?';
      const host = db.db_host ?? '';
      console.log(`  - ${id}  ${type}  region=${region}${host ? `  host=${host}` : ''}`);
    }
  } else {
    console.log('replicas: none listed yet (setup may still be provisioning — check Dashboard → Infrastructure)');
  }
  if (status.selectedAddons?.length) {
    const summary = status.selectedAddons.map((a) => a?.type ?? a?.variant?.id ?? '?').join(', ');
    console.log(`addons: ${summary}`);
  }
}

function parseArgs(argv) {
  const positional = [];
  /** @type {Record<string, string | boolean>} */
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const key = arg.slice(2);
    if (key === 'yes') {
      flags.yes = true;
      continue;
    }
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) throw new Error(`--${key} needs a value`);
    flags[key] = next;
    i += 1;
  }
  return { cmd: positional[0] ?? 'status', flags };
}

async function main(argv = process.argv.slice(2), env = process.env, fetchImpl = fetch) {
  const { cmd, flags } = parseArgs(argv);
  const token = readToken(env);
  if (cmd === 'status') {
    printStatus(await fetchStatus(fetchImpl, token));
    return 0;
  }
  if (cmd === 'setup') {
    const region = typeof flags.region === 'string' ? flags.region : 'eu-central-1';
    if (!flags.yes) {
      console.log(`plan: ensure PITR 7d + create Read Replica in ${region} for ${PROJECT_REF}`);
      console.log(`after it is healthy, point Worker + Vite at ${LOAD_BALANCER_URL}`);
      console.log('re-run with --yes to apply (PITR ~$100/mo + replica at Primary compute size)');
      return 0;
    }
    // Read Replicas need a completed physical backup chain; on this project setup returned
    // 204 with no replica until PITR was enabled (docs/runbooks/read-replicas.md).
    console.log('ensuring PITR 7d…');
    await call(fetchImpl, token, 'PATCH', `/v1/projects/${PROJECT_REF}/billing/addons`, {
      addon_type: 'pitr',
      addon_variant: 'pitr_7',
    });
    console.log(`creating Read Replica in ${region}…`);
    await setupReplica(fetchImpl, token, region);
    console.log(`accepted. Poll dashboard / status until ACTIVE, then switch SUPABASE_URL to ${LOAD_BALANCER_URL}`);
    return 0;
  }
  if (cmd === 'remove') {
    const id = typeof flags.id === 'string' ? flags.id : '';
    if (!flags.yes) {
      console.log(`plan: remove Read Replica ${id || '(missing --id)'}`);
      console.log('re-run with --yes to apply; redirect clients off -all first if it is the last replica');
      return 0;
    }
    await removeReplica(fetchImpl, token, id);
    console.log('remove accepted');
    return 0;
  }
  throw new Error(`unknown command "${cmd}" (status | setup | remove)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => process.exit(code ?? 0), (error) => {
    console.error(String(error?.message ?? error));
    process.exit(1);
  });
}
