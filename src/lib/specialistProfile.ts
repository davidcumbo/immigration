import { supabase } from './supabase';
import { isWireRecord, isWireStringOrNull, wireShapeError, type WireRecord } from './schedulingWire';

/**
 * A specialist is a profile with a professional extension: the business_profiles row that
 * belongs to it (1:1 by owner_id — the unique index business_profiles_one_per_owner).
 *
 * One person = one profile (owner, 2026-10-22). The page carries no identity of its own any
 * more: the name, avatar, cartaz and bio are the person's (migration 20261023100000 mirrors
 * them into the page's old columns for the readers that still look there), so what a
 * specialist adds to a profile is only the professional facts below, drawn next to the
 * person. Every read of a specialist shares these columns — the owner's own row
 * (./professionalHub.ts), the cached profile view a signed-in visitor gets and the public
 * profile (./publicSeoDetail.ts); the two views add has_menu/rating/reviews on the way out.
 *
 * Writes go through two RPCs (specialist_register, specialist_update): the table's insert
 * policy is gone and its update policy is admin-only, so nothing a browser sends can touch
 * the identity columns. And a specialist is never anonymous: registering needs a name and a
 * photo on the profile, and a profile that owns a page cannot clear either.
 */
export const SPECIALIST_SUMMARY_COLUMNS =
  'id, owner_id, public_id, status, categories, category, address, email, phone, continent_id, country_id, is_verified, admin_message, deactivated_until';

export interface SpecialistSummary {
  id: string;
  owner_id: string | null;
  public_id: string | null;
  /** Moderation: 'pending' at registration, then 'active', 'rejected' or 'deactivated'. */
  status: string | null;
  categories: string[] | null;
  /** The single category pages had before the list; a row may still carry only this one. */
  category: string | null;
  address: string | null;
  email: string | null;
  phone: string | null;
  continent_id: string | null;
  country_id: string | null;
  is_verified: boolean | null;
  /** The reviewer's note to the owner — why a page was refused. */
  admin_message: string | null;
  deactivated_until: string | null;
}

/** What the two profile views add, computed by the database on the way out — never stored. */
export interface SpecialistStats {
  has_menu: boolean;
  rating: number | null;
  reviews: number;
}

// ── Standing ─────────────────────────────────────────────────────────────────────────────────

/**
 * The columns the listing rule reads. Every read of a specialist carries `status`; only the
 * owner's own row carries the deactivation deadline — the views applied the rule already and
 * hand over listed pages only.
 */
export type SpecialistStanding = Pick<SpecialistSummary, 'status'> & Partial<Pick<SpecialistSummary, 'deactivated_until'>>;

/**
 * Whether the page is listed — business_is_listed (migration 20261017130000) in the browser's
 * words: approved, and not deactivated for the time being. A deadline that cannot be read keeps
 * the page unlisted: the doubt closes, never opens.
 */
export function isActiveSpecialist(summary: SpecialistStanding | null | undefined, now = Date.now()): boolean {
  if (!summary || summary.status !== 'active') return false;
  const until = summary.deactivated_until;
  return !until || Date.parse(until) < now;
}

// ── Tabs ─────────────────────────────────────────────────────────────────────────────────────

/** The tabs every profile has, in order. */
export const PROFILE_BASE_TABS = ['posts', 'about', 'reposts', 'journey'] as const;
/** The tabs a specialist's profile adds after them, in order. */
export const SPECIALIST_TABS = ['services', 'shorts', 'reviews', 'menu'] as const;
export type SpecialistTab = (typeof SPECIALIST_TABS)[number];
export type ProfileTabId = (typeof PROFILE_BASE_TABS)[number] | SpecialistTab;

/**
 * The tabs a profile shows: the base four, plus a listed specialist's services, Shorts and
 * reviews, and the menu when the page has one — or for the owner, who is the one to make it.
 * A page that is pending, refused or deactivated adds nothing: its owner reads why in the
 * notice, and visitors see a plain profile.
 */
export function specialistTabs(
  summary: (SpecialistStanding & Partial<Pick<SpecialistStats, 'has_menu'>>) | null | undefined,
  viewer: { isOwner: boolean },
  now = Date.now(),
): ProfileTabId[] {
  if (!summary || !isActiveSpecialist(summary, now)) return [...PROFILE_BASE_TABS];
  const tabs: ProfileTabId[] = [...PROFILE_BASE_TABS, 'services', 'shorts', 'reviews'];
  if (summary.has_menu || viewer.isOwner) tabs.push('menu');
  return tabs;
}

// ── Writes ───────────────────────────────────────────────────────────────────────────────────

/** The keys specialist_update accepts — these and no other (another is refused: invalid_patch). */
export type SpecialistPatchTextKey = 'continent_id' | 'country_id' | 'address' | 'email' | 'phone';
export type SpecialistPatch = Partial<Record<SpecialistPatchTextKey, string | null> & { categories: string[] }>;

export interface SpecialistRegistration {
  categories: string[];
  continentId: string;
  countryId: string;
  address: string;
  /** Professional contacts, or null — the database checks the shape of each. */
  email: string | null;
  phone: string | null;
}

