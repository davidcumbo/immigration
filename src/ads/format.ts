import { activeAdsLocale, t } from './i18n/runtime';

/**
 * Display formatting for Ads Manager. Money is integer cents end to end; the only division
 * happens here, at the moment of display. Parsing user-typed amounts goes string -> cents
 * without ever passing through a float.
 *
 * Every Intl call takes `activeAdsLocale()`, never `undefined`: `undefined` means the BROWSER's
 * locale, so a reader who chose Portuguese on an English device would still get English dates,
 * thousands separators and country names.
 */

export function formatMoney(cents: number | null | undefined, currency = 'USD'): string {
  const value = Number.isFinite(cents) ? Number(cents) : 0;
  return new Intl.NumberFormat(activeAdsLocale(), { style: 'currency', currency, minimumFractionDigits: 2 }).format(value / 100);
}

/** "12", "12.3", "12,34", "1 250.00" -> cents. Null for anything else. */
export function parseMoneyToCents(input: string): number | null {
  const cleaned = input.trim().replace(/^US/i, '').replace(/[\s$€]/g, '');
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
  return new Intl.NumberFormat(activeAdsLocale()).format(Number(value) || 0);
}

export function formatCompact(value: number | null | undefined): string {
  return new Intl.NumberFormat(activeAdsLocale(), { notation: 'compact', maximumFractionDigits: 1 }).format(Number(value) || 0);
}

/** Intl's percent style, not `toFixed(2) + '%'`: that hard-codes the English decimal point and
 *  the missing space, so Portuguese read "12.50%" where "12,50 %" is correct. */
