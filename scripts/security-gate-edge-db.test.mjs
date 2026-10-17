import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  EDGE_DB_METRICS,
  EDGE_DB_MIGRATION,
  EDGE_DB_MODULE,
  EDGE_DB_NO_BINDING_CONFIGS,
  EDGE_DB_RUNBOOK,
  EDGE_DB_TRANSPORT,
  EDGE_DB_WRANGLER,
  choosesWithEdgeTransportFor,
  edgeAllowlistedFunctions,
  edgeDbTransportFailures,
  edgeDynamicGrants,
  edgeGrantedFunctions,
  edgeMembershipGrants,
  parseJsonc,
  stripJsonComments,
} from './security-gate.mjs';

/**
 * The edge-transport rules run against a fixture tree that passes, then against one mutation at
 * a time: every rule has to fail for the right reason and name the right file. Importing the gate
 * also runs its other rules against this checkout (they neither print nor exit on import).
 */
const TEN = [
  'shorts_ingest_engagement_batch', 'shorts_fold_counter_deltas', 'shorts_rescore_pending_apply', 'engagement_prune',
  'feed_ranker_settings', 'feed_pool_posts', 'feed_pool_stories', 'feed_pool_shorts_viral', 'feed_follower_count', 'feed_follower_page',
];

const SIGNATURES = {
  shorts_ingest_engagement_batch: 'jsonb, integer',
  shorts_fold_counter_deltas: 'integer',
  shorts_rescore_pending_apply: 'integer',
  engagement_prune: 'integer',
  feed_ranker_settings: '',
  feed_pool_posts: 'integer',
  feed_pool_stories: 'integer',
  feed_pool_shorts_viral: 'integer',
  feed_follower_count: 'text, uuid, integer',
  feed_follower_page: 'text, uuid, uuid, integer',
};

function moduleSource(names = TEN) {
  return [
    '/** The Hyperdrive config is created with --caching-disabled. */',
    "import postgres from 'postgres';",
    'export const EDGE_FUNCTIONS: Readonly<Record<string, readonly { name: string; cast: string }[]>> = Object.freeze({',
    ...names.map((name) => `  ${name}: Object.freeze([] as const),`),
    '});',
    'export async function edgeDbCall(env: { HYPERDRIVE: Hyperdrive }) {',
    '  const sql = postgres(env.HYPERDRIVE.connectionString, { max: 1 });',
    '  try {',
    '    return await sql(Object.assign([\'select 1\'], { raw: [\'select 1\'] }) as unknown as TemplateStringsArray);',
    '  } catch (error) {',
    '    return (error as { code?: string }).code;',
    '  } finally {',
    '    await sql.end({ timeout: 1 });',
    '  }',
    '}',
    '',
  ].join('\n');
}

function migrationSource(names = TEN, extra = '') {
  return [
    '-- The edge role. No password here: the SCRAM verifier is set out of band.',
    'create role himmih_edge with login nosuperuser nocreatedb nocreaterole noinherit nobypassrls noreplication connection limit 12;',
    "alter role himmih_edge set statement_timeout = '30s';",
    "alter role himmih_edge set lock_timeout = '5s';",
    'revoke all on all tables    in schema public from himmih_edge;',
    '-- grant execute on function public.feed_viewer_vector() to himmih_edge;  (a comment is not a grant)',
    '/* grant execute on function public.feed_page_overlay(uuid[], uuid[]) to himmih_edge; */',
    ...names.map((name, index) => `grant execute on function public.${name}(${SIGNATURES[name] ?? ''})${' '.repeat(index % 4)}  to ${index % 3 === 0 ? 'service_role, himmih_edge' : 'himmih_edge'};`),
    extra,
    '',
  ].join('\n');
}

const WRANGLER = `{
  // The frontend reaches this Worker through a Service Binding: fetch("/api/...") -> Worker.
  "name": "immigration",
  /* block comment with "quotes" and a // slash */
  "analytics_engine_datasets": [
    { "binding": "API_METRICS", "dataset": "himmih_api" },
    { "binding": "DB_METRICS", "dataset": "himmih_db" }
  ],
  // "hyperdrive": [
  //   { "binding": "HYPERDRIVE", "id": "<HYPERDRIVE_CONFIG_ID>" }
  // ],
  "vars": {
    "SUPABASE_URL": "https://himmih.supabase.co",
    "EDGE_DB": "off",
    "EDGE_DB_PATHS": "",
    "EDGE_DB_PERCENT": "0"
  }
}
`;

