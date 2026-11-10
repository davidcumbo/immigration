#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rpcArgsAsSearchParams } from '../../worker/supabaseRpc.ts';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const URL = 'https://aqntoiismiwfjnknjhyk-all.supabase.co';

function readAnon() {
  const text = fs.readFileSync(path.join(REPO, '.env'), 'utf8');
  const m = text.match(/^\s*VITE_SUPABASE_ANON_KEY\s*=\s*(.+)\s*$/m);
  if (!m) throw new Error('anon missing');
  return m[1].replace(/^["']|["']$/g, '');
}

async function main() {
  const anon = readAnon();
  const raw = JSON.parse(fs.readFileSync(path.join(REPO, 'scripts/load/out/load-tokens.json'), 'utf8'));
  const token = raw.tokens[0].access_token || raw.tokens[0];
  const id = 'c3696b13-5556-48b6-9b46-b550f94a69f8';
  const author = 'e8c6cd6d-c567-44b8-81bd-d755dc164f2b';
  const q = rpcArgsAsSearchParams({ p_post_ids: [id], p_author_ids: [author] }).toString();
  const r = await fetch(`${URL}/rest/v1/rpc/feed_page_overlay?${q}`, {
    headers: { apikey: anon, Authorization: `Bearer ${token}`, Accept: 'application/json' },
  });
  const t = await r.text();
  console.log(JSON.stringify({ status: r.status, query: q, snip: t.slice(0, 180) }));
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
