#!/usr/bin/env node
/**
 * One-shot sweep of R2 objects that no database row references any more.
 *
 * WHY THIS EXISTS
 * ---------------
 * Story media used to be written under `publicity-screens/`, the same prefix as the
 * permanent publicity and journey uploads. `turismo_posts` rows are deleted by pg_cron
 * (`delete-expired-turism-post`) once `expires_at` passes, the row's `media_url` dies with
 * it, and nothing ever told R2 — so every story ever posted left its image behind, still
 * publicly fetchable at its `/media/...` URL long after the story vanished from the site.
 *
 * New story media now goes to its own `stories/` prefix with an R2 lifecycle rule that
 * expires it (see docs/story-media-lifecycle.md), so this problem does not recur. This
 * script is for the backlog that predates that split.
 *
 * WHY IT TAKES THE REFERENCED LIST AS A FILE
 * ------------------------------------------
 * Anon has no database access (the 2026-08-27 lockdown) and no service-role key exists on
 * this machine, so the script genuinely cannot query Postgres itself. Feeding it the
 * reference set explicitly is also the safer shape: the set is reviewable before anything
 * is deleted, and the script can never delete more than the diff you were shown.
 *
 * Generate the reference file by running this against the database and saving the URLs,
 * one per line (it finds every text/json column in `public` that mentions the prefix, so a
 * table nobody remembered still shows up):
 *
 *   select table_name, column_name, cnt from (
 *     select c.table_name, c.column_name,
 *       (xpath('/row/c/text()', query_to_xml(
 *         format('select count(*) as c from public.%I where (%I)::text like ''%%<PREFIX>%%''',
 *                c.table_name, c.column_name), false, true, '')))[1]::text::int as cnt
 *     from information_schema.columns c
 *     join information_schema.tables t
 *       on t.table_schema=c.table_schema and t.table_name=c.table_name
 *      and t.table_type='BASE TABLE'
 *     where c.table_schema='public'
 *       and c.data_type in ('text','character varying','jsonb','json')
 *   ) s where cnt > 0 order by cnt desc;
 *
 * then UNION the `media_url` (or equivalent) of every column it reported.
 *
 * USAGE
 *   node scripts/r2-orphan-sweep.mjs --prefix publicity-screens/ --referenced refs.txt
 *   node scripts/r2-orphan-sweep.mjs --prefix publicity-screens/ --referenced refs.txt --apply
 *
 * Dry run by default: it prints exactly what it would delete and exits without touching
 * anything. `--apply` is the only thing that deletes.
 *
 * SAFETY RAILS
 *   - An object is deleted only if its key appears in NO referenced URL.
 *   - Objects younger than --min-age-hours (default 24) are never touched, so a story
 *     posted between generating the reference file and running the sweep cannot be lost.
 *   - An empty or unreadable reference file aborts the run rather than treating every
 *     object as an orphan.
 */

import { readFileSync } from 'node:fs';