const TRANSPORT = [
  "import { inRollout, parseRolloutPercent } from '../platform/rollout';",
  "export function parseEdgeDbMode(raw: unknown) { return raw === 'on' || raw === 'shadow' ? raw : 'off'; }",
  "export const share = (env: { EDGE_DB_PERCENT?: string }, id: string) => inRollout('edge-db-engagement', id, parseRolloutPercent(env.EDGE_DB_PERCENT, 0));",
  '',
].join('\n');

const METRICS = [
  'export function dbDataPoint(point: { fn: string; ms: number }) {',
  "  return { indexes: [point.fn], blobs: [point.fn, 'edge'], doubles: [point.ms, 0, 1] };",
  '}',
  '',
].join('\n');

const BASE_FILES = {
  [EDGE_DB_MODULE]: moduleSource(),
  [EDGE_DB_TRANSPORT]: TRANSPORT,
  [EDGE_DB_METRICS]: METRICS,
  [EDGE_DB_MIGRATION]: migrationSource(),
  [EDGE_DB_RUNBOOK]: '# Edge database\n\nCreate the config with `--caching-disabled`.\n',
  [EDGE_DB_WRANGLER]: WRANGLER,
  'worker/index.ts': 'export interface Env {\n  CACHE_KV: KVNamespace;\n  HYPERDRIVE?: Hyperdrive;\n}\n',
  'worker/realtime/shard.ts': '// the chat hub holds sockets, not credentials\n',
  'worker/realtime/coordinator.ts': '// shard plans\n',
  'worker/realtime/index.ts': '// upgrade\n',
  'worker/realtime/api.ts': '// tickets; the main Worker talks to PostgREST, this one never\n',
  'worker/cache/publicSurface.ts': '// anonymous reads through PostgREST with the anon key\n',
  'wrangler.realtime.jsonc': '{ "name": "immigration-realtime" }\n',
  'wrangler.jsonc': '{\n  // the Pages project: functions/** run with these bindings\n  "name": "immi7",\n  "pages_build_output_dir": "dist",\n}\n',
  'wrangler.chatbot.jsonc': '{ "name": "immigration-chatbot" }\n',
  'wrangler.social.jsonc': '{ "name": "immigration-social", "env": { "production": { "vars": {} } } }\n',
  'worker/events/consumer.ts': '// engagement consumer\n',
  'worker/events/fold.ts': '// fold\n',
  'worker/events/fanout.ts': '// fan-out\n',
  'worker/feed/leaves.ts': '// pools\n',
  'src/lib/supabase.ts': "export const url = 'https://himmih.supabase.co';\n",
  'server.ts': '// dev server\n',
};

const roots = [];

