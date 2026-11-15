/**
 * HIMMIH Ads delivery v2 — the shapes every placement shares.
 *
 * The inventory is ONE payload for every surface (`public_ad_inventory()`, served edge-cached at
 * /api/public/ad-inventory). It carries no reader in it; everything per-reader happens on the
 * client against these types, and is re-checked by ingestion where the server can know the answer
 * (supabase/migrations/20261003120000 and 20261003130000).
 */

export const AD_PLACEMENTS = ['FEED', 'SHORTS', 'STORIES', 'EXPLORE', 'SEARCH', 'PANFILO_SPONSORED', 'NOTIFICATIONS'] as const;
export type AdPlacement = (typeof AD_PLACEMENTS)[number];

export const AD_CTAS = [
  'LEARN_MORE', 'BOOK_NOW', 'APPLY_NOW', 'CONTACT_US', 'SIGN_UP', 'GET_QUOTE', 'SEND_MESSAGE', 'VIEW_PROFILE',
] as const;
export type AdCta = (typeof AD_CTAS)[number];

export type AdFormat = 'IMAGE' | 'VIDEO';
export type AdBillingEvent = 'CPM' | 'CPC';

export interface AdImage {
  /** Same-origin path under /media/ads/ — validated by the parser, never an arbitrary URL. */
  url: string;
  width: number | null;
  height: number | null;
}

export interface AdVideo {
  /** Same-origin path of the MP4 under /media/ads/ — validated by the parser, never an arbitrary URL. */
  url: string;
  /** Its poster, also under /media/ads/: what every surface shows until the reader plays it. */
  poster: string;
  width: number | null;
  height: number | null;
  durationMs: number;
}

export interface AdTargeting {
  /** ISO 3166-1 alpha-2 — where the reader is going (their journey's destination). */
  destinations: string[];
  /** ISO 3166-1 alpha-2 — where the reader is now (Cloudflare's country, never self-declared). */
  viewerCountries: string[];
  /** ISO 639-1. */
  languages: string[];
  /** `ad_context_categories.code` — matched against what is on screen, not against the person. */
  contexts: string[];
  /** HIMMIH Business page ids the reader must have visited (retargeting). */
  engagedPageIds: string[];
}

export interface AdUnit {
  id: string;
  adSetId: string;
  advertiser: {
    id: string | null;
    name: string;
    verified: boolean;
    /** Business page logo — same shape Shorts use for `page_logo_url`. Null when none. */
    avatarUrl: string | null;
    /** Linked HIMMIH page id (`business_profiles`). Null when the page is missing or inactive. */
    pageId: string | null;
    /** Page owner — SEND_MESSAGE opens `/messages?type=user&id=…`. Website links stay on destinationUrl. */
    messageUserId: string | null;
  };
  format: AdFormat;
  /** Campaign objective from inventory (e.g. LEADS, MESSAGES). Null when absent. */
  objective: string | null;
  headline: string;
  body: string | null;
  cta: AdCta;
  destinationUrl: string;
  destinationHost: string;
  /** The still every surface draws: the image, or a video's poster. */
  image: AdImage | null;
  /** A VIDEO creative's clip — played only where the reader asks for it (AdVideoPlayer), or as a Short. */
  video: AdVideo | null;
  placements: AdPlacement[];
  billingEvent: AdBillingEvent;
  bidCents: number;
  frequencyCapPerDay: number | null;
  targeting: AdTargeting;
  highRisk: boolean;
  /** Staff preview only: an ad not yet approved or not yet running. Never billed. */
  preview: boolean;
  /** The campaign's last 14 days (viewable impressions, link clicks) — the auction learns a click rate from it. */
  stats: { impressions: number; clicks: number };
  /** Share of today's DAILY budget already spent (0..1); null for a lifetime budget. */
  pacing: number | null;
  /** Open reader reports on this ad — lowers its weight while staff review it. */
  openReports: number;
}

export interface AdContextCategory {
  code: string;
  highRisk: boolean;
  panfilo: boolean;
}

export interface AdDeliveryConfig {
  feedSpacingMin: number;
  feedSpacingMax: number;
  shortsSpacingMin: number;
  shortsSpacingMax: number;
  storiesAfterGroups: number;
  maxAdsPerSession: number;
  maxAdsPerDay: number;
  newUserGraceDays: number;
  contexts: AdContextCategory[];
}

export interface AdInventory {
  generatedAt: string;
  preview: boolean;
  config: AdDeliveryConfig;
  units: AdUnit[];
}

/** What is known about the person reading — the inputs to targeting. */
export interface AdViewer {
  userId: string;
  /** Cloudflare's country for this connection, or null when unknown. */
  country: string | null;
  /** App language first, then the profile's preferred and spoken languages (ISO 639-1). */
  languages: string[];
  /** The journey's destination (ISO), or null — always null for a known minor. */
  destination: string | null;
  /** Known to be under 18 (from the profile's birth date). */
  minor: boolean;
  /** When the account was created (ISO timestamp), for the new-user grace period. */
  accountCreatedAt: string | null;
  /** Business pages this browser visited recently (retargeting). */
  engagedPageIds: string[];
}

/** What is on screen around a slot — matched against an ad set's contexts. */
export interface AdSurfaceContext {
  contexts: string[];
}

/** One targeting dimension an ad matched on, shown in "Why am I seeing this ad?". */
export type AdMatchReason =
  | { kind: 'viewerCountry'; country: string }
  | { kind: 'destination'; country: string }
  | { kind: 'language'; language: string }
  | { kind: 'context'; context: string }
  /** Search only: the ad answers what the reader searched for — a context or a country the
   *  search was about when one was recognised, otherwise its own words (searchPlan.ts). */
  | { kind: 'search'; context?: string; country?: string }
  | { kind: 'engagedPage'; pageId: string }
  | { kind: 'broad' };

/** A unit chosen for one slot, with the reasons it matched — what the card renders. */
export interface AdSlotChoice {
  unit: AdUnit;
  placement: AdPlacement;
  reasons: AdMatchReason[];
  /** The slot within the delivery session (delivery.ts), marked viewed once the ad is seen. */
  slotKey: string;
  /** Came from the staff preview inventory: every event it sends is a non-billable preview. */
  preview: boolean;
}