export function formatPercent(numerator: number, denominator: number): string {
  if (!denominator) return '—';
  return new Intl.NumberFormat(activeAdsLocale(), { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .format(numerator / denominator);
}

export function costPer(spendCents: number, count: number, per = 1, currency = 'USD'): string {
  if (!count) return '—';
  return formatMoney(Math.round((spendCents * per) / count), currency);
}

export function formatDate(iso: string | null | undefined, withTime = false): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(activeAdsLocale(), withTime
    ? { dateStyle: 'medium', timeStyle: 'short' }
    : { dateStyle: 'medium' }).format(date);
}

/** "12 Mar" / "Mar 12" / "12 mars" — chart ticks and date ranges. Accepts a Date or a
 *  'YYYY-MM-DD' day, which is read as LOCAL midnight (a bare ISO date would be UTC and can show
 *  as the previous day west of Greenwich). */
export function formatDayMonth(value: Date | string): string {
  const date = typeof value === 'string' ? new Date(`${value}T00:00:00`) : value;
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(activeAdsLocale(), { month: 'short', day: 'numeric' }).format(date);
}

/** A 'YYYY-MM-DD' day in the medium date style, read as local midnight (see formatDayMonth). */
export function formatDay(day: string): string {
  return formatDate(`${day}T00:00:00`);
}

export function formatTime(date: Date): string {
  return new Intl.DateTimeFormat(activeAdsLocale(), { hour: '2-digit', minute: '2-digit' }).format(date);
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

/**
 * Code -> label in the active language. Each entry is a GETTER that reads the dictionary at the
 * moment it is used, so every existing `ADVERTISER_TYPES[code]`, `Object.entries(ROLE_LABELS)`
 * and `LABELS[code] ?? code` across the pages keeps working unchanged and follows a language
 * switch on the next render. An unknown code still reads as `undefined`, as it did before.
 */
function labelMap(prefix: string, codes: readonly string[]): Readonly<Record<string, string>> {
  const map: Record<string, string> = {};
  for (const code of codes) {
    Object.defineProperty(map, code, { enumerable: true, get: () => t(`${prefix}.${code}`) });
  }
  return map;
}

export const STATUS_LABELS = labelMap('status', [
  'DRAFT', 'PENDING_PAYMENT', 'PENDING_REVIEW', 'APPROVED', 'ACTIVE', 'REJECTED', 'LIMITED', 'PAUSED', 'SUSPENDED', 'COMPLETED',
  // Not stored — ui.tsx's displayStatus derives it (approved, start still ahead) — but labelled
  // like the rest, instead of the separate hard-coded 'Scheduled' it used to have.
  'SCHEDULED',
]);

export interface Objective { code: string; label: string; description: string; businessOnly?: boolean }

function objective(code: string, businessOnly = false): Objective {
  return {
    code,
    ...(businessOnly ? { businessOnly } : {}),
    get label() { return t(`objective.${code}.label`); },
    get description() { return t(`objective.${code}.description`); },
  };
}

export const OBJECTIVES: readonly Objective[] = [
  objective('REACH'),
  objective('TRAFFIC'),
  objective('PROFILE_VISITS'),
  objective('POST_ENGAGEMENT'),
  objective('MESSAGES', true),
  objective('LEADS', true),
  objective('VIDEO_VIEWS', true),
];

export const ADVERTISER_TYPES = labelMap('advertiserType', [
  'INDIVIDUAL_PROFESSIONAL', 'IMMIGRATION_AGENCY', 'TRAVEL_AGENCY', 'AIRLINE', 'INSURANCE_COMPANY', 'UNIVERSITY', 'SCHOOL',
  'TRAINING_CENTER', 'HOTEL', 'ACCOMMODATION_PROVIDER', 'TOURISM_ORGANIZATION', 'FINANCIAL_SERVICE', 'OTHER_BUSINESS',
]);

export const CTA_LABELS = labelMap('cta', [
  'LEARN_MORE', 'BOOK_NOW', 'APPLY_NOW', 'CONTACT_US', 'SIGN_UP', 'GET_QUOTE', 'SEND_MESSAGE', 'VIEW_PROFILE',
]);

export const ROLE_LABELS = labelMap('role', [
  'OWNER', 'ADMIN', 'CAMPAIGN_MANAGER', 'CREATIVE_MANAGER', 'ANALYST', 'BILLING_MANAGER',
]);

export const VERIFICATION_LABELS = labelMap('verification', [
  'UNVERIFIED', 'BASIC_VERIFIED', 'BUSINESS_VERIFIED', 'ENTERPRISE_VERIFIED', 'RESTRICTED', 'SUSPENDED',
]);

export const LEDGER_LABELS = labelMap('ledger', [
  'DEPOSIT', 'RESERVE', 'SPEND', 'RELEASE', 'REFUND', 'CREDIT', 'ADJUSTMENT',
]);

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

// ── Geography and language pickers (names from Intl, in the reader's language — no data file) ──
export const COUNTRY_CODES = (
  'AD AE AF AG AI AL AM AO AR AT AU AW AZ BA BB BD BE BF BG BH BI BJ BM BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CL CM CN CO CR CU CV CY CZ '
  + 'DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FM FR GA GB GD GE GH GM GN GQ GR GT GW GY HK HN HR HT HU ID IE IL IN IQ IR IS IT JM JO JP '
  + 'KE KG KH KI KM KN KP KR KW KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MG MH MK ML MM MN MO MR MT MU MV MW MX MY MZ NA NE NG NI '
  + 'NL NO NP NR NZ OM PA PE PG PH PK PL PR PS PT PW PY QA RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SY SZ TD TG TH TJ '
  + 'TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VN VU WS XK YE ZA ZM ZW'
).split(' ');

export const LANGUAGE_CODES = 'pt en es fr ar zh hi bn ru de it nl pl uk ro tr fa ur sw am yo ig ha zu tl vi th ko ja id ms ln kg wo ff ne si ta te el sv'.split(' ');

/** Intl.DisplayNames gives every country and language name in all four languages for free —
 *  ~200 countries and ~40 languages that would otherwise need hand-translating. */
function displayName(type: 'region' | 'language', code: string): string {
  try {
    return new Intl.DisplayNames(activeAdsLocale(), { type }).of(code) ?? code;
  } catch {
    return code;
  }
}

export const countryName = (code: string) => displayName('region', code);
export const languageName = (code: string) => displayName('language', code);

/**
 * Names for vocabulary that lives in the database with an English label — targeting contexts
 * (`ad_context_categories`) and placements (`ad_placements`). The known codes are translated here;
 * a code the dictionary does not know yet — one added in the database ahead of a release — falls
 * back to that database label rather than showing `context.NEW_CODE`.
 */
function databaseLabel(prefix: string, code: string, fallback?: string): string {
  const key = `${prefix}.${code}`;
  const text = t(key);
  return text === key ? fallback ?? code : text;
}

export const contextLabel = (code: string, fallback?: string) => databaseLabel('context', code, fallback);
export const placementLabel = (code: string, fallback?: string) => databaseLabel('placement', code, fallback);
/** `ads_policy_screen` review flags (GUARANTEE_CLAIM…); an unknown one reads as "guarantee claim". */
export const policyFlagLabel = (code: string) => databaseLabel('policyFlag', code, code.replace(/_/g, ' ').toLowerCase());
/** `ads_settings.description` by setting key ("ads.enabled"); a key added later shows the database text. */
export const settingDescription = (key: string, fallback: string | null) => databaseLabel('settingDesc', key, fallback ?? '');
/** `ad_audit_logs.action` ("campaign.submitted") as words; an unknown one reads as "campaign submitted". */
export const auditActionLabel = (action: string) => databaseLabel('audit', action, action.replace(/[._]/g, ' '));
