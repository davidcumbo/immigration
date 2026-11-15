/**
 * Reading the ad inventory (HIMMIH Ads delivery v2).
 *
 * The public inventory comes from /api/public/ad-inventory WITHOUT an Authorization header, so
 * every visitor gets the same edge-cached bytes (worker/cache/publicSurface.ts). Staff can ask for
 * the preview inventory instead (`?adsPreview=1`, see preview.ts): every placement, switched on or
 * not, plus ads still in review — authenticated, never cached, and refused by the database for
 * anyone who is not staff, in which case this quietly falls back to the public one.
 *
 * Nothing in the payload is trusted to be well-formed. `parseAdInventory` drops any unit that is
 * not exactly what the database promises (ids, a same-origin image path, an https destination
 * that passes the platform's URL guard, known placements and CTAs) rather than rendering it.
 */

import { useQuery } from '@tanstack/react-query';
import { supabase } from '../supabase';
import { safeHttpsHref } from '../safeUrl';
import { readAdsPreviewFlag } from './preview';
import {
  AD_CTAS,
  AD_PLACEMENTS,
  type AdContextCategory,
  type AdCta,
  type AdDeliveryConfig,
  type AdImage,
  type AdInventory,
  type AdPlacement,
  type AdUnit,
  type AdVideo,
} from './types';
import { platformUrl } from '../platform';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** `/media/` + the key `ads_register_media_asset` writes: `ads/<account>/<uuid>.<ext>`. */
const AD_IMAGE_PATH_RE = /^\/media\/ads\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.(?:jpe?g|png|webp)$/;
/** The same for a video (`ads_register_video_asset`): always an MP4. */
const AD_VIDEO_PATH_RE = /^\/media\/ads\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.mp4$/;
/** Longer than any creative the database accepts (`creative.video_max_seconds`), with room to raise it. */
const AD_VIDEO_MAX_MS = 600_000;
const COUNTRY_RE = /^[A-Z]{2}$/;
const LANGUAGE_RE = /^[a-z]{2,3}$/;
const CONTEXT_RE = /^[A-Z][A-Z_]{1,39}$/;

/** Serving rules when the payload omits one — the same defaults the database falls back to. */
export const DEFAULT_DELIVERY_CONFIG: AdDeliveryConfig = Object.freeze({
  feedSpacingMin: 8,
  feedSpacingMax: 12,
  shortsSpacingMin: 6,
  shortsSpacingMax: 10,
  storiesAfterGroups: 2,
  maxAdsPerSession: 12,
  maxAdsPerDay: 40,
  newUserGraceDays: 3,
  contexts: [],
}) as AdDeliveryConfig;

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= max ? trimmed : null;
}

function int(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : null;
}

function codes(value: unknown, pattern: RegExp, normalize: (code: string) => string): string[] {
  if (!Array.isArray(value)) return [];
  const out = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const code = normalize(item.trim());
    if (pattern.test(code)) out.add(code);
  }
  return [...out];
}

function parseImage(value: unknown): AdImage | null {
  if (!isObject(value) || typeof value.url !== 'string') return null;
  if (!AD_IMAGE_PATH_RE.test(value.url) || value.url.includes('..')) return null;
  return {
    url: value.url,
    width: int(value.width, 1, 20000),
    height: int(value.height, 1, 20000),
  };
}

function parseVideo(value: unknown): AdVideo | null {
  if (!isObject(value) || typeof value.url !== 'string' || typeof value.poster !== 'string') return null;
  if (!AD_VIDEO_PATH_RE.test(value.url) || value.url.includes('..')) return null;
  if (!AD_IMAGE_PATH_RE.test(value.poster) || value.poster.includes('..')) return null;
  const durationMs = int(value.duration_ms, 1, AD_VIDEO_MAX_MS);
  if (!durationMs) return null;
  return {
    url: value.url,
    poster: value.poster,
    width: int(value.width, 1, 20000),
    height: int(value.height, 1, 20000),
    durationMs,
  };
}

