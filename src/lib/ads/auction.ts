/**
 * The ad auction (HIMMIH Ads delivery v2) — how one slot chooses between the ads eligible for it.
 *
 * Modelled on how the large networks rank ads ("total value"), with the inputs this platform has:
 *
 *   score = expected value per impression × relevance × pacing × quality
 *
 *   expected value  what the advertiser pays for this impression, in cents. CPM: bid / 1000. CPC:
 *                   bid × the estimated chance this impression becomes a link click, learned from
 *                   the campaign's own last 14 days and pulled toward a platform prior until it
 *                   has enough impressions to speak for itself — so a new campaign is neither
 *                   starved nor flattered by its first few clicks.
 *   relevance       +25% for every targeting dimension the reader actually matched (destination,
 *                   language, country, context). An ad aimed at this person beats a broad one at
 *                   the same price: delivery goes first to the audience the advertiser chose.
 *   pacing          a DAILY budget is spread over the day. A campaign spending ahead of the clock
 *                   bids less often, instead of exhausting itself in the morning.
 *   quality         open reader reports lower an ad's weight while staff review it.
 *
 * The slot then draws among the candidates with weights proportional to score², so the strongest
 * ad wins most slots while the others keep rotating (and keep learning their click rate). Ingestion
 * re-checks every rule on the server; this only decides what is SHOWN.
 */

import type { AdMatchReason, AdUnit } from './types';

export const AUCTION = Object.freeze({
  /** Link clicks per viewable impression assumed before a campaign has history. */
  priorClickRate: 0.01,
  /** How many impressions of evidence the prior is worth. */
  priorWeight: 200,
  /** Score bonus per matched targeting dimension. */
  relevanceStep: 0.25,
  /** Pacing never removes a campaign entirely; it only lowers how often it competes. */
  minPacing: 0.1,
  /** Weights are score^sharpness: higher → the best ad wins more of the slots. */
  sharpness: 2,
});

export function estimatedClickRate(stats: AdUnit['stats']): number {
  const impressions = Math.max(0, stats.impressions);
  const clicks = Math.max(0, stats.clicks);
  // Never above 1: link clicks and viewable impressions are counted separately, and a click from
  // a shared ad page can outnumber views early on.
  return Math.min(1, (clicks + AUCTION.priorClickRate * AUCTION.priorWeight) / (impressions + AUCTION.priorWeight));
}

/** Cents the advertiser is expected to pay for one viewable impression. */
export function expectedValue(unit: Pick<AdUnit, 'billingEvent' | 'bidCents' | 'stats'>): number {
  return unit.billingEvent === 'CPM' ? unit.bidCents / 1000 : unit.bidCents * estimatedClickRate(unit.stats);
}

export function relevanceFactor(reasons: AdMatchReason[]): number {
  // A search match counts once for answering the search, and once more for each of a context and
  // a country the search was about — "estudar em Portugal" puts a study-abroad ad for Portugal
  // above one that only shares a word with it.
  const specific = reasons.reduce((sum, reason) => {
    if (reason.kind === 'broad') return sum;
    if (reason.kind === 'search') return sum + 1 + (reason.context ? 1 : 0) + (reason.country ? 1 : 0);
    return sum + 1;
  }, 0);
  return 1 + AUCTION.relevanceStep * specific;
}

/** 1 on or behind schedule; below 1 when today's spend is running ahead of the UTC clock. */
export function pacingFactor(pacing: number | null, now: number): number {
  if (pacing === null) return 1;
  const date = new Date(now);
  const dayFraction = (date.getUTCHours() * 3600 + date.getUTCMinutes() * 60 + date.getUTCSeconds()) / 86400;
  if (pacing <= dayFraction) return 1;
  const remainingBudget = Math.max(0, 1 - pacing);
  const remainingDay = Math.max(0.02, 1 - dayFraction);
  return Math.max(AUCTION.minPacing, Math.min(1, remainingBudget / remainingDay));
}

export function qualityFactor(openReports: number): number {
  return 1 / (1 + Math.max(0, openReports));
}

export function auctionScore(unit: AdUnit, reasons: AdMatchReason[], now: number): number {
  return expectedValue(unit) * relevanceFactor(reasons) * pacingFactor(unit.pacing, now) * qualityFactor(unit.openReports);
}

/**
 * Draws one candidate, with probability proportional to score^sharpness. `random` is a value in
 * [0, 1) — seeded by the caller, so a slot's draw is reproducible.
 */
export function pickByAuction<T extends { unit: AdUnit; reasons: AdMatchReason[] }>(
  candidates: T[],
  now: number,
  random: number,
): T | null {
  if (candidates.length === 0) return null;
  const weights = candidates.map(({ unit, reasons }) => Math.pow(Math.max(0, auctionScore(unit, reasons, now)), AUCTION.sharpness));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (!(total > 0) || !Number.isFinite(total)) return candidates[Math.floor(random * candidates.length)] ?? candidates[0];
  let ticket = random * total;
  for (let i = 0; i < candidates.length; i++) {
    ticket -= weights[i];
    if (ticket < 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}
