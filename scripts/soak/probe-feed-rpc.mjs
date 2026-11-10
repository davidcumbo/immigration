#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function envVar(name) {
  if (process.env[name]) return process.env[name];
  for (const line of fs.readFileSync(path.join(REPO, '.env'), 'utf8').split('\n')) {
    const m = new RegExp(`^\\s*${name}\\s*=\\s*(.*)\\s*$`).exec(line);
    if (m) return m[1].replace(/^["']|["']$/g, '');
  }
  return '';
}

const url = envVar('VITE_SUPABASE_URL') || 'https://aqntoiismiwfjnknjhyk-all.supabase.co';
const anon = envVar('VITE_SUPABASE_ANON_KEY');
const tokens = JSON.parse(fs.readFileSync(path.join(REPO, 'scripts/load/out/load-tokens.json'), 'utf8'));
const token = tokens.tokens[0].access_token || tokens.tokens[0];
const headers = { apikey: anon, Authorization: `Bearer ${token}`, Accept: 'application/json' };

const variants = [
  { label: 'GET null-literal', path: '/rest/v1/rpc/get_cached_feed_page?p_page=0&p_turismo_cursor=null' },
  { label: 'GET omit-cursor', path: '/rest/v1/rpc/get_cached_feed_page?p_page=0' },
  { label: 'GET empty-cursor', path: '/rest/v1/rpc/get_cached_feed_page?p_page=0&p_turismo_cursor=' },
];

for (const v of variants) {
  const res = await fetch(`${url}${v.path}`, { headers });
  const text = await res.text();
  console.log(JSON.stringify({ label: v.label, status: res.status, snip: text.slice(0, 180) }));
}

const post = await fetch(`${url}/rest/v1/rpc/get_cached_feed_page`, {
  method: 'POST',
  headers: { ...headers, 'Content-Type': 'application/json' },
  body: JSON.stringify({ p_page: 0, p_turismo_cursor: null }),
});
const pt = await post.text();
console.log(JSON.stringify({ label: 'POST', status: post.status, snip: pt.slice(0, 180) }));