/** One unit, or null when anything about it is not what the database promises. */
export function parseAdUnit(value: unknown, preview: boolean): AdUnit | null {
  if (!isObject(value)) return null;
  const id = typeof value.id === 'string' && UUID_RE.test(value.id) ? value.id : null;
  const adSetId = typeof value.ad_set_id === 'string' && UUID_RE.test(value.ad_set_id) ? value.ad_set_id : null;
  if (!id || !adSetId) return null;

  const advertiser = isObject(value.advertiser) ? value.advertiser : null;
  const advertiserName = advertiser ? text(advertiser.name, 120) : null;
  if (!advertiser || !advertiserName) return null;
  const advertiserId = typeof advertiser.id === 'string' && UUID_RE.test(advertiser.id) ? advertiser.id : null;
  // Same-origin media path the Shorts Avatar already draws for a page logo — never a free URL.
  const rawAvatar = typeof advertiser.avatar_url === 'string' ? advertiser.avatar_url.trim() : '';
  const avatarUrl = rawAvatar
    && rawAvatar.startsWith('/media/')
    && !rawAvatar.includes('..')
    && rawAvatar.length <= 512
    ? rawAvatar
    : null;
  const pageId = typeof advertiser.page_id === 'string' && UUID_RE.test(advertiser.page_id)
    ? advertiser.page_id
    : null;
  const messageUserId = typeof advertiser.message_user_id === 'string' && UUID_RE.test(advertiser.message_user_id)
    ? advertiser.message_user_id
    : null;

  // An image ad has its image; a video ad its clip and poster — and the poster is then the still
  // every surface draws, so a surface that does not play video still shows the ad whole.
  const format = value.format === 'IMAGE' || value.format === 'VIDEO' ? value.format : null;
  if (!format) return null;
  const objective = typeof value.objective === 'string' && /^[A-Z_]{2,40}$/.test(value.objective)
    ? value.objective
    : null;
  const video = format === 'VIDEO' ? parseVideo(value.video) : null;
  if (format === 'VIDEO' && !video) return null;
  const image = video ? { url: video.poster, width: video.width, height: video.height } : parseImage(value.image);
  if (!image) return null;

  const headline = text(value.headline, 60);
  if (!headline) return null;
  const body = value.body === null || value.body === undefined ? null : text(value.body, 300);
  const cta = (AD_CTAS as readonly string[]).includes(value.cta as string) ? (value.cta as AdCta) : null;
  if (!cta) return null;

  const destinationUrl = safeHttpsHref(value.destination_url);
  if (!destinationUrl) return null;
  let destinationHost: string;
  try {
    destinationHost = new URL(destinationUrl).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }

  const placements = Array.isArray(value.placements)
    ? (value.placements.filter((code) => (AD_PLACEMENTS as readonly unknown[]).includes(code)) as AdPlacement[])
    : [];
  if (placements.length === 0) return null;

  const billingEvent = value.billing_event === 'CPM' || value.billing_event === 'CPC' ? value.billing_event : null;
  const bidCents = int(value.bid_cents, 1, 1_000_000);
  if (!billingEvent || !bidCents) return null;

  const targeting = isObject(value.targeting) ? value.targeting : {};
  const stats = isObject(value.stats) ? value.stats : {};
  const pacing = typeof value.pacing === 'number' && Number.isFinite(value.pacing)
    ? Math.min(1, Math.max(0, value.pacing))
    : null;
  return {
    id,
    adSetId,
    advertiser: {
      id: advertiserId,
      name: advertiserName,
      verified: advertiser.verified === true,
      avatarUrl,
      pageId,
      messageUserId,
    },
    format,
    objective,
    headline,
    body,
    cta,
    destinationUrl,
    // The host shown to the reader is the one the link really goes to, not a stored label.
    destinationHost,
    image,
    video,
    placements,
    billingEvent,
    bidCents,
    frequencyCapPerDay: int(value.frequency_cap_per_day, 1, 10),
    targeting: {
      destinations: codes(targeting.destinations, COUNTRY_RE, (c) => c.toUpperCase()),
      viewerCountries: codes(targeting.viewer_countries, COUNTRY_RE, (c) => c.toUpperCase()),
      languages: codes(targeting.languages, LANGUAGE_RE, (c) => c.toLowerCase()),
      contexts: codes(targeting.contexts, CONTEXT_RE, (c) => c.toUpperCase()),
      engagedPageIds: codes(targeting.engaged_page_ids, UUID_RE, (c) => c.toLowerCase()),
    },
    highRisk: value.high_risk === true,
    preview: preview && value.preview === true,
    stats: {
      impressions: int(stats.impressions, 0, Number.MAX_SAFE_INTEGER) ?? 0,
      clicks: int(stats.clicks, 0, Number.MAX_SAFE_INTEGER) ?? 0,
    },
    pacing,
    openReports: int(value.open_reports, 0, 1_000_000) ?? 0,
  };
}

