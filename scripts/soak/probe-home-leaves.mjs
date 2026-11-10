#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const URL = 'https://aqntoiismiwfjnknjhyk-all.supabase.co';

function readAnon() {
  if (process.env.SUPABASE_ANON_KEY) return process.env.SUPABASE_ANON_KEY;
  const text = fs.readFileSync(path.join(REPO, '.env'), 'utf8');
  const m = text.match(/^\s*VITE_SUPABASE_ANON_KEY\s*=\s*(.+)\s*$/m);
  if (!m) throw new Error('VITE_SUPABASE_ANON_KEY missing in .env');
  return m[1].replace(/^["']|["']$/g, '');
}

async function rpc(anon, token, fn, args = {}) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(args)) {
    if (v === undefined || v === null) continue;
    q.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  }
  const qs = q.toString();
  const r = await fetch(`${URL}/rest/v1/rpc/${fn}${qs ? `?${qs}` : ''}`, {
    headers: {
      apikey: anon,
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  });
  const t = await r.text();
  return { fn, status: r.status, snip: t.slice(0, 160).replace(/\s+/g, ' ') };
}

async function main() {
  const anon = readAnon();
  const raw = JSON.parse(fs.readFileSync(path.join(REPO, 'scripts/load/out/load-tokens.json'), 'utf8'));
  const token = raw.tokens[0].access_token || raw.tokens[0];
  const calls = [
    ['feed_ranker_settings', {}],
    ['feed_viewer_vector', {}],
    ['feed_pool_posts', { p_limit: 50 }],
    ['feed_pool_stories', { p_limit: 50 }],
    ['feed_pool_shorts_viral', { p_limit: 50 }],
    ['feed_page_overlay', { p_post_ids: [], p_author_ids: [] }],
  ];
  for (const [fn, args] of calls) {
    console.log(JSON.stringify(await rpc(anon, token, fn, args)));
  }
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
