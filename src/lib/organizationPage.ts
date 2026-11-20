/**
 * An organization's page on HIMMIH (owner, 2026-10-10): every organization's name opens it, and it
 * shows everything — the cover and the round logo, the facts, the categories and products it sells,
 * its open jobs and what it is. One Worker call per page of products (GET /api/org/page, see
 * worker/orgPage.ts); the browser asks the database nothing for this page.
 */
import { safeHref, safeHttpsHref } from './safeUrl';
import { toMarketItem, type MarketItem } from './marketDirectory';
import { MARKET_CATEGORIES } from './marketListing';
import { platformUrl } from './platform';

export const organizationPath = (organizationId: string) => `/organization/${encodeURIComponent(organizationId)}`;

export const ORG_TYPES = [
  'COMPANY', 'STARTUP', 'RECRUITMENT_AGENCY', 'IMMIGRATION_AGENCY', 'TRAVEL_AGENCY', 'UNIVERSITY',
  'SCHOOL', 'TRAINING_CENTER', 'NGO', 'PUBLIC_INSTITUTION', 'OTHER',
] as const;
export type OrgType = (typeof ORG_TYPES)[number];

export interface OrganizationProfile {
  id: string;
  name: string;
  orgType: OrgType | null;
  industry: string | null;
  countryCode: string | null;
  city: string | null;
  /** Only an https:// address, or nothing. */
  websiteUrl: string | null;
  description: string | null;
  verified: boolean;
  /** The pictures the organization uploaded in HIMMIH Business (/media/org-branding/…), or null. */
  logoUrl: string | null;
  coverUrl: string | null;
}

export interface OrganizationJob {
  id: string;
  title: string;
  city: string | null;
  countryCode: string | null;
  workplace: string | null;
}

export interface OrganizationPage {
  organization: OrganizationProfile;
  viewerIsMember: boolean;
  /** Viewer accompanies this organization (hidden for members). */
  viewerAccompanying: boolean;
  /** HIMMIH BUY shows this organization's products (open, and the organization verified). */
  shopOpen: boolean;
  stats: { sales: number; products: number; openJobs: number };
  /** The categories it sells in, the fullest first; only ids HIMMIH BUY knows. */
  categories: Array<{ id: string; count: number }>;
  products: MarketItem[];
  hasMore: boolean;
  jobs: OrganizationJob[];
}

export class OrganizationPageError extends Error {
  constructor(readonly status: number) {
    super(`organization page: ${status}`);
  }
}

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null);
const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);
const picture = (value: unknown): string | null => {
  const href = safeHref(value, { allowRelative: true });
  return href && href.startsWith('/media/org-branding/') ? href : null;
};
const KNOWN_CATEGORIES = new Set(MARKET_CATEGORIES.map((category) => category.id));

/** The Worker's answer as the page draws it; whatever is not what it should be is left out. */
export function toOrganizationPage(raw: unknown, fallbackImage: string): OrganizationPage {
  const page = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, any>;
  const org = (typeof page.organization === 'object' && page.organization !== null ? page.organization : {}) as Record<string, unknown>;
  const orgType = (ORG_TYPES as readonly string[]).includes(org.org_type as string) ? (org.org_type as OrgType) : null;
  const countryCode = typeof org.country_code === 'string' && /^[A-Z]{2}$/.test(org.country_code) ? org.country_code : null;
  return {
    organization: {
      id: String(org.id ?? ''),
      name: String(org.name ?? ''),
      orgType,
      industry: text(org.industry),
      countryCode,
      city: text(org.city),
      websiteUrl: safeHttpsHref(org.website_url) ?? null,
      description: text(org.description),
      verified: org.verified === true,
      logoUrl: picture(org.logo_url),
      coverUrl: picture(org.cover_url),
    },
    viewerIsMember: page.viewer_is_member === true,
    viewerAccompanying: page.viewer_accompanying === true,
    shopOpen: page.shop_open === true,
    stats: { sales: count(page.stats?.sales), products: count(page.stats?.products), openJobs: count(page.stats?.open_jobs) },
    categories: (Array.isArray(page.categories) ? page.categories : [])
      .filter((entry: any) => KNOWN_CATEGORIES.has(entry?.id))
      .map((entry: any) => ({ id: entry.id as string, count: count(entry.count) })),
    products: (Array.isArray(page.products) ? page.products : [])
      .filter((row: unknown) => typeof row === 'object' && row !== null)
      .map((row: unknown) => toMarketItem(row as Parameters<typeof toMarketItem>[0], fallbackImage)),
    hasMore: page.has_more === true,
    jobs: (Array.isArray(page.jobs) ? page.jobs : [])
      .filter((job: any) => typeof job?.id === 'string' && typeof job?.title === 'string')
      .map((job: any) => ({
        id: job.id as string,
        title: job.title as string,
        city: text(job.city),
        countryCode: typeof job.country_code === 'string' ? job.country_code : null,
        workplace: text(job.workplace),
      })),
  };
}

/** One page of an organization's page: the profile and facts come with every page of products. */
export async function fetchOrganizationPage(
  organizationId: string,
  options: { query?: string; category?: string | null; offset?: number },
  accessToken: string,
  fallbackImage: string,
): Promise<OrganizationPage> {
  const params = new URLSearchParams({ id: organizationId });
  const query = options.query?.trim();
  if (query) params.set('q', query);
  if (options.category) params.set('category', options.category);
  if (options.offset) params.set('offset', String(options.offset));
  const response = await fetch(platformUrl(`/api/org/page?${params.toString()}`), { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!response.ok) throw new OrganizationPageError(response.status);
  return toOrganizationPage(await response.json(), fallbackImage);
}
