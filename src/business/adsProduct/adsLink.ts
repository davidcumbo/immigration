import { activeBusinessLocale } from '../i18n/runtime';

/**
 * The HIMMIH Ads address next to this Business host (business.immitrip.com → ads.immitrip.com).
 * Ads keeps its own session: if the person is not signed in there yet, Ads signs them in from
 * HIMMIH (its own SSO) — no password, no token carried in the URL.
 */
export function adsOrigin(): string {
  const { protocol, host } = window.location;
  return host.startsWith('business.') ? `${protocol}//ads.${host.slice('business.'.length)}` : 'https://ads.immitrip.com';
}

/**
 * Opens Ads on one advertiser account, or prefilled to promote a Talent job. Both are only hints:
 * Ads selects the account only if the person is a member of it, and checks the job reference in
 * its database (ads_talent_job_reference).
 */
export function adsAccountUrl(accountId: string | null, jobId?: string): string {
  const base = adsOrigin();
  if (jobId && accountId) return `${base}/campaigns/new?account=${encodeURIComponent(accountId)}&job=${encodeURIComponent(jobId)}`;
  return accountId ? `${base}/?account=${encodeURIComponent(accountId)}` : `${base}/`;
}

/** Opens a draft campaign on Ads so the team can add creatives and submit. */
export function adsCampaignEditUrl(accountId: string, campaignId: string): string {
  const base = adsOrigin();
  return `${base}/campaigns/${encodeURIComponent(campaignId)}/edit?account=${encodeURIComponent(accountId)}`;
}

/** Opens the creatives library for one advertiser account. */
export function adsCreativesUrl(accountId: string): string {
  return `${adsOrigin()}/creatives?account=${encodeURIComponent(accountId)}`;
}

export function formatMoney(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat(activeBusinessLocale(), { style: 'currency', currency }).format(Number(cents || 0) / 100);
  } catch {
    return `${(Number(cents || 0) / 100).toFixed(2)} ${currency}`;
  }
}
