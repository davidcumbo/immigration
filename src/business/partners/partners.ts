/** HIMMIH Partners V1 — the values the database accepts (20261005200000_himmih_business_ads_partners.sql). */

export const PARTNER_TYPES = ['provider', 'reseller', 'platform'] as const;
export const PARTNER_CATEGORIES = [
  'travel_agency', 'hotel', 'airline', 'transport', 'insurance', 'esim', 'education', 'relocation',
  'immigration_services', 'legal', 'financial', 'recruitment', 'other',
] as const;
export const COMMERCIAL_MODELS = [
  'commission_sale', 'commission_lead', 'commission_booking', 'revenue_share', 'api_integration', 'member_offer',
] as const;

export interface PartnerProfile {
  partner_type: string;
  offering_name: string;
  category: string;
  country_codes: string[];
  website_url: string | null;
  commercial_model: string;
  status: 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
  review_note: string | null;
  submitted_at: string;
  reviewed_at: string | null;
}

export interface PartnerOverview {
  verified: boolean;
  profile: PartnerProfile | null;
  offers: { total: number; live: number; pending: number };
}

export interface PartnerOffer {
  id: string;
  name: string;
  category: string;
  description: string;
  price_cents: number | null;
  currency: string | null;
  discount_text: string | null;
  country_codes: string[];
  destination_url: string | null;
  image_url: string | null;
  expires_at: string | null;
  status: 'DRAFT' | 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED' | 'PAUSED';
  approved: boolean;
  expired: boolean;
  review_note: string | null;
  updated_at: string;
}