function parseConfig(value: unknown): AdDeliveryConfig {
  const c = isObject(value) ? value : {};
  const d = DEFAULT_DELIVERY_CONFIG;
  const feedSpacingMin = int(c.feed_spacing_min, 2, 100) ?? d.feedSpacingMin;
  const shortsSpacingMin = int(c.shorts_spacing_min, 2, 100) ?? d.shortsSpacingMin;
  const contexts: AdContextCategory[] = Array.isArray(c.contexts)
    ? c.contexts.flatMap((entry) => {
        if (!isObject(entry) || typeof entry.code !== 'string' || !CONTEXT_RE.test(entry.code)) return [];
        return [{ code: entry.code, highRisk: entry.high_risk === true, panfilo: entry.panfilo === true }];
      })
    : [];
  return {
    feedSpacingMin,
    feedSpacingMax: Math.max(feedSpacingMin, int(c.feed_spacing_max, 2, 100) ?? d.feedSpacingMax),
    shortsSpacingMin,
    shortsSpacingMax: Math.max(shortsSpacingMin, int(c.shorts_spacing_max, 2, 100) ?? d.shortsSpacingMax),
    storiesAfterGroups: int(c.stories_after_groups, 1, 100) ?? d.storiesAfterGroups,
    maxAdsPerSession: int(c.max_ads_per_session, 0, 1000) ?? d.maxAdsPerSession,
    maxAdsPerDay: int(c.max_ads_per_day, 0, 1000) ?? d.maxAdsPerDay,
    newUserGraceDays: int(c.new_user_grace_days, 0, 365) ?? d.newUserGraceDays,
    contexts,
  };
}

/** The whole payload, or null when it is not the v2 envelope at all. */
export function parseAdInventory(value: unknown): AdInventory | null {
  if (!isObject(value) || value.version !== 2 || !Array.isArray(value.units)) return null;
  const preview = value.preview === true;
  const seen = new Set<string>();
  const units: AdUnit[] = [];
  for (const raw of value.units.slice(0, 200)) {
    const unit = parseAdUnit(raw, preview);
    if (!unit || seen.has(unit.id)) continue;
    seen.add(unit.id);
    units.push(unit);
  }
  return {
    generatedAt: typeof value.generated_at === 'string' ? value.generated_at : '',
    preview,
    config: parseConfig(value.config),
    units,
  };
}

async function fetchPublicInventory(): Promise<AdInventory | null> {
  try {
    // No Authorization header on purpose: this is the shared, edge-cached copy.
    const response = await fetch(platformUrl('/api/public/ad-inventory'));
    if (!response.ok) return null;
    return parseAdInventory(await response.json());
  } catch {
    // An inventory that fails to load must never take a surface down with it.
    return null;
  }
}

async function fetchPreviewInventory(): Promise<AdInventory | null> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (token) {
      const response = await fetch(platformUrl('/api/social/ad-inventory-preview'), {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (response.ok) {
        const parsed = parseAdInventory(await response.json());
        if (parsed) return parsed;
      }
    }
  } catch {
    // Fall through to the public inventory.
  }
  // Not staff (403), signed out or offline: the reader simply sees what everyone sees.
  return fetchPublicInventory();
}

/** How long one copy is used before asking again — matches the server's own cache tiers. */
const INVENTORY_STALE_MS = 2 * 60 * 1000;

/**
 * The inventory for this tab. One query shared by every placement on screen, so the Feed, a
 * Story and the detail page never disagree about which ads exist. `loading` is true only while the
 * first answer is on its way; a failed read settles to `inventory: null` (no ads), never to an error.
 */
export function useAdInventory(enabled: boolean): { inventory: AdInventory | null; loading: boolean } {
  const preview = readAdsPreviewFlag();
  const { data, isPending } = useQuery({
    queryKey: ['ads-inventory', preview ? 'preview' : 'public'],
    queryFn: preview ? fetchPreviewInventory : fetchPublicInventory,
    enabled,
    staleTime: INVENTORY_STALE_MS,
    gcTime: 30 * 60 * 1000,
    retry: false,
  });
  return { inventory: enabled ? data ?? null : null, loading: enabled && isPending };
}
