/**
 * Outbound ad click ids for the site conversion pixel (`himmih_click`).
 * Minted on LINK_CLICK; the advertiser site (or a HIMMIH pixel hit) sends the same token back.
 */

const CLICK_PARAM = 'himmih_click';

/** 32 hex chars (≥16 required by ads_mint / ads_record_site_conversion). */
export function mintClickId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Appends himmih_click to an https destination, preserving query and hash. */
export function withHimmihClickParam(destinationUrl: string, clickId: string): string {
  if (!clickId || clickId.length < 16) return destinationUrl;
  try {
    const url = new URL(destinationUrl);
    if (url.protocol !== 'https:') return destinationUrl;
    url.searchParams.set(CLICK_PARAM, clickId);
    return url.toString();
  } catch {
    return destinationUrl;
  }
}

export { CLICK_PARAM as HIMMIH_CLICK_PARAM };
