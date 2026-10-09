// Loads public.geo_city_index — every GeoNames city, one row per country — into the database.
//
//   node scripts/load-geo-city-index.mjs            load (idempotent: upserts by country)
//   node scripts/load-geo-city-index.mjs --verify   compare the database with the seed, change nothing
//
// The seed (supabase/seed/geo_city_index.json.gz) comes from scripts/generate-geo-reference.mjs.
// It is data, not schema, so it is not a migration: ~70 000 cities would make a multi-megabyte
// migration file. The table itself, its grants and the trigger that reads it are migration
// 20261009210000_geo_reference.sql, which must be applied first.
//
// Writes go in small batches with a pause between them, so the load never competes with live
// traffic for more than a moment ("NADA PODE PESAR NA PLATAFORMA").
//
// Credentials: SUPABASE_ACCESS_TOKEN from the environment, or the gitignored .mcp.json — the same
// convention as supabase/tests/*.mjs. Nothing is read from or written to GitHub.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'aqntoiismiwfjnknjhyk';
const BATCH_BYTES = 200 * 1024;
const PAUSE_MS = 400;

function accessToken() {
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN;
  const candidates = [path.join(ROOT, '.mcp.json'), process.env.MCP_JSON].filter(Boolean);
  for (const file of candidates) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8')).mcpServers.supabase.env.SUPABASE_ACCESS_TOKEN;
    } catch { /* next */ }
  }
  console.error('No SUPABASE_ACCESS_TOKEN in the environment and no .mcp.json to read it from (set MCP_JSON=<path>).');
  process.exit(2);
}
const token = accessToken();

async function query(sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 500)}`);
  return JSON.parse(text);
}

const index = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(ROOT, 'supabase/seed/geo_city_index.json.gz'))).toString('utf8'));
const countries = Object.keys(index).sort();
const totalCities = countries.reduce((sum, cc) => sum + index[cc].ids.length, 0);
console.log(`seed: ${countries.length} countries, ${totalCities} cities`);

async function verify() {
  const rows = await query(`select country_code, cardinality(city_ids) as n, md5(array_to_string(city_ids, ',')) as ids_md5,
    md5(array_to_string(names_pt, chr(31))) as names_md5 from public.geo_city_index order by country_code`);
  const live = new Map(rows.map((row) => [row.country_code, row]));
  const crypto = await import('node:crypto');
  const md5 = (value) => crypto.createHash('md5').update(value).digest('hex');
  let problems = 0;
  for (const cc of countries) {
    const row = live.get(cc);
    const expected = index[cc];
    if (!row) { console.log(`MISSING ${cc}`); problems += 1; continue; }
    if (row.n !== expected.ids.length || row.ids_md5 !== md5(expected.ids.join(','))
      || row.names_md5 !== md5(expected.names.join(String.fromCharCode(31)))) {
      console.log(`DIFFERS ${cc}: live ${row.n} cities, seed ${expected.ids.length}`);
      problems += 1;
    }
  }
  const extra = rows.filter((row) => !index[row.country_code]);
  for (const row of extra) { console.log(`EXTRA ${row.country_code}`); problems += 1; }
  console.log(problems === 0 ? `VERIFIED: ${rows.length} countries, byte-identical to the seed` : `${problems} problem(s)`);
  return problems === 0;
}

if (process.argv.includes('--verify')) {
  process.exit((await verify()) ? 0 : 1);
}

// Each batch: a JSON array of {cc, ids, names} unpacked server-side, in order (WITH ORDINALITY),
// so a city name with a quote ("L'Aquila") needs no escaping and the two arrays stay aligned.
const sqlFor = (batch) => {
  const json = JSON.stringify(batch);
  if (json.includes('$geo$')) throw new Error('seed contains the dollar-quote tag');
  return `insert into public.geo_city_index (country_code, city_ids, names_pt)
select x.cc,
       array(select e::integer from jsonb_array_elements_text(x.ids) with ordinality t(e, n) order by n),
       array(select e from jsonb_array_elements_text(x.names) with ordinality t(e, n) order by n)
  from jsonb_to_recordset($geo$${json}$geo$::jsonb) as x(cc text, ids jsonb, names jsonb)
on conflict (country_code) do update set city_ids = excluded.city_ids, names_pt = excluded.names_pt;`;
};

let batch = [];
let bytes = 0;
let sent = 0;
const flush = async () => {
  if (!batch.length) return;
  await query(sqlFor(batch));
  sent += batch.length;
  console.log(`  loaded ${sent}/${countries.length} countries`);
  batch = [];
  bytes = 0;
  await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
};
for (const cc of countries) {
  const entry = { cc, ids: index[cc].ids, names: index[cc].names };
  const size = JSON.stringify(entry).length;
  if (bytes + size > BATCH_BYTES) await flush();
  batch.push(entry);
  bytes += size;
}
await flush();
process.exit((await verify()) ? 0 : 1);
