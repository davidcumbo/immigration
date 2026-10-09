#!/usr/bin/env node
/**
 * Seeds synthetic members (auth.users rows, which the `on_auth_user_created` trigger turns into
 * profiles) so the read path can be exercised against a realistic row count instead of the 28
 * profiles production has.
 *
 * MEASURED ON PRODUCTION, 2026-10-09, with all nine insert triggers live, inside a transaction that
 * was rolled back (200 users):
 *
 *   3.14 ms per user          627 ms for the batch, single statement
 *   369 bytes per auth.users row     246 bytes per profiles row (heap + indexes)
 *
 * Extrapolating a million, and being honest that index maintenance slows as the trees grow:
 * roughly 1 to 3 hours and roughly 1.5 to 3 GB. The production database is 84 MB today, so the
 * disk is NOT the reason to be careful.
 *
 * THE REASON TO BE CAREFUL IS THAT THESE ARE REAL MEMBERS AS FAR AS THE PRODUCT IS CONCERNED.
 * Each inserted row fires nine triggers. Three of them have consequences far outside the row:
 *
 *   handle_new_user_profile       → a profile, which appears in search, directories, the people
 *                                   suggestions and the public SEO surface
 *   search_sync_row               → calls search_project_entity, so every fake member becomes a
 *                                   search document and real results get buried
 *   handle_new_profile_wallet     → a market wallet, and handle_new_profile_ai_wallet an AI credit
 *                                   wallet seeded with 20 credits each
 *
 * And separately: `dispatch_pending_notification_emails` runs every five minutes. Anything that
 * generates a notification for a seeded member becomes an attempted send to an address that does
 * not exist, which is how a sending domain gets its reputation ruined.
 *
 * So this script refuses the production project unless it is told, twice and explicitly, that that
 * is what is wanted. Point it at a Supabase branch or a disposable project instead.
 *
 *   # rehearse against production: inserts, measures, ROLLS BACK, keeps nothing (the default)
 *   node scripts/load/seed-profiles.mjs --project aqntoiismiwfjnknjhyk --count 200
 *
 *   # really seed a DISPOSABLE project
 *   node scripts/load/seed-profiles.mjs --project <throwaway-ref> --count 1000000 --commit
 *
 *   # remove exactly what this script created, and nothing else
 *   node scripts/load/seed-profiles.mjs --project <throwaway-ref> --cleanup --commit
 *
 * The token comes from SUPABASE_ACCESS_TOKEN, or from the gitignored .mcp.json. It is never printed.
 */
import fs from 'node:fs';
import path from 'node:path';

/** The live project. Seeding it needs --i-know-this-is-production AND --commit. */
const PRODUCTION_REF = 'aqntoiismiwfjnknjhyk';
/** Every seeded row carries this, so cleanup is exact and a human can recognise it instantly. */
const MARK = 'himmih-seed';
const EMAIL_DOMAIN = 'seed.invalid';
/** Rows per statement. Large enough to amortise the round trip, small enough to stay well inside
 *  the management API's timeout even when index maintenance has slowed down. */
const DEFAULT_BATCH = 5_000;

function parse(argv) {
  const out = { count: 200, batch: DEFAULT_BATCH, commit: false, cleanup: false, project: null, force: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--commit') out.commit = true;
    else if (a === '--cleanup') out.cleanup = true;
    else if (a === '--i-know-this-is-production') out.force = true;
    else if (a === '--count') out.count = Number(argv[++i]);
    else if (a === '--batch') out.batch = Number(argv[++i]);
    else if (a === '--project') out.project = argv[++i];
    else if (a === '--help' || a === '-h') out.help = true;
    else throw new Error(`unknown option: ${a}`);
  }
  return out;
}

function readToken() {
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN;
  const candidates = [
    path.join(process.cwd(), '.mcp.json'),
    'C:/Users/Dav HUSTLER/Documents/IMMIGRATION/Immigration project/.mcp.json',
  ];
  for (const file of candidates) {
    try {
      const token = JSON.parse(fs.readFileSync(file, 'utf8'))?.mcpServers?.supabase?.env?.SUPABASE_ACCESS_TOKEN;
      if (token) return token;
    } catch { /* try the next one */ }
  }
  throw new Error('no SUPABASE_ACCESS_TOKEN in the environment and none found in .mcp.json');
}

async function sql(project, token, query, timeoutMs = 240_000) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${project}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (res.status > 201) throw new Error(`HTTP ${res.status}: ${text.slice(0, 400)}`);
  try { return JSON.parse(text); } catch { return []; }
}

/**
 * One batch of users. `from` is the first index so emails stay unique across batches. The password
 * hash is a fixed, deliberately invalid bcrypt string: these accounts must never be able to sign in.
 */
