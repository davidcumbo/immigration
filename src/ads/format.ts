/**
 * Display formatting for Ads Manager. Money is integer cents end to end; the only division
 * happens here, at the moment of display. Parsing user-typed amounts goes string -> cents
 * without ever passing through a float.
 */

export function formatMoney(cents: number | null | undefined, currency = 'EUR'): string {
  const value = Number.isFinite(cents) ? Number(cents) : 0;
  return new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: 2 }).format(value / 100);
}

/** "12", "12.3", "12,34", "1 250.00" -> cents. Null for anything else. */
export function parseMoneyToCents(input: string): number | null {
  const cleaned = input.trim().replace(/[\s€]/g, '');
  const match = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;
  const whole = Number(match[1]);
  const fraction = Number((match[2] || '').padEnd(2, '0'));
  return whole * 100 + fraction;
}

export function centsToInput(cents: number | null | undefined): string {
  if (!Number.isSafeInteger(cents) || (cents as number) < 0) return '';
  const value = cents as number;
  const fraction = value % 100;
  return fraction === 0 ? String(Math.floor(value / 100)) : `${Math.floor(value / 100)}.${String(fraction).padStart(2, '0')}`;
}

export function formatNumber(value: number | null | undefined): string {
  return new Intl.NumberFormat().format(Number(value) || 0);
}

export function formatCompact(value: number | null | undefined): string {
  return new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(Number(value) || 0);
}

export function formatPercent(numerator: number, denominator: number): string {
  if (!denominator) return '—';
  return `${((numerator / denominator) * 100).toFixed(2)}%`;
}

export function costPer(spendCents: number, count: number, per = 1, currency = 'EUR'): string {
  if (!count) return '—';
  return formatMoney(Math.round((spendCents * per) / count), currency);
}

export function formatDate(iso: string | null | undefined, withTime = false): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(undefined, withTime
    ? { dateStyle: 'medium', timeStyle: 'short' }
    : { dateStyle: 'medium' }).format(date);
}

/** ISO -> value for <input type="datetime-local"> in the viewer's time zone. */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export const STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Draft',
  PENDING_PAYMENT: 'Waiting for funds',
  PENDING_REVIEW: 'In review',
  APPROVED: 'Approved',
  ACTIVE: 'Active',
  REJECTED: 'Not approved',
  LIMITED: 'Limited',
  PAUSED: 'Paused',
  SUSPENDED: 'Suspended',
  COMPLETED: 'Completed',
};

export const OBJECTIVES: Array<{ code: string; label: string; description: string; businessOnly?: boolean }> = [
  { code: 'REACH', label: 'Reach', description: 'Show your ad to as many relevant people as possible.' },
  { code: 'TRAFFIC', label: 'Traffic', description: 'Send people to your website or booking page.' },
  { code: 'PROFILE_VISITS', label: 'Profile visits', description: 'Grow visits to your HIMMIH page.' },
  { code: 'POST_ENGAGEMENT', label: 'Post engagement', description: 'Get more reactions and comments on a publication.' },
  { code: 'MESSAGES', label: 'Messages', description: 'Start conversations with potential clients.', businessOnly: true },
  { code: 'LEADS', label: 'Leads', description: 'Collect enquiries from interested people.', businessOnly: true },
  { code: 'VIDEO_VIEWS', label: 'Video views', description: 'Get your video watched.', businessOnly: true },
];

export const ADVERTISER_TYPES: Record<string, string> = {
  INDIVIDUAL_PROFESSIONAL: 'Individual professional',
  IMMIGRATION_AGENCY: 'Immigration agency',
  TRAVEL_AGENCY: 'Travel agency',
  AIRLINE: 'Airline',
  INSURANCE_COMPANY: 'Insurance company',
  UNIVERSITY: 'University',
  SCHOOL: 'School',
  TRAINING_CENTER: 'Training center',
  HOTEL: 'Hotel',
  ACCOMMODATION_PROVIDER: 'Accommodation provider',
  TOURISM_ORGANIZATION: 'Tourism organization',
  FINANCIAL_SERVICE: 'Financial service',
  OTHER_BUSINESS: 'Other business',
};

export const CTA_LABELS: Record<string, string> = {
  LEARN_MORE: 'Learn more',
  BOOK_NOW: 'Book now',
  APPLY_NOW: 'Apply now',
  CONTACT_US: 'Contact us',
  SIGN_UP: 'Sign up',
  GET_QUOTE: 'Get a quote',
  SEND_MESSAGE: 'Send message',
  VIEW_PROFILE: 'View profile',
};

export const ROLE_LABELS: Record<string, string> = {
  OWNER: 'Owner',
  ADMIN: 'Admin',
  CAMPAIGN_MANAGER: 'Campaign manager',
  CREATIVE_MANAGER: 'Creative manager',
  ANALYST: 'Analyst',
  BILLING_MANAGER: 'Billing manager',
};

export const VERIFICATION_LABELS: Record<string, string> = {
  UNVERIFIED: 'Unverified',
  BASIC_VERIFIED: 'Verified',
  BUSINESS_VERIFIED: 'Business verified',
  ENTERPRISE_VERIFIED: 'Enterprise verified',
  RESTRICTED: 'Restricted',
  SUSPENDED: 'Suspended',
};

export const LEDGER_LABELS: Record<string, string> = {
  DEPOSIT: 'Deposit',
  RESERVE: 'Reserved for campaign',
  SPEND: 'Delivered',
  RELEASE: 'Returned from campaign',
  REFUND: 'Refund',
  CREDIT: 'Credit',
  ADJUSTMENT: 'Adjustment',
};

/** CSV cell: quoted, and neutralized against spreadsheet formula injection. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function parseCodeList(input: string, pattern: RegExp, transform: (s: string) => string): { values: string[]; invalid: string[] } {
  const values: string[] = [];
  const invalid: string[] = [];
  for (const raw of input.split(/[\s,;]+/)) {
    if (!raw) continue;
    const value = transform(raw);
    if (pattern.test(value)) {
      if (!values.includes(value)) values.push(value);
    } else {
      invalid.push(raw);
    }
  }
  return { values, invalid };
}
