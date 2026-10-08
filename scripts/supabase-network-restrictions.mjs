#!/usr/bin/env node
// Supabase network restrictions, operated from the terminal with the guard rails the edge
// database path needs (docs/runbooks/edge-db.md). The project has been DENY-ALL since 2026-09-02
// ({"dbAllowedCidrs":[],"dbAllowedCidrsV6":[]} — empty lists are the deny-all form); the only
// thing ever added is the tunnel host's own address, as a host route.
//
//   node scripts/supabase-network-restrictions.mjs [plan] [--allow <cidr>]...   diff only (default)
//   node scripts/supabase-network-restrictions.mjs get                            the current lists
//   node scripts/supabase-network-restrictions.mjs apply --allow <cidr> [--allow <cidr>]...
//   node scripts/supabase-network-restrictions.mjs rollback --state <file>
//
// Rules: apply refuses any CIDR broader than /32 (IPv4) or /128 (IPv6), refuses 0.0.0.0/0 and
// ::/0, a list longer than 4, duplicates and an empty list; the applied list REPLACES the current
// one (never Cloudflare's shared ranges). Before writing it records the previous lists to a JSON
// file in the OS temp directory (never in the repository) and prints before/after; rollback
// re-applies a recorded file (an empty recorded list is deny-all again). The token comes from
// SUPABASE_ACCESS_TOKEN or the repository's gitignored .mcp.json and is never printed.
//
// Management API (api.supabase.com, OpenAPI read 2026-10-08):
//   GET  /v1/projects/{ref}/network-restrictions        → { entitlement, config: { dbAllowedCidrs, dbAllowedCidrsV6 }, old_config?, status }
//   POST /v1/projects/{ref}/network-restrictions/apply  { dbAllowedCidrs, dbAllowedCidrsV6 } → 201, same shape
import fs from 'node:fs';
import { isIPv4, isIPv6 } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_REF = 'aqntoiismiwfjnknjhyk';
export const API_BASE = 'https://api.supabase.com';
export const MAX_ALLOWED = 4;

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// One address, as a host route. A bare address is accepted and written with its host prefix;
// anything wider than a single host is refused — that is the whole point of the allowlist.
export function parseCidr(text) {
  const raw = String(text ?? '').trim();
  const slash = raw.indexOf('/');
  const address = slash < 0 ? raw : raw.slice(0, slash);
  const prefixText = slash < 0 ? null : raw.slice(slash + 1);
  if (isIPv4(address)) {
    const prefix = prefixText === null ? 32 : Number(prefixText);
    if (!/^\d{1,3}$/.test(prefixText ?? '32') || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) throw new Error(`${raw}: not a valid IPv4 CIDR`);
    if (address === '0.0.0.0' || prefix === 0) throw new Error(`${raw}: 0.0.0.0/0 would open the database to the whole internet`);
    if (prefix !== 32) throw new Error(`${raw}: broader than a single host (/32); the allowlist holds host routes only`);
    return { kind: 'v4', cidr: `${address}/32` };
  }
  if (isIPv6(address)) {
    const prefix = prefixText === null ? 128 : Number(prefixText);
    if (!/^\d{1,3}$/.test(prefixText ?? '128') || !Number.isInteger(prefix) || prefix < 0 || prefix > 128) throw new Error(`${raw}: not a valid IPv6 CIDR`);
    if (/^[0:]+$/.test(address) || prefix === 0) throw new Error(`${raw}: ::/0 would open the database to the whole internet`);
    if (prefix !== 128) throw new Error(`${raw}: broader than a single host (/128); the allowlist holds host routes only`);
    return { kind: 'v6', cidr: `${address.toLowerCase()}/128` };
  }
  throw new Error(`${raw}: not an IP address`);
}