function fixture(overrides = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-db-gate-'));
  roots.push(root);
  for (const [relative, content] of Object.entries({ ...BASE_FILES, ...overrides })) {
    if (content === null) continue;
    const absolute = path.join(root, relative);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, content);
  }
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('edge database transport rules', () => {
  it('pass a tree that keeps every invariant', () => {
    expect(edgeDbTransportFailures(fixture())).toEqual([]);
  });

  it('allow the driver import, the binding and connectionString in the one module only', () => {
    expect(edgeDbTransportFailures(fixture({ 'src/lib/db.ts': "import postgres from 'postgres';\n" })))
      .toEqual([`src/lib/db.ts: only ${EDGE_DB_MODULE} may import a Postgres driver`]);
    expect(edgeDbTransportFailures(fixture({ 'worker/feed/other.ts': "const { Pool } = require('pg');\n" })))
      .toEqual([`worker/feed/other.ts: only ${EDGE_DB_MODULE} may import a Postgres driver`]);
    expect(edgeDbTransportFailures(fixture({ 'functions/x.ts': 'export const x = (env: any) => env.HYPERDRIVE.connectionString;\n' })))
      .toEqual([`functions/x.ts: only ${EDGE_DB_MODULE} may touch connectionString`, `functions/x.ts: only ${EDGE_DB_MODULE} may read the HYPERDRIVE binding`]);
    expect(edgeDbTransportFailures(fixture({ 'scripts/probe.mjs': "import postgres from 'postgres';\n" }))).toHaveLength(1);
    // The documented exemptions: the module's own tests and the setup script.
    expect(edgeDbTransportFailures(fixture({
      'worker/db/hyperdrive.test.ts': "vi.mock('postgres'); const env = { HYPERDRIVE: { connectionString: 'x' } };\n",
      'scripts/edge-db-setup.mjs': "import postgres from 'postgres';\n",
    }))).toEqual([]);
    // Any test may bind a fake HYPERDRIVE to drive the chooser — but not import the driver or touch the string.
    expect(edgeDbTransportFailures(fixture({ 'worker/events/events.test.ts': "const env = { HYPERDRIVE: {}, EDGE_DB: 'on' };\n" }))).toEqual([]);
    expect(edgeDbTransportFailures(fixture({ 'worker/events/events.test.ts': "import postgres from 'postgres';\nconst s = env.HYPERDRIVE.connectionString;\n" })))
      .toEqual(['worker/events/events.test.ts: only worker/db/hyperdrive.ts may import a Postgres driver', 'worker/events/events.test.ts: only worker/db/hyperdrive.ts may touch connectionString']);
  });

  it('lets worker/index.ts name the binding on its Env line and nowhere else', () => {
    expect(edgeDbTransportFailures(fixture({ 'worker/index.ts': 'export interface Env {\n  HYPERDRIVE?: Hyperdrive; // pooled Postgres\n}\n' }))).toEqual([]);
    const [failure] = edgeDbTransportFailures(fixture({ 'worker/index.ts': 'export interface Env {\n  HYPERDRIVE?: Hyperdrive;\n}\nexport const probe = (env: Env) => env.HYPERDRIVE;\n' }));
    expect(failure).toContain('worker/index.ts: HYPERDRIVE may appear only as the Env field');
  });

  it('forbids sql.unsafe( and sql.file( anywhere, including the driver module', () => {
    expect(edgeDbTransportFailures(fixture({ 'worker/feed/leaves.ts': "await sql.unsafe('select 1');\n" })))
      .toEqual(['worker/feed/leaves.ts: sql.unsafe( / sql.file( are forbidden everywhere']);
    const leaky = moduleSource().replace("await sql(Object.assign(['select 1'], { raw: ['select 1'] }) as unknown as TemplateStringsArray)", "await sql.file('q.sql')");
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_MODULE]: leaky }))).toEqual([`${EDGE_DB_MODULE}: sql.unsafe( / sql.file( are forbidden; every query is a tagged template built from EDGE_FUNCTIONS`]);
  });

  it('requires the allowlist and the migration grants to be the same ten names', () => {
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_MODULE]: moduleSource([...TEN, 'feed_pool_everything']) })))
      .toEqual([`${EDGE_DB_MODULE}: EDGE_FUNCTIONS lists feed_pool_everything, which ${EDGE_DB_MIGRATION} does not grant to himmih_edge`]);
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_MIGRATION]: migrationSource(TEN.slice(0, 9)) })))
      .toEqual([`${EDGE_DB_MODULE}: EDGE_FUNCTIONS lists feed_follower_page, which ${EDGE_DB_MIGRATION} does not grant to himmih_edge`]);
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_MIGRATION]: migrationSource([...TEN, 'feed_pool_everything']) })))
      .toEqual([`${EDGE_DB_MIGRATION}: grants feed_pool_everything to himmih_edge but EDGE_FUNCTIONS in ${EDGE_DB_MODULE} does not list it`]);
  });

  it('never lets a per-viewer function into the allowlist or the grants', () => {
    const failures = edgeDbTransportFailures(fixture({
      [EDGE_DB_MODULE]: moduleSource([...TEN, 'feed_viewer_vector', 'rec_bridge_short_engagement']),
      [EDGE_DB_MIGRATION]: migrationSource([...TEN, 'feed_viewer_vector', 'rec_bridge_short_engagement']),
    }));
    expect(failures).toContain(`${EDGE_DB_MIGRATION}: feed_viewer_vector is a per-viewer function and must never be granted to himmih_edge`);
    expect(failures).toContain(`${EDGE_DB_MODULE}: EDGE_FUNCTIONS must not contain the per-viewer function rec_bridge_short_engagement`);
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_MIGRATION]: migrationSource(TEN, 'grant execute on all functions in schema public to himmih_edge;') })))
      .toContain(`${EDGE_DB_MIGRATION}: a blanket grant on all functions to himmih_edge is forbidden — each function is granted by name`);
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_MIGRATION]: migrationSource(TEN, 'grant authenticated to himmih_edge;') })))
      .toContain(`${EDGE_DB_MIGRATION}: himmih_edge must not be made a member of another role (that would widen it to that role's power)`);
  });

  it('fails clearly while the migration or the runbook is absent', () => {
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_MIGRATION]: null })))
      .toEqual([`${EDGE_DB_MIGRATION}: missing — the edge role's grants are the allowlist worker/db/hyperdrive.ts is checked against`]);
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_RUNBOOK]: null })))
      .toEqual([`${EDGE_DB_RUNBOOK}: missing — the runbook must exist and document that the Hyperdrive config is created with --caching-disabled`]);
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_RUNBOOK]: '# Edge database\n' })))
      .toEqual([`${EDGE_DB_RUNBOOK}: must document that the Hyperdrive config is created with --caching-disabled`]);
  });

  it('keeps the role narrow and the migration free of passwords and secrets', () => {
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_MIGRATION]: migrationSource(TEN, "alter role himmih_edge password 'hunter2hunter2';") })))
      .toEqual([`${EDGE_DB_MIGRATION}: a migration must not carry a password — the SCRAM verifier is set out of band`]);
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_MIGRATION]: migrationSource(TEN, `-- ${'deadbeef'.repeat(6)}`) })))
      .toEqual([`${EDGE_DB_MIGRATION}: a migration must not contain a secret`]);
    const widened = migrationSource().replace('nobypassrls', 'bypassrls').replace("set lock_timeout = '5s'", "set lock_timeout = '50s'");
    const failures = edgeDbTransportFailures(fixture({ [EDGE_DB_MIGRATION]: widened }));
    expect(failures).toContain(`${EDGE_DB_MIGRATION}: missing mandatory role invariant: nobypassrls`);
    expect(failures).toContain(`${EDGE_DB_MIGRATION}: missing mandatory role invariant: set lock_timeout = '5s'`);
    expect(failures).toContain(`${EDGE_DB_MIGRATION}: the edge role may only ever be NOBYPASSRLS / NOSUPERUSER / NOCREATEROLE / NOCREATEDB / NOREPLICATION`);
  });

  it('keeps the driver module honest: no error text out, no module-scope client, always ended', () => {
    const leaking = moduleSource().replace('(error as { code?: string }).code', '(error as Error).message');
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_MODULE]: leaking })))
      .toEqual([`${EDGE_DB_MODULE}: must not reference .message, .stack, .query or .parameters — a driver error carries the SQL and the parameters; only .code may leave`]);
    const shared = moduleSource().replace("import postgres from 'postgres';", "import postgres from 'postgres';\nconst shared = postgres('postgres://x');");
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_MODULE]: shared })))
      .toEqual([`${EDGE_DB_MODULE}: the client must be created inside a function, never at module scope`]);
    const unclosed = moduleSource().replace('  } finally {\n    await sql.end({ timeout: 1 });\n  }', '  }\n  await sql.end({ timeout: 1 });');
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_MODULE]: unclosed })))
      .toEqual([`${EDGE_DB_MODULE}: every client must be closed with \`await sql.end(\` inside a finally block`]);
    const silent = moduleSource().replace('--caching-disabled', 'caching off');
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_MODULE]: silent })))
      .toEqual([`${EDGE_DB_MODULE}: the header must state that the Hyperdrive config is created with --caching-disabled`]);
  });

  it('keeps the chat hub and the anonymous surface free of anything that names a database credential', () => {
    expect(edgeDbTransportFailures(fixture({ 'worker/realtime/shard.ts': '// uses Hyperdrive for catch-up\n' })))
      .toEqual(['worker/realtime/shard.ts: the chat hub and the anonymous surface must not mention Hyperdrive, the edge role, a Postgres driver or a connection string — they hold no database credential']);
    expect(edgeDbTransportFailures(fixture({ 'worker/cache/publicSurface.ts': "const url = 'postgres://himmih_edge@db.example/postgres';\n" }))).toHaveLength(1);
    expect(edgeDbTransportFailures(fixture({ 'worker/realtime/api.ts': "import postgres from 'postgres';\n" }))).toHaveLength(2);
    expect(edgeDbTransportFailures(fixture({ 'wrangler.realtime.jsonc': '{ "hyperdrive": [] }\n' }))).toHaveLength(1);
    // Prose is not a credential: the real publicSurface.ts explains why a crawler must not reach Postgres.
    expect(edgeDbTransportFailures(fixture({ 'worker/cache/publicSurface.ts': '// a crawler hit would reach Postgres; reads go through PostgREST with the anon key\n' }))).toEqual([]);
  });

  it('requires a call site that uses edgeDbCall to choose with edgeTransportFor and contains the importers', () => {
    const message = 'worker/events/consumer.ts: a call site that uses edgeDbCall must import edgeTransportFor from worker/db/transport and call it (the switch, the kill flag and the circuit), and keep its PostgREST fallback';
    expect(edgeDbTransportFailures(fixture({ 'worker/events/consumer.ts': "import { edgeDbCall } from '../db/hyperdrive';\n" }))).toEqual([message]);
    expect(edgeDbTransportFailures(fixture({
      'worker/events/consumer.ts': "import { edgeDbCall } from '../db/hyperdrive';\nimport { edgeTransportFor } from '../db/transport';\nexport const t = (env: any) => edgeTransportFor(env, 'engagement');\n",
    }))).toEqual([]);
    // A comment or a string naming the call is not a call: the check reads the syntax tree.
    expect(edgeDbTransportFailures(fixture({
      'worker/events/consumer.ts': "import { edgeDbCall } from '../db/hyperdrive';\n// chosen with edgeTransportFor( elsewhere\nconst how = 'edgeTransportFor(';\n",
    }))).toEqual([message]);
    expect(edgeDbTransportFailures(fixture({
      'worker/events/consumer.ts': "import { edgeDbCall } from '../db/hyperdrive';\nimport { edgeTransportFor } from '../db/transport';\n",
    }))).toEqual([message]);
    expect(choosesWithEdgeTransportFor('x.ts', "import { edgeTransportFor as choose } from '../db/transport';\nexport const t = (env: any) => choose(env, 'pools');\n")).toBe(true);
    expect(choosesWithEdgeTransportFor('x.ts', "import { edgeTransportFor } from './somewhere-else';\nedgeTransportFor(env, 'pools');\n")).toBe(false);
    const [failure] = edgeDbTransportFailures(fixture({ 'worker/feed/aggregator.ts': "import { edgeDbCall } from '../db/hyperdrive';\n" }));
    expect(failure).toContain('worker/feed/aggregator.ts: only worker/db/transport.ts and the four service-role paths');
  });

  it('fails when any other wrangler config gains a hyperdrive binding — the Pages project above all', () => {
    expect(EDGE_DB_NO_BINDING_CONFIGS).toEqual(['wrangler.jsonc', 'wrangler.chatbot.jsonc', 'wrangler.social.jsonc']);
    expect(edgeDbTransportFailures(fixture({ 'wrangler.jsonc': `{ "name": "immi7", "hyperdrive": [{ "binding": "HYPERDRIVE", "id": "${'a'.repeat(32)}" }] }\n` })))
      .toEqual([`wrangler.jsonc: a hyperdrive binding belongs only in ${EDGE_DB_WRANGLER} — run every \`wrangler hyperdrive\` and \`wrangler cert\` command with --config ${EDGE_DB_WRANGLER} and answer "n" when wrangler offers to add the binding`]);
    expect(edgeDbTransportFailures(fixture({ 'wrangler.chatbot.jsonc': '{ "name": "chatbot", "env": { "production": { "hyperdrive": [] } } }\n' }))).toHaveLength(1);
    expect(edgeDbTransportFailures(fixture({ 'wrangler.social.jsonc': null }))).toEqual(['wrangler.social.jsonc: missing']);
  });

  it('refuses himmih_edge in any migration but the edge-role one, where the allowlist check and the audit see it', () => {
    const later = 'supabase/migrations/20261101000000_widen.sql';
    const message = `${later}: himmih_edge may be created, granted, revoked or altered only in ${EDGE_DB_MIGRATION}, where the allowlist check and the fail-closed audit see it`;
    expect(edgeDbTransportFailures(fixture({ [later]: 'grant execute on function public.feed_viewer_vector() to himmih_edge;\n' }))).toEqual([message]);
    expect(edgeDbTransportFailures(fixture({ [later]: 'grant service_role to himmih_edge;\n' }))).toEqual([message]);
    expect(edgeDbTransportFailures(fixture({ [later]: "alter role himmih_edge set statement_timeout = '0';\n" }))).toEqual([message]);
    // Prose may mention the role; code may not.
    expect(edgeDbTransportFailures(fixture({ [later]: '-- himmih_edge is granted in 20261008160000\n/* not here: himmih_edge */\nselect 1;\n' }))).toEqual([]);
  });

  it('sees a grant in any schema, a comma-separated object list, procedures and routines, quoting — and a membership however it is spelled', () => {
    const widened = migrationSource(TEN, [
      'grant execute on function auth.uid() to himmih_edge;',
      'grant execute on function public.feed_viewer_vector(), public.feed_hydrate_posts(uuid[]) to himmih_edge;',
      'grant execute on routine public.is_admin() to "himmih_edge";',
      'GRANT EXECUTE ON PROCEDURE public.rec_purge_orphans() TO himmih_edge WITH GRANT OPTION;',
    ].join('\n'));
    const failures = edgeDbTransportFailures(fixture({ [EDGE_DB_MIGRATION]: widened }));
    for (const name of ['auth.uid', 'feed_viewer_vector', 'feed_hydrate_posts', 'is_admin', 'rec_purge_orphans']) {
      expect(failures.some((failure) => failure.includes(`grants ${name} to himmih_edge`)), name).toBe(true);
    }
    expect(failures).toContain(`${EDGE_DB_MIGRATION}: feed_viewer_vector is a per-viewer function and must never be granted to himmih_edge`);
    expect([...edgeGrantedFunctions(widened)].sort()).toEqual([...TEN, 'auth.uid', 'feed_hydrate_posts', 'feed_viewer_vector', 'is_admin', 'rec_purge_orphans'].sort());

    for (const membership of ['grant a, b to himmih_edge;', 'grant service_role to "himmih_edge";', 'grant authenticated to postgres, himmih_edge with admin option;', 'GRANT pg_read_all_data TO himmih_edge;']) {
      expect(edgeDbTransportFailures(fixture({ [EDGE_DB_MIGRATION]: migrationSource(TEN, membership) })), membership)
        .toContain(`${EDGE_DB_MIGRATION}: himmih_edge must not be made a member of another role (that would widen it to that role's power)`);
      expect(edgeMembershipGrants(membership), membership).toHaveLength(1);
    }
    expect(edgeMembershipGrants('grant usage on schema public to himmih_edge;\ngrant connect on database postgres to himmih_edge;')).toEqual([]);
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_MIGRATION]: migrationSource(TEN, 'grant execute on all routines in schema public to himmih_edge;') })))
      .toContain(`${EDGE_DB_MIGRATION}: a blanket grant on all functions to himmih_edge is forbidden — each function is granted by name`);
  });

  it('refuses a grant to himmih_edge built at run time, which no reader can audit against the allowlist', () => {
    const dynamic = migrationSource(TEN, "do $$ begin execute format('grant execute on function %s to himmih_edge', 'public.feed_viewer_vector()'); end $$;");
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_MIGRATION]: dynamic })))
      .toContain(`${EDGE_DB_MIGRATION}: a grant to himmih_edge built at run time (a string, execute format) cannot be audited against EDGE_FUNCTIONS — write it as a plain statement`);
    expect(edgeDynamicGrants("comment on role himmih_edge is 'the Worker''s edge login';\nexecute format('revoke all on schema %I from himmih_edge', s);")).toEqual([]);
    // Two unrelated literals around a plain statement never match together.
    expect(edgeDynamicGrants("comment on role himmih_edge is 'x';\ngrant execute on function public.f() to himmih_edge;\ncomment on function public.f() is 'y';")).toEqual([]);
  });

  it('keeps the transport chooser defaulting to off and 0', () => {
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_TRANSPORT]: TRANSPORT.replace('parseRolloutPercent(env.EDGE_DB_PERCENT, 0)', 'parseRolloutPercent(env.EDGE_DB_PERCENT, 100)') })))
      .toEqual([`${EDGE_DB_TRANSPORT}: parseRolloutPercent must fall back to 0 — a blank or mistyped percent means nobody`]);
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_TRANSPORT]: TRANSPORT.replace(": 'off'", ": 'on'") })))
      .toEqual([`${EDGE_DB_TRANSPORT}: the mode's only default is 'off'`, `${EDGE_DB_TRANSPORT}: no default may be 'on' or 'shadow'`]);
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_TRANSPORT]: `${TRANSPORT}export const mode = (raw?: string) => raw ?? 'shadow';\n` })))
      .toEqual([`${EDGE_DB_TRANSPORT}: no default may be 'on' or 'shadow'`]);
  });

  it('keeps identifiers out of the call metrics', () => {
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_METRICS]: METRICS.replace('[point.fn]', '[point.fn, point.user_id]') })))
      .toEqual([`${EDGE_DB_METRICS}: dbDataPoint must not write an account id to Analytics Engine`]);
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_METRICS]: `const h = (r: Request) => r.headers.get('cf-ray');\n${METRICS}` })))
      .toEqual([`${EDGE_DB_METRICS}: database call metrics must not read a query string, a header, a body, credentials or an IP address`]);
  });

  it('requires the switches and the dataset in wrangler, and a real binding whenever the switch is not off', () => {
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_WRANGLER]: WRANGLER.replace('"EDGE_DB": "off"', '"EDGE_DB": "on"') })))
      .toEqual([`${EDGE_DB_WRANGLER}: EDGE_DB is "on" but no hyperdrive binding named HYPERDRIVE is declared — uncomment the block with the real id first`]);
    const placeholder = WRANGLER.replace('"EDGE_DB": "off"', '"EDGE_DB": "shadow"').replace('  // "hyperdrive": [\n  //   { "binding": "HYPERDRIVE", "id": "<HYPERDRIVE_CONFIG_ID>" }\n  // ],', '  "hyperdrive": [ { "binding": "HYPERDRIVE", "id": "<HYPERDRIVE_CONFIG_ID>" } ],');
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_WRANGLER]: placeholder })))
      .toEqual([`${EDGE_DB_WRANGLER}: the HYPERDRIVE binding must carry the real config id, not a placeholder`]);
    const real = placeholder.replace('<HYPERDRIVE_CONFIG_ID>', 'a'.repeat(32));
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_WRANGLER]: real }))).toEqual([]);
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_WRANGLER]: real.replace('"binding": "HYPERDRIVE"', '"binding": "DB"') })))
      .toEqual([`${EDGE_DB_WRANGLER}: the only hyperdrive binding allowed is named exactly HYPERDRIVE`, `${EDGE_DB_WRANGLER}: EDGE_DB is "shadow" but no hyperdrive binding named HYPERDRIVE is declared — uncomment the block with the real id first`]);
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_WRANGLER]: WRANGLER.replace('    { "binding": "DB_METRICS", "dataset": "himmih_db" }\n', '') })))
      .toEqual([`${EDGE_DB_WRANGLER}: analytics_engine_datasets must declare { "binding": "DB_METRICS", "dataset": "himmih_db" } — the transport decision is a measurement`]);
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_WRANGLER]: WRANGLER.replace('"EDGE_DB": "off"', '"EDGE_DB": "ON"') })))
      .toEqual([`${EDGE_DB_WRANGLER}: vars.EDGE_DB must be "off", "shadow" or "on" (it reads as off, but a typo in a switch is a mistake to fix)`]);
    expect(edgeDbTransportFailures(fixture({ [EDGE_DB_WRANGLER]: WRANGLER.replace('    "EDGE_DB_PATHS": "",\n', '') })))
      .toEqual([`${EDGE_DB_WRANGLER}: vars.EDGE_DB_PATHS must be declared as a string (the switch is explicit, born "off")`]);
  });
});

