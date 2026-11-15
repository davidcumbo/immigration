/** Shapes returned by the Ads read RPCs (supabase/migrations/2026092*_himmih_ads_*.sql). */

export interface AccountSummary {
  account: {
    id: string; name: string; tier: string; advertiser_type: string; verification_level: string; currency: string;
    country_code: string | null; high_risk: boolean; business_page: { id: string; name: string } | null;
  };
  role: string;
  permissions: Record<string, boolean>;
  ledger: { available_cents: number; reserved_cents: number; spent_cents: number; deposited_cents: number; spent_this_month_cents: number } | null;
  metrics_30d: { impressions: number; viewable_impressions: number; clicks: number; conversions: number; spend_cents: number } | null;
  campaign_counts: Record<string, number>;
  pending_verification: boolean;
}

export interface CampaignListItem {
  id: string; name: string; objective: string | null; status: string; budget_type: string | null; budget_cents: number | null;
  currency: string; start_at: string | null; end_at: string | null; updated_at: string; review_note: string | null; version: number;
  total_budget_cents: number | null; reserved_cents: number | null; spent_cents: number | null;
  impressions: number; clicks: number; placements: string[] | null;
}

export interface CreativeRow {
  id: string; name: string; format: string; headline: string; primary_text: string | null; cta: string;
  destination_url: string; destination_host: string; review_status: 'PENDING' | 'APPROVED' | 'REJECTED'; review_note: string | null;
  policy_review: string[] | null; media_asset_id: string | null; media_key: string | null; width: number | null; height: number | null;
  /** A VIDEO creative: the poster image it opens on, and its length. */
  poster_key?: string | null; duration_ms?: number | null;
  updated_at?: string;
}

export interface Targeting {
  destination_countries?: string[];
  current_countries?: string[];
  languages?: string[];
  contexts?: string[];
  /** People who opened this HIMMIH business page (retargeting). */
  engaged_page_ids?: string[];
}

export interface CampaignDetailData {
  campaign: {
    id: string; name: string; objective: string | null; status: string; budget_type: 'LIFETIME' | 'DAILY' | null; budget_cents: number | null;
    currency: string; start_at: string | null; end_at: string | null; review_note: string | null; policy_review: string[] | null;
    version: number; submitted_at: string | null; approved_at: string | null;
  };
  ad_set: {
    placements: string[];
    /** AUTO follows every placement as it opens (its `placements` list is then empty). */
    placement_mode?: 'AUTO' | 'MANUAL';
    billing_event: 'CPM' | 'CPC'; bid_cents: number | null; frequency_cap_per_day: number; targeting: Targeting;
  } | null;
  creative_ids: string[];
  budget: { total_cents: number; reserved_cents: number; spent_cents: number } | null;
  metrics: { impressions: number; clicks: number; conversions: number; spend_cents: number };
  /** Placements this campaign's ads can be shown on right now (each placement's switch, each ad's format). */
  delivering?: string[];
}

export interface AdSetRow {
  id: string; name: string; placements: string[]; placement_mode?: 'AUTO' | 'MANUAL'; billing_event: string; bid_cents: number | null;
  frequency_cap_per_day: number; targeting: Targeting; updated_at: string; ad_count: number;
  campaign: { id: string; name: string; status: string; objective: string | null; start_at: string | null; end_at: string | null; currency: string };
}

export interface AdRow {
  id: string; status: string; created_at: string; ad_set_id: string;
  campaign: { id: string; name: string; status: string };
  creative: { id: string; name: string; format: string; headline: string; primary_text: string | null; cta: string; destination_host: string;
    review_status: string; media_key: string | null; width: number | null; height: number | null;
    poster_key?: string | null; duration_ms?: number | null };
}

export interface SeriesPoint { day: string; impressions: number; clicks: number; spend_cents: number; conversions: number }

export interface ReportData {
  totals: { impressions: number; viewable_impressions: number; clicks: number; conversions: number; spend_cents: number };
  rows: Array<{ id: string; name: string; status: string; objective: string | null; impressions: number; viewable_impressions: number; clicks: number; conversions: number; spend_cents: number }>;
  series: SeriesPoint[];
}