// The two lists the API takes, from the operator's --allow values.
export function buildAllowlist(values) {
  if (values.length === 0) throw new Error('nothing to allow: pass --allow <cidr> (to return to deny-all use rollback with the recorded state)');
  if (values.length > MAX_ALLOWED) throw new Error(`${values.length} entries: the allowlist never holds more than ${MAX_ALLOWED}`);
  const lists = { dbAllowedCidrs: [], dbAllowedCidrsV6: [] };
  const seen = new Set();
  for (const value of values) {
    const { kind, cidr } = parseCidr(value);
    if (seen.has(cidr)) throw new Error(`${cidr} is listed twice`);
    seen.add(cidr);
    (kind === 'v4' ? lists.dbAllowedCidrs : lists.dbAllowedCidrsV6).push(cidr);
  }
  return lists;
}

// A recorded state is re-applied only if it would pass the same rules, except that empty lists
// (deny-all) are what we expect to find recorded and are always allowed back.
export function validateRecorded(lists) {
  if (!lists || !Array.isArray(lists.dbAllowedCidrs) || !Array.isArray(lists.dbAllowedCidrsV6)) {
    throw new Error('the state file does not hold dbAllowedCidrs / dbAllowedCidrsV6 arrays');
  }
  const all = [...lists.dbAllowedCidrs, ...lists.dbAllowedCidrsV6];
  if (all.length === 0) return { dbAllowedCidrs: [], dbAllowedCidrsV6: [] };
  const rebuilt = buildAllowlist(all);
  return rebuilt;
}

export function listsOf(response) {
  const config = response?.config ?? response ?? {};
  return {
    dbAllowedCidrs: Array.isArray(config.dbAllowedCidrs) ? [...config.dbAllowedCidrs] : [],
    dbAllowedCidrsV6: Array.isArray(config.dbAllowedCidrsV6) ? [...config.dbAllowedCidrsV6] : [],
  };
}

export function diffLists(before, after) {
  const flat = (l) => [...l.dbAllowedCidrs, ...l.dbAllowedCidrsV6];
  const a = new Set(flat(before));
  const b = new Set(flat(after));
  return { added: [...b].filter((x) => !a.has(x)), removed: [...a].filter((x) => !b.has(x)) };
}

function readToken(env, repoRoot) {
  if (env.SUPABASE_ACCESS_TOKEN) return env.SUPABASE_ACCESS_TOKEN;
  const file = path.join(repoRoot, '.mcp.json');
  try {
    const token = JSON.parse(fs.readFileSync(file, 'utf8'))?.mcpServers?.supabase?.env?.SUPABASE_ACCESS_TOKEN;
    if (token) return token;
  } catch {
    // Fall through to the single message below; the reason (missing file, bad JSON) is not secret
    // but is not useful either.
  }
  throw new Error('no SUPABASE_ACCESS_TOKEN in the environment and none in the repository\'s .mcp.json');
}

async function call(fetchImpl, token, method, pathname, body) {
  const response = await fetchImpl(`${API_BASE}${pathname}`, {
    method,
    headers: { authorization: `Bearer ${token}`, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  if (!response.ok) {
    // The API's own error text never contains our token; still, keep it short.
    throw new Error(`${method} ${pathname} answered ${response.status}: ${text.slice(0, 300)}`);
  }
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`${method} ${pathname} answered ${response.status} with a body that is not JSON`);
  }
}

function describe(label, lists, status) {
  const v4 = lists.dbAllowedCidrs.length ? lists.dbAllowedCidrs.join(', ') : '(none)';
  const v6 = lists.dbAllowedCidrsV6.length ? lists.dbAllowedCidrsV6.join(', ') : '(none)';
  const mode = lists.dbAllowedCidrs.length + lists.dbAllowedCidrsV6.length === 0 ? 'DENY-ALL' : 'allowlist';
  return `${label}: ${mode}  IPv4 ${v4}  IPv6 ${v6}${status ? `  [${status}]` : ''}`;
}

function parseArgs(argv) {
  const positional = [];
  const allow = [];
  let state = null;
  let ref = DEFAULT_REF;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--allow') {
      if (argv[i + 1] === undefined) throw new Error('--allow needs a value');
      allow.push(argv[++i]);
    } else if (arg === '--state') {
      if (argv[i + 1] === undefined) throw new Error('--state needs a file');
      state = argv[++i];
    } else if (arg === '--ref') {
      if (!/^[a-z]{20}$/.test(argv[i + 1] ?? '')) throw new Error('--ref needs a 20-letter project ref');
      ref = argv[++i];
    } else if (arg.startsWith('--')) {
      throw new Error(`unknown option ${arg}`);
    } else {
      positional.push(arg);
    }
  }
  return { command: positional[0] ?? 'plan', allow, state, ref };
}