function insertSql(from, n) {
  return `
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password,
      email_confirmed_at, created_at, updated_at,
      raw_app_meta_data, raw_user_meta_data, is_sso_user, is_anonymous
    )
    select
      '00000000-0000-0000-0000-000000000000'::uuid,
      gen_random_uuid(),
      'authenticated', 'authenticated',
      '${MARK}+' || g || '@${EMAIL_DOMAIN}',
      'x-invalid-not-a-bcrypt-hash-cannot-sign-in',
      now(), now() - (g || ' minutes')::interval, now(),
      '{"provider":"email","providers":["email"],"${MARK}":true}'::jsonb,
      jsonb_build_object(
        'full_name', 'Membro ' || g,
        'username', '${MARK}_' || g,
        '${MARK}', true
      ),
      false, false
    from generate_series(${from}, ${from + n - 1}) g`;
}

const CLEANUP_SQL = `
  with gone as (
    delete from auth.users
     where email like '${MARK}+%@${EMAIL_DOMAIN}'
       and (raw_app_meta_data ->> '${MARK}') = 'true'
    returning id
  )
  select count(*) as deleted from gone`;

const COUNT_SQL = `
  select
    (select count(*) from auth.users where email like '${MARK}+%@${EMAIL_DOMAIN}') as seeded_users,
    (select count(*) from auth.users) as all_users,
    (select count(*) from public.profiles) as all_profiles,
    pg_size_pretty(pg_database_size(current_database())) as db_size`;

async function main() {
  const opts = parse(process.argv.slice(2));
  if (opts.help) { console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0]); return 0; }
  if (!opts.project) throw new Error('--project <ref> is required: there is no default, so nothing can be seeded by accident');
  if (!Number.isFinite(opts.count) || opts.count < 1) throw new Error('--count must be a positive number');

  const isProduction = opts.project === PRODUCTION_REF;
  if (isProduction && opts.commit && !opts.force) {
    console.error([
      '',
      `REFUSED: ${opts.project} is the PRODUCTION project and --commit was given.`,
      '',
      'Seeded rows are real members as far as the product is concerned: they enter search, the',
      'directories, the people suggestions and the public pages, each gets two wallets, and any',
      'notification they generate becomes an attempted email to an address that does not exist.',
      '',
      'Point this at a Supabase branch or a disposable project. If you truly mean production, add',
      '--i-know-this-is-production as well, and have the cleanup command ready.',
      '',
    ].join('\n'));
    return 2;
  }

  const token = readToken();
  const mode = opts.cleanup ? 'cleanup' : 'seed';
  const commit = opts.commit;
  console.log(`[seed] project=${opts.project}${isProduction ? ' (PRODUCTION)' : ''} mode=${mode} ${commit ? 'COMMIT' : 'REHEARSAL (rolled back)'}`);

  const before = await sql(opts.project, token, COUNT_SQL);
  console.log('[seed] before:', JSON.stringify(before[0]));

  if (opts.cleanup) {
    const body = commit ? CLEANUP_SQL : `begin;\n${CLEANUP_SQL};\nrollback;`;
    const rows = await sql(opts.project, token, body);
    console.log('[seed] cleanup:', JSON.stringify(rows[0] ?? {}), commit ? '' : '(rolled back)');
  } else {
    const started = Date.now();
    let done = 0;
    while (done < opts.count) {
      const n = Math.min(opts.batch, opts.count - done);
      const statement = insertSql(done + 1, n);
      const body = commit ? statement : `begin;\n${statement};\nrollback;`;
      const t0 = Date.now();
      await sql(opts.project, token, body);
      done += n;
      const ms = Date.now() - t0;
      const rate = Math.round(n / (ms / 1000));
      const elapsed = Math.round((Date.now() - started) / 1000);
      const eta = done < opts.count ? Math.round(((Date.now() - started) / done) * (opts.count - done) / 1000) : 0;
      console.log(`[seed] ${done.toLocaleString('en-US')}/${opts.count.toLocaleString('en-US')}  ${ms} ms  ${rate}/s  elapsed ${elapsed}s${eta ? `  eta ${eta}s` : ''}${commit ? '' : '  (rolled back)'}`);
      if (!commit) break; // one batch is enough to measure; a rehearsal keeps nothing anyway
    }
  }

  const after = await sql(opts.project, token, COUNT_SQL);
  console.log('[seed] after: ', JSON.stringify(after[0]));
  if (!commit) console.log('[seed] rehearsal only — nothing was kept. Add --commit to make it real.');
  return 0;
}

main().then((code) => { process.exitCode = code; }, (error) => {
  console.error(`[seed] error: ${error?.message ?? error}`);
  process.exitCode = 1;
});
