import { supabase } from './supabase';
import { isWireRecord, wireShapeError } from './schedulingWire';
import { parseSpecialistSummary } from './specialistWire';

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
export const PROFILE_BASE_TABS = ['posts', 'about', 'visits', 'reposts', 'journey'] as const;
/** The tabs a specialist's profile adds after them, in order. */
export const SPECIALIST_TABS = ['services', 'shorts', 'reviews', 'menu'] as const;
export type SpecialistTab = (typeof SPECIALIST_TABS)[number];
export type ProfileTabId = (typeof PROFILE_BASE_TABS)[number] | SpecialistTab;
/** Every tab a profile can have; which of them a given profile shows is specialistTabs' answer. */
export const PROFILE_TAB_IDS: readonly ProfileTabId[] = [...PROFILE_BASE_TABS, ...SPECIALIST_TABS];

/**
 * Whether a remembered tab or a `?tab=` deep link names a tab a profile can have. "Salvos" is its
 * own page now (/saved), so a remembered 'saved' is not one and falls back to the default.
 */
export function isProfileTabId(value: unknown): value is ProfileTabId {
  return PROFILE_TAB_IDS.some((id) => id === value);
}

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

/**
 * The row under the name holds five circles at most (the owner, 2026-10-24: "apenas 5 botões
 * círculos … os outros nos 3 pontinhos"): the viewer's actions first, then the tabs that earn a
 * place. Every other tab opens from the "…" menu.
 */
export const PROFILE_ROW_SIZE = 5;

/**
 * The order in which tabs earn a circle, by whose profile it is and who is looking: the owner's
 * own profile leads with the journey it opens on; a visitor to a specialist comes for the
 * services; a visitor to a member, for the posts — and the reposts are in the row for every visitor,
 * with a specialist's Shorts (the owner, 2026-10-24). "Sobre" is a phone's tab only — a computer
 * shows it beside the page — so the caller leaves it out on a computer.
 */
const ROW_PRIORITY = {
  ownSpecialist: ['journey', 'posts', 'services', 'shorts', 'visits', 'reposts', 'reviews', 'menu', 'about'],
  visitedSpecialist: ['services', 'posts', 'reposts', 'shorts', 'visits', 'reviews', 'about', 'menu', 'journey'],
  ownMember: ['journey', 'posts', 'about', 'visits', 'reposts'],
  visitedMember: ['posts', 'reposts', 'about', 'visits', 'journey'],
} as const satisfies Record<string, readonly ProfileTabId[]>;

export interface ProfileRow {
  /** The tabs drawn as circles, in the tabs' own order. */
  row: ProfileTabId[];
  /** The tabs the "…" menu opens, in the tabs' own order. */
  menu: ProfileTabId[];
}

/**
 * Splits a profile's tabs between the row and the "…" menu. As many tabs as fit beside the
 * viewer's actions take a circle, by priority, drawn in the tabs' own order. The open tab is always
 * in the row: when it is not one that earned a place — chosen from the menu, or a deep link — it
 * takes the place of the lowest-priority one, so the row never grows past five and always shows
 * where the person is.
 */
export function profileRow(
  tabs: readonly ProfileTabId[],
  viewer: { actions: number; isOwner: boolean; isSpecialist: boolean; open: ProfileTabId },
): ProfileRow {
  const priority = ROW_PRIORITY[viewer.isOwner
    ? (viewer.isSpecialist ? 'ownSpecialist' : 'ownMember')
    : (viewer.isSpecialist ? 'visitedSpecialist' : 'visitedMember')];
  const slots = Math.max(0, PROFILE_ROW_SIZE - viewer.actions);
  let earned: ProfileTabId[] = priority.filter((id) => tabs.includes(id)).slice(0, slots);
  if (earned.length > 0 && tabs.includes(viewer.open) && !earned.includes(viewer.open)) {
    earned = [...earned.slice(0, -1), viewer.open];
  }
  return {
    row: tabs.filter((id) => earned.includes(id)),
    menu: tabs.filter((id) => !earned.includes(id)),
  };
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

// ── Refusals ─────────────────────────────────────────────────────────────────────────────────

/**
 * Translation key for each refusal the database can give (its `hint`) — the two RPCs' and the
 * identity trigger's — the way the verification flow maps its own (./specialistVerification.ts).
 */
export const SPECIALIST_REFUSAL_KEYS: Readonly<Record<string, string>> = {
  /** No name or no photo on the profile: a specialist is never anonymous. */
  profile_incomplete: 'specialistErrProfileIncomplete',
  /** Fewer than 15 companions (server counts user_follows edges). */
  companions_insufficient: 'specialistErrCompanionsInsufficient',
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
 * `hint`) when it gave one, otherwise the general message. The error's text is never shown; it is
 * written for logs.
 */
export function describeSpecialistError(error: unknown): string {
  if (error && typeof error === 'object' && 'hint' in error && typeof error.hint === 'string') {
    const key = SPECIALIST_REFUSAL_KEYS[error.hint];
    if (key) return key;
  }
  return 'specialistErrGeneric';
}
