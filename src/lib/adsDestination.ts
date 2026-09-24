/**
 * Advertiser destination URL rules — the TypeScript mirror of
 * public.ads_destination_host() (supabase/migrations/20260924120100_himmih_ads_campaigns_ledger.sql).
 *
 * The database function is the authority; this copy exists so Ads Manager can explain a bad
 * URL before a round trip, and so any future server-side URL inspection (e.g. a safe-browsing
 * lookup) is forced through the same allowlist before a request could ever be made. Both are
 * covered by the same vectors (src/lib/adsDestination.test.ts and supabase/tests).
 *
 * Accepted: https only, no credentials, default port only, a public DNS name with a dot.
 * Refused: every IP literal (v4 dotted/decimal/hex, v6), localhost, .local/.internal and other
 * private-use suffixes, cloud metadata hosts — which is what makes SSRF against an advertiser
 * URL structurally impossible rather than a matter of range-checking.
 */

const LABEL = '[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?';
const HOST_RE = new RegExp(`^${LABEL}(\\.${LABEL})+$`);
const PRIVATE_SUFFIX_RE = /(^|\.)(localhost|local|internal|localdomain|home|lan|intranet|corp|test|invalid|example)$/;
const UNSAFE_CHARS_RE = /[\s\\<>"`{}|^]/;

export function adsDestinationHost(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const url = value.trim();
  if (!url || url.length > 2048 || UNSAFE_CHARS_RE.test(url)) return null;
  if (!/^https:\/\//i.test(url)) return null;
  const authority = url.slice('https://'.length).split(/[/?#]/, 1)[0];
  if (!authority || authority.includes('@')) return null;
  let host = authority;
  if (host.includes(':')) {
    if (!host.endsWith(':443')) return null;
    host = host.slice(0, -':443'.length);
  }
  host = host.toLowerCase().replace(/\.+$/, '');
  if (!HOST_RE.test(host)) return null;
  if (/^[0-9.]+$/.test(host)) return null;
  if (PRIVATE_SUFFIX_RE.test(host) || host === 'metadata.google.internal') return null;
  if (/\.[0-9]+$/.test(host) || /(^|\.)0x[0-9a-f]+(\.|$)/.test(host)) return null;
  return host;
}
