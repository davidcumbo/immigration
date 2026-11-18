/**
 * Opening `/publicidade/:id` without an intermediate skeleton.
 *
 * The reader already has the unit on the card/slide that was tapped. Passing it in router
 * state lets AdDetailPage draw at once. Prefetching the page chunk before the click means
 * RouteShell never has to wait for a download either.
 */

import { dataSaverOn } from '../dataUsage';
import { safeHttpsHref } from '../safeUrl';
import { AD_CTAS, type AdPlacement, type AdSlotChoice, type AdUnit } from './types';

export const importAdDetailPage = () =>
  import('../../pages/AdDetailPage').then((m) => ({ default: m.AdDetailPage }));

let adDetailPrefetched = false;

/** Warms the ad detail chunk once so a tap does not wait behind RouteShell. */
export function prefetchAdDetail(
  importer: () => Promise<unknown> = importAdDetailPage,
): void {
  if (adDetailPrefetched || dataSaverOn()) return;
  adDetailPrefetched = true;
  importer().catch(() => {
    adDetailPrefetched = false;
  });
}

export function adDetailPath(unitId: string, placement: AdPlacement): string {
  return `/publicidade/${unitId}?p=${placement}`;
}

/** Router state carried from every surface that already holds the unit. */
export function adDetailState(choice: Pick<AdSlotChoice, 'unit' | 'reasons'>): {
  adReasons: AdSlotChoice['reasons'];
  adUnit: AdUnit;
} {
  return { adReasons: choice.reasons, adUnit: choice.unit };
}

/**
 * The unit handed through history state — only when it matches this route id and still
 * looks like a real inventory unit (never raw attacker-shaped history).
 */
export function unitFromAdDetailState(state: unknown, id: string | undefined): AdUnit | null {
  if (!id) return null;
  const raw = (state as { adUnit?: unknown } | null)?.adUnit;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const unit = raw as AdUnit;
  if (unit.id !== id) return null;
  if (typeof unit.headline !== 'string' || !unit.headline.trim()) return null;
  if (!unit.advertiser || typeof unit.advertiser.name !== 'string' || !unit.advertiser.name.trim()) return null;
  if (!safeHttpsHref(unit.destinationUrl)) return null;
  if (unit.format !== 'IMAGE' && unit.format !== 'VIDEO') return null;
  if (!(AD_CTAS as readonly string[]).includes(unit.cta)) return null;
  return unit;
}