/** The new page: pending until HIMMIH staff approve it. */
export interface SpecialistRegistered {
  id: string;
  status: string;
}

/**
 * Registers the signed-in person as a specialist. The database copies their name, avatar,
 * cartaz and bio onto the page, and refuses a profile without a name or a photo
 * (profile_incomplete). Every argument is sent, null included: the function declares no
 * defaults, so a missing key would name a different, absent function to PostgREST.
 */
export async function registerSpecialist(input: SpecialistRegistration): Promise<SpecialistRegistered> {
  const { data, error } = await supabase.rpc('specialist_register', {
    p_categories: input.categories,
    p_continent_id: input.continentId,
    p_country_id: input.countryId,
    p_address: input.address,
    p_email: input.email,
    p_phone: input.phone,
  });
  if (error) throw error;
  if (!isWireRecord(data) || typeof data.id !== 'string' || typeof data.status !== 'string') {
    throw wireShapeError('registerSpecialist', 'row');
  }
  return { id: data.id, status: data.status };
}

/**
 * Changes the professional facts of the caller's page — only the keys given — and returns the
 * row as saved. The page's standing is untouched: editing categories, country, address or
 * contacts keeps an approved page approved (owner's decision 5).
 */
export async function updateSpecialist(patch: SpecialistPatch): Promise<SpecialistSummary> {
  const { data, error } = await supabase.rpc('specialist_update', { p_patch: patch });
  if (error) throw error;
  return parseSpecialistSummary(data);
}

// ── Parser ───────────────────────────────────────────────────────────────────────────────────
// Read the way every scheduling payload is read (schedulingWire): each key the contract names
// is checked, and a shape it does not promise throws, naming the key. No cast stands between
// the RPC and the screens.

function isStringListOrNull(raw: unknown): raw is string[] | null {
  return raw === null || (Array.isArray(raw) && raw.every((item) => typeof item === 'string'));
}

function isBooleanOrNull(raw: unknown): raw is boolean | null {
  return raw === null || typeof raw === 'boolean';
}

function textOrNull(row: WireRecord, key: string): string | null {
  const value = row[key];
  if (!isWireStringOrNull(value)) throw wireShapeError('parseSpecialistSummary', key);
  return value;
}

/** The summary row as specialist_update returns it: the keys of SPECIALIST_SUMMARY_COLUMNS. */
export function parseSpecialistSummary(raw: unknown): SpecialistSummary {
  if (!isWireRecord(raw) || typeof raw.id !== 'string') throw wireShapeError('parseSpecialistSummary', 'id');
  const { categories, is_verified } = raw;
  if (!isStringListOrNull(categories)) throw wireShapeError('parseSpecialistSummary', 'categories');
  if (!isBooleanOrNull(is_verified)) throw wireShapeError('parseSpecialistSummary', 'is_verified');
  return {
    id: raw.id,
    owner_id: textOrNull(raw, 'owner_id'),
    public_id: textOrNull(raw, 'public_id'),
    status: textOrNull(raw, 'status'),
    categories,
    category: textOrNull(raw, 'category'),
    address: textOrNull(raw, 'address'),
    email: textOrNull(raw, 'email'),
    phone: textOrNull(raw, 'phone'),
    continent_id: textOrNull(raw, 'continent_id'),
    country_id: textOrNull(raw, 'country_id'),
    is_verified,
    admin_message: textOrNull(raw, 'admin_message'),
    deactivated_until: textOrNull(raw, 'deactivated_until'),
  };
}

// ── Refusals ─────────────────────────────────────────────────────────────────────────────────

/**
 * Translation key for each refusal the database can give (its `hint`) — the two RPCs' and the
 * identity trigger's — the way the verification flow maps its own (./specialistVerification.ts).
 */
export const SPECIALIST_REFUSAL_KEYS: Readonly<Record<string, string>> = {
  /** No name or no photo on the profile: a specialist is never anonymous. */
  profile_incomplete: 'specialistErrProfileIncomplete',
  already_registered: 'specialistErrAlreadyRegistered',
  invalid_categories: 'specialistErrCategories',
  invalid_location: 'specialistErrLocation',
  invalid_contact: 'specialistErrContact',
  /** A key specialist_update does not accept — a programming error, so the general message. */
  invalid_patch: 'specialistErrGeneric',
  rate_limited: 'specialistErrRateLimited',
  /** The profile editor tried to clear the name or the photo of someone who owns a page. */
  specialist_identity_required: 'specialistErrIdentityRequired',
};

/**
 * The translation key for a failed specialist call: the database's own refusal (its stable
 * `hint`) when it gave one, otherwise `fallback` — the caller's general message for that action.
 * The error's text is never shown; it is written for logs.
 */
export function describeSpecialistError(error: unknown, fallback = 'specialistErrGeneric'): string {
  if (error && typeof error === 'object' && 'hint' in error && typeof error.hint === 'string') {
    const key = SPECIALIST_REFUSAL_KEYS[error.hint];
    if (key) return key;
  }
  return fallback;
}