const ACCOUNT_ID = '17c5b1e08e1e88ce1d6490ab28ddc4a3';
const BUCKET = 'immigration-media';
const API = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/r2/buckets/${BUCKET}`;

function arg(name, fallback = undefined) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  return value && !value.startsWith('--') ? value : true;
}

const prefix = arg('prefix');
const referencedPath = arg('referenced');
const apply = arg('apply', false) === true;
const minAgeHours = Number(arg('min-age-hours', '24'));

if (!prefix || !referencedPath) {
  console.error('Usage: node scripts/r2-orphan-sweep.mjs --prefix <prefix/> --referenced <file> [--apply] [--min-age-hours N]');
  process.exit(2);
}

// The token lives in .env (CF_API_TOKEN), which is gitignored. Read it without pulling the
// rest of the file's secrets into the process environment.
function readToken() {
  if (process.env.CF_API_TOKEN) return process.env.CF_API_TOKEN;
  try {
    const line = readFileSync(new URL('../.env', import.meta.url), 'utf8')
      .split(/\r?\n/)
      .find((l) => l.startsWith('CF_API_TOKEN='));
    if (line) return line.slice('CF_API_TOKEN='.length).trim().replace(/^["']|["']$/g, '');
  } catch {
    /* fall through to the error below */
  }
  return null;
}

const token = readToken();
if (!token) {
  console.error('No CF_API_TOKEN in the environment or .env.');
  process.exit(2);
}
const auth = { Authorization: `Bearer ${token}` };

async function listAll(objectPrefix) {
  const objects = [];
  let cursor = null;
  do {
    const url = new URL(`${API}/objects`);
    url.searchParams.set('per_page', '1000');
    url.searchParams.set('prefix', objectPrefix);
    if (cursor) url.searchParams.set('cursor', cursor);
    const res = await fetch(url, { headers: auth });
    const body = await res.json();
    if (!body.success) {
      throw new Error(`R2 list failed: ${JSON.stringify(body.errors)}`);
    }
    objects.push(...body.result);
    cursor = body.result_info?.cursor || null;
  } while (cursor);
  return objects;
}

async function deleteObject(key) {
  // The key travels in the path, so each segment has to be encoded individually —
  // encodeURIComponent on the whole key would escape the slashes that make up the path.
  const path = key.split('/').map(encodeURIComponent).join('/');
  const res = await fetch(`${API}/objects/${path}`, { method: 'DELETE', headers: auth });
  const body = await res.json().catch(() => ({}));
  return res.ok && body.success !== false;
}

const referencedRaw = readFileSync(referencedPath, 'utf8').trim();
if (!referencedRaw) {
  console.error('Reference file is empty — refusing to run (every object would look orphaned).');
  process.exit(2);
}
// Accept either a JSON array or one URL/key per line, and reduce each to its R2 key so a
// row that stored an absolute immitrip.com/immi7.pages.dev URL still matches the object.
const referencedLines = referencedRaw.startsWith('[')
  ? JSON.parse(referencedRaw).map((entry) => (typeof entry === 'string' ? entry : entry.media_url))
  : referencedRaw.split(/\r?\n/);

const referenced = new Set(
  referencedLines
    .filter(Boolean)
    .map((value) => {
      const marker = '/media/';
      const at = value.indexOf(marker);
      return (at === -1 ? value : value.slice(at + marker.length)).trim();
    })
    .filter(Boolean)
);

const objects = await listAll(prefix);
const cutoff = Date.now() - minAgeHours * 3600 * 1000;

const orphans = [];
const kept = { referenced: 0, tooYoung: 0 };
for (const object of objects) {
  if (referenced.has(object.key)) {
    kept.referenced++;
    continue;
  }
  if (new Date(object.last_modified).getTime() > cutoff) {
    kept.tooYoung++;
    continue;
  }
  orphans.push(object);
}

const bytes = orphans.reduce((sum, o) => sum + o.size, 0);
console.log(`prefix              ${prefix}`);
console.log(`objects found       ${objects.length}`);
console.log(`referenced (kept)   ${kept.referenced}`);
console.log(`younger than ${String(minAgeHours).padStart(2)}h    ${kept.tooYoung}`);
console.log(`orphans             ${orphans.length}  (${(bytes / 1048576).toFixed(1)} MB)`);

// Sanity check: the reference file should describe objects that actually exist. If almost
// nothing matched, the file is probably for the wrong prefix or was generated wrong, and
// deleting on that basis would be destructive.
if (referenced.size > 0 && kept.referenced === 0) {
  console.error('\nNone of the referenced keys matched an object in this prefix — aborting.');
  process.exit(1);
}

if (!apply) {
  console.log('\nDRY RUN — nothing deleted. Re-run with --apply to delete the objects below.\n');
  for (const object of orphans) {
    console.log(`  ${object.key}  ${(object.size / 1024).toFixed(0)} KB  ${object.last_modified}`);
  }
  process.exit(0);
}

let deleted = 0;
let failed = 0;
for (const object of orphans) {
  if (await deleteObject(object.key)) {
    deleted++;
  } else {
    failed++;
    console.error(`  FAILED ${object.key}`);
  }
}
console.log(`\ndeleted ${deleted}, failed ${failed}, reclaimed ~${(bytes / 1048576).toFixed(1)} MB`);
process.exit(failed > 0 ? 1 : 0);