const USAGE = `supabase-network-restrictions — plan | get | apply --allow <cidr>... | rollback --state <file>  [--ref <project ref>]`;

export async function run(argv, io = {}) {
  const out = io.stdout ?? ((line) => process.stdout.write(`${line}\n`));
  const err = io.stderr ?? ((line) => process.stderr.write(`${line}\n`));
  const fetchImpl = io.fetch ?? globalThis.fetch;
  const env = io.env ?? process.env;
  const tmpdir = io.tmpdir ?? os.tmpdir();
  const now = io.now ?? (() => new Date());
  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (error) {
    err(`${error.message}\n${USAGE}`);
    return 2;
  }
  const { command, allow, state, ref } = parsed;
  if (!['plan', 'get', 'apply', 'rollback'].includes(command)) {
    err(`unknown command ${command}\n${USAGE}`);
    return 2;
  }

  // Everything that can be refused is refused before a token is read or a request is made.
  let proposed = null;
  try {
    if (command === 'apply') proposed = buildAllowlist(allow);
    if (command === 'plan' && allow.length > 0) proposed = buildAllowlist(allow);
    if (command === 'rollback') {
      if (!state) throw new Error('rollback needs --state <file>');
      const recorded = JSON.parse(fs.readFileSync(state, 'utf8'));
      proposed = validateRecorded(recorded.previous ?? recorded);
      if (recorded.ref && recorded.ref !== ref) throw new Error(`the state file was recorded for project ${recorded.ref}, not ${ref}`);
    }
  } catch (error) {
    err(`refused: ${error.message}`);
    return 2;
  }

  let token;
  try {
    token = readToken(env, io.repoRoot ?? REPO_ROOT);
  } catch (error) {
    err(error.message);
    return 2;
  }
  const pathname = `/v1/projects/${ref}/network-restrictions`;

  try {
    const current = await call(fetchImpl, token, 'GET', pathname);
    const before = listsOf(current);
    out(describe('current', before, current.status));
    if (command === 'get') return 0;

    if (command === 'plan') {
      if (!proposed) {
        out('plan: nothing proposed — pass --allow <cidr> to see the diff (nothing is written by plan)');
        return 0;
      }
      const { added, removed } = diffLists(before, proposed);
      out(describe('proposed', proposed));
      out(`plan: +${added.length} ${added.join(', ') || '-'}   -${removed.length} ${removed.join(', ') || '-'}   (nothing written)`);
      return 0;
    }

    // apply / rollback: record what is there, then replace it.
    const stamp = now().toISOString().replace(/[:.]/g, '-');
    const stateFile = path.join(tmpdir, `himmih-network-restrictions-${stamp}.json`);
    fs.writeFileSync(stateFile, `${JSON.stringify({ ref, recordedAt: now().toISOString(), command, previous: before, applied: proposed }, null, 2)}\n`);
    out(`recorded the previous lists to ${stateFile}`);
    const { added, removed } = diffLists(before, proposed);
    out(describe('applying', proposed));
    out(`${command}: +${added.length} ${added.join(', ') || '-'}   -${removed.length} ${removed.join(', ') || '-'}`);
    await call(fetchImpl, token, 'POST', `${pathname}/apply`, proposed);
    const after = await call(fetchImpl, token, 'GET', pathname);
    out(describe('after', listsOf(after), after.status));
    out(`rollback with: node scripts/supabase-network-restrictions.mjs rollback --state "${stateFile}"`);
    return 0;
  } catch (error) {
    err(`failed: ${error.message}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2)).then((code) => process.exit(code));
}
