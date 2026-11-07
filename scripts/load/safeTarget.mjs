/**
 * The one gate every load tool passes its target through BEFORE it opens a socket.
 *
 * Rule (owner): no load is ever aimed at production — immitrip.com, the production Supabase
 * project, the production Worker — without a written authorisation naming day, time and volume.
 * Nothing in this file lets a flag or an environment variable override that. Production
 * hostnames are refused unconditionally; when the owner authorises a production run in
 * writing, the change is made HERE, in a reviewed commit, not at the command line.
 *
 * Two layers, both must pass:
 *   1. DENY  — a production hostname (or a subdomain of one) is refused whatever else is true.
 *   2. ALLOW — only loopback, private networks and `.localhost` are accepted by default. Any
 *              other host (a staging Worker, a throwaway Supabase project) must be named
 *              exactly in LOAD_STAGING_HOSTS (comma-separated hostnames, no wildcards).
 *
 * An allow-list rather than a deny-list alone: a deny-list only knows the names we remembered
 * to write down, an allow-list refuses the one we forgot.
 */

/** Hostnames that are production, matched exactly or as a parent domain. */
export const PRODUCTION_HOSTS = Object.freeze([
  'immitrip.com', // site, app., business., ads., media., api. …
  'himmih.supabase.co', // the production Supabase custom domain (wrangler SUPABASE_URL)
  'aqntoiismiwfjnknjhyk.supabase.co', // the production Supabase project ref
  'immi7.pages.dev', // the production Pages project and its previews
]);

/** `immigration[-*].<account>.workers.dev` is the production Worker's own name. */
const PRODUCTION_WORKER_LABEL = /^immigration(-[a-z0-9-]+)?$/;

/**
 * @param {string} hostname  lower-cased, no trailing dot
 * @returns {boolean}
 */
export function isProductionHost(hostname) {
  for (const host of PRODUCTION_HOSTS) {
    if (hostname === host || hostname.endsWith(`.${host}`)) return true;
  }
  const labels = hostname.split('.');
  if (labels.length >= 3 && labels.at(-1) === 'dev' && labels.at(-2) === 'workers' && PRODUCTION_WORKER_LABEL.test(labels[0])) {
    return true;
  }
  return false;
}

/** @param {string} hostname */
function isLoopbackOrPrivate(hostname) {
  if (hostname === 'localhost' || hostname.endsWith('.localhost')) return true;
  // URL() keeps IPv6 literals in brackets.
  const bare = hostname.replace(/^\[|\]$/g, '');
  if (bare === '::1') return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(bare);
  if (!v4) return false;
  const [a, b] = [Number(v4[1]), Number(v4[2])];
  const octets = v4.slice(1).map(Number);
  if (octets.some((octet) => octet > 255)) return false;
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/**
 * @param {string} raw  a URL as typed on the command line or read from the environment
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{ ok: true, hostname: string, kind: 'local' | 'staging' } | { ok: false, hostname: string | null, reason: string }}
 */
export function classifyTarget(raw, env = process.env) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, hostname: null, reason: `"${raw}" is not a valid URL` };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:' && url.protocol !== 'ws:' && url.protocol !== 'wss:') {
    return { ok: false, hostname: url.hostname || null, reason: `unsupported scheme ${url.protocol}` };
  }
  if (url.username || url.password) {
    return { ok: false, hostname: url.hostname, reason: 'credentials inside the URL are not accepted' };
  }
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!hostname) return { ok: false, hostname: null, reason: 'no hostname' };

  if (isProductionHost(hostname)) {
    return {
      ok: false,
      hostname,
      reason: `${hostname} is PRODUCTION. Load against production needs the owner's written authorisation (day, time, volume) and a reviewed change to scripts/load/safeTarget.mjs — there is no flag for it`,
    };
  }
  if (isLoopbackOrPrivate(hostname)) return { ok: true, hostname, kind: 'local' };

  const staging = (env.LOAD_STAGING_HOSTS ?? '')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
  if (staging.includes(hostname)) return { ok: true, hostname, kind: 'staging' };
  return {
    ok: false,
    hostname,
    reason: `${hostname} is neither local nor a declared staging host. If it really is a staging copy, list it exactly in LOAD_STAGING_HOSTS=${hostname}`,
  };
}

/**
 * @param {string} raw
 * @param {string} label  what the URL is for, for the message ("--base", "LOAD_BASE_URL")
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string}      the same URL, once it is known to be safe
 */
export function assertSafeTarget(raw, label, env = process.env) {
  const verdict = classifyTarget(raw, env);
  if (!verdict.ok) throw new Error(`Refusing ${label}: ${verdict.reason}.`);
  return raw;
}
