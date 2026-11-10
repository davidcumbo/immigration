#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ACCOUNT = '17c5b1e08e1e88ce1d6490ab28ddc4a3';

function readCfToken() {
  if (process.env.CF_API_TOKEN) return process.env.CF_API_TOKEN;
  for (const line of fs.readFileSync(path.join(REPO, '.env'), 'utf8').split('\n')) {
    const m = /^\s*CF_API_TOKEN\s*=\s*(.*)\s*$/.exec(line);
    if (m) return m[1].replace(/^["']|["']$/g, '');
  }
  throw new Error('CF_API_TOKEN missing');
}

async function cf(method, apiPath, body) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${apiPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${readCfToken()}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!json.success) throw new Error(JSON.stringify(json.errors || json).slice(0, 300));
  return json.result;
}

async function main() {
  await cf('POST', `/accounts/${ACCOUNT}/workers/scripts/immigration/subdomain`, {
    enabled: true,
    previews_enabled: true,
  });
  const sub = await cf('GET', `/accounts/${ACCOUNT}/workers/subdomain`);
  const base = `https://immigration.${sub.subdomain}.workers.dev`;
  const raw = JSON.parse(fs.readFileSync(path.join(REPO, 'scripts/load/out/load-tokens.json'), 'utf8'));
  const token = raw.tokens[0].access_token || raw.tokens[0];
  const paths = ['/api/home/page', '/api/feed/page?page=0', '/api/feed/page?page=1'];
  try {
    for (const p of paths) {
      const r = await fetch(`${base}${p}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          'User-Agent': 'himmih-soak/1.0',
          'Cache-Control': 'no-store',
        },
      });
      const t = await r.text();
      console.log(JSON.stringify({
        path: p,
        status: r.status,
        len: t.length,
        snip: t.slice(0, 100).replace(/\s+/g, ' '),
      }));
    }
  } finally {
    await cf('POST', `/accounts/${ACCOUNT}/workers/scripts/immigration/subdomain`, {
      enabled: false,
      previews_enabled: false,
    });
    console.log('workers.dev OFF');
  }
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