describe('the parsers behind the rules', () => {
  it('strips JSONC comments without touching the inside of strings', () => {
    const parsed = parseJsonc(WRANGLER);
    expect(parsed.vars.SUPABASE_URL).toBe('https://himmih.supabase.co');
    expect(parsed.hyperdrive).toBeUndefined();
    expect(parsed.analytics_engine_datasets).toHaveLength(2);
    expect(stripJsonComments('{"a": "x // y", /* c */ "b": 1 // tail\n}')).toBe('{"a": "x // y",  "b": 1 \n}');
    expect(parseJsonc('{"a": [1, 2,], }')).toEqual({ a: [1, 2] });
  });

  it('reads grants with any spacing, several grantees and quoting of the schema, ignoring comments', () => {
    const granted = edgeGrantedFunctions([
      'grant execute on function public.feed_follower_page(text, uuid, uuid, integer)   to himmih_edge;',
      'GRANT EXECUTE ON FUNCTION public.feed_follower_count(text, uuid, integer) TO service_role, himmih_edge;',
      'grant all on function public.engagement_prune(integer) to himmih_edge , service_role;',
      'grant execute on function public.feed_pool_posts(\n  integer\n) to himmih_edge;',
      'grant execute on function public.shorts_record_engagement(uuid, jsonb, text) to service_role;',
      '-- grant execute on function public.feed_viewer_vector() to himmih_edge;',
      '/* grant execute on function public.feed_page_overlay(uuid[], uuid[]) to himmih_edge; */',
      'revoke execute on function public.feed_hydrate_posts(uuid[]) from himmih_edge;',
    ].join('\n'));
    expect([...granted].sort()).toEqual(['engagement_prune', 'feed_follower_count', 'feed_follower_page', 'feed_pool_posts']);
  });

  it('reads EDGE_FUNCTIONS from the syntax tree whatever wraps the literal', () => {
    expect(edgeAllowlistedFunctions(moduleSource(['a_fn', 'b_fn']))).toEqual(['a_fn', 'b_fn']);
    expect(edgeAllowlistedFunctions("export const EDGE_FUNCTIONS = { 'x_fn': [], y_fn: [] } as const satisfies Record<string, unknown>;")).toEqual(['x_fn', 'y_fn']);
    expect(edgeAllowlistedFunctions('export const OTHER = {};')).toBeNull();
  });
});

describe('the gate as a script', () => {
  it('reports when run with node — the entry-point guard is true on this platform', () => {
    let out = '';
    try {
      out = execFileSync(process.execPath, [path.resolve('scripts/security-gate.mjs')], { cwd: process.cwd(), encoding: 'utf8', stdio: 'pipe' });
    } catch (error) {
      out = `${error.stdout}${error.stderr}`;
    }
    expect(out).toMatch(/Security gate (?:passed|failed)/);
    // The whole gate runs in the child: 8–10 s on its own, well past vitest's 15 s default once a
    // full parallel suite shares the machine. What is asserted here is the entry-point guard, not speed.
  }, 60_000);

  it('runs plainly inside security:check, before every build and deploy', () => {
    const scripts = JSON.parse(fs.readFileSync('package.json', 'utf8')).scripts;
    expect(scripts['security:check']).toMatch(/^node scripts\/security-gate\.mjs && /);
    expect(scripts.prebuild).toBe('npm run security:check');
    expect(scripts['cf:deploy']).toMatch(/^npm run security:check && /);
  });
});
