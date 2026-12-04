/**
 * Opening `/publicidade/:id` without an intermediate skeleton.
 *
 * The public ad page still exists for shares, but the normal reader flow now opens the ad's
 * actual destination directly (message inbox or advertiser site) without the intermediate page.
 * This module keeps the share-page helpers and the shared direct-open helper together because
 * every ad surface already depends on it.
 */

import { dataSaverOn } from '../dataUsage';
import { openMessages } from '../desktopMessages';
import { adEvents } from '../adEvents';
import { openSafeExternalUrl } from '../openSafeExternalUrl';
import { matchSignals } from './targeting';
import { mintClickId, withHimmihClickParam } from './clickId';
import { safeHttpsHref } from '../safeUrl';
import { AD_CTAS, type AdPlacement, type AdSlotChoice, type AdUnit } from './types';
import type { NavigateFunction } from 'react-router-dom';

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

/** Opens an ad's actual destination with the same tracking the detail page used to do. */
export function openAdTarget(
  choice: Pick<AdSlotChoice, 'unit' | 'placement' | 'preview' | 'reasons'>,
  viewerId: string | null,
  navigate: NavigateFunction,
): void {
  const messageUserId = choice.unit.cta === 'SEND_MESSAGE' ? choice.unit.advertiser.messageUserId : null;
  if (messageUserId) {
    if (viewerId) {
      adEvents.track({
        viewerId,
        unitId: choice.unit.id,
        type: 'CONVERSION',
        placement: choice.placement,
        preview: choice.preview,
        signals: { kind: 'message', ...matchSignals(choice.reasons) },
      });
      adEvents.flushNow();
    }
    openMessages(navigate, `/messages?type=user&id=${messageUserId}`);
    return;
  }

  const href = safeHttpsHref(choice.unit.destinationUrl);
  if (!href) return;
  const clickId = mintClickId();
  if (viewerId) {
    adEvents.track({
      viewerId,
      unitId: choice.unit.id,
      type: 'LINK_CLICK',
      placement: choice.placement,
      preview: choice.preview,
      signals: { click_id: clickId, ...matchSignals(choice.reasons) },
    });
    adEvents.flushNow();
  }
  openSafeExternalUrl(withHimmihClickParam(href, clickId));
}
