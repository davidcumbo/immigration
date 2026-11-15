/**
 * Does one ad match one reader on one surface — and if so, why.
 *
 * The rules, the same on every placement:
 *   - AND across dimensions, OR within one: an ad set aimed at destinations {PT, ES} and language
 *     {pt} matches a reader going to Spain who reads Portuguese.
 *   - A dimension the advertiser restricted needs the reader's signal to be KNOWN. Unknown country,
 *     unknown destination, nothing on screen to give a context: the ad is not shown. Showing it
 *     would be billing the advertiser for an audience they excluded.
 *   - Viewer countries match Cloudflare's country only — the same value ingestion checks, so the
 *     client never shows what the server would then refuse to count.
 *   - A known minor: no high-risk ad (immigration services, education abroad, money transfer, …)
 *     and no destination targeting — only contextual signals, as the DSA requires (art. 28).
 *
 * The reasons returned are what "Why am I seeing this ad?" tells the reader.
 */

import type { AdMatchReason, AdPlacement, AdSurfaceContext, AdUnit, AdViewer } from './types';

export type AdMatch =
  | { eligible: true; reasons: AdMatchReason[] }
  | { eligible: false; why: 'placement' | 'minor' | 'viewerCountry' | 'destination' | 'language' | 'context' | 'engagedPage' };

export function matchAdUnit(
  unit: AdUnit,
  viewer: AdViewer,
  surface: AdSurfaceContext,
  placement: AdPlacement,
): AdMatch {
  if (!unit.placements.includes(placement)) return { eligible: false, why: 'placement' };
  if (viewer.minor && unit.highRisk) return { eligible: false, why: 'minor' };

  const reasons: AdMatchReason[] = [];
  const t = unit.targeting;

  if (t.viewerCountries.length > 0) {
    if (!viewer.country || !t.viewerCountries.includes(viewer.country)) return { eligible: false, why: 'viewerCountry' };
    reasons.push({ kind: 'viewerCountry', country: viewer.country });
  }

  if (t.destinations.length > 0) {
    // A minor's journey is never used for advertising, so for them this is always "unknown".
    const destination = viewer.minor ? null : viewer.destination;
    if (!destination || !t.destinations.includes(destination)) return { eligible: false, why: 'destination' };
    reasons.push({ kind: 'destination', country: destination });
  }

  if (t.languages.length > 0) {
    const language = viewer.languages.find((code) => t.languages.includes(code));
    if (!language) return { eligible: false, why: 'language' };
    reasons.push({ kind: 'language', language });
  }

  if (t.contexts.length > 0) {
    const context = surface.contexts.find((code) => t.contexts.includes(code));
    if (!context) return { eligible: false, why: 'context' };
    reasons.push({ kind: 'context', context });
  }

  const engagedPages = t.engagedPageIds ?? [];
  if (engagedPages.length > 0) {
    const viewerPages = viewer.engagedPageIds ?? [];
    const pageId = viewerPages.find((id) => engagedPages.includes(id));
    if (!pageId) return { eligible: false, why: 'engagedPage' };
    reasons.push({ kind: 'engagedPage', pageId });
  }

  return { eligible: true, reasons: reasons.length > 0 ? reasons : [{ kind: 'broad' }] };
}

/** The new-user grace period: no ads at all in an account's first days. */
export function inNewUserGrace(viewer: AdViewer, graceDays: number, now: number): boolean {
  if (graceDays <= 0 || !viewer.accountCreatedAt) return false;
  const created = Date.parse(viewer.accountCreatedAt);
  if (Number.isNaN(created)) return false;
  return now - created < graceDays * 24 * 60 * 60 * 1000;
}

/**
 * What a delivery event records as evidence of the match (`ad_delivery_events.signals`): which
 * dimensions matched and the on-screen context — never the reader's country, destination or
 * languages themselves. The server already holds the country it trusts; the rest is not needed to
 * settle a dispute and so is not collected.
 */
export function matchSignals(reasons: AdMatchReason[]): Record<string, unknown> {
  const matched = [...new Set(reasons.map((reason) => reason.kind))];
  // A search's context is evidence like any other; the search itself never leaves the browser.
  const contexts = [...new Set(reasons.flatMap((reason) => {
    if (reason.kind === 'context') return [reason.context];
    if (reason.kind === 'search' && reason.context) return [reason.context];
    return [];
  }))];
  return contexts.length > 0 ? { matched, contexts } : { matched };
}
