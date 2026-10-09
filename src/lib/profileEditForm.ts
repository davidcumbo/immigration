/**
 * The /profile/edit form as pure data: how it is seeded from a `profiles` row, which columns
 * a save may touch and — the part that matters — which of them a save actually sends.
 *
 * Why this exists (2026-10-05). The page used to spread its whole form into a single
 * `profiles.update({ ...form })`. That rewrites EVERY editable column on every save, so any
 * value the form did not know about was overwritten with whatever the form happened to hold.
 * The form was seeded from the cached session profile, read through `profiles_private`, and
 * that view lacked `poster_background_id` — so changing your bio silently erased a Canvas
 * cartaz (the column went to NULL), and a stale seed (another device, or a mid-edit profile
 * refresh re-seeding the form) could revert or blank `poster_url` the same way. The owner's
 * row ended up with poster_url = '' and no cartaz object left in R2.
 *
 * The fix is the classic one: a save is a PATCH of exactly the columns the person changed.
 * Untouched columns are never sent, so a stale or missing value cannot travel back to the row.
 * Being a plain module, this is unit-tested without mounting the page.
 */

/** Everything the editor reads, in one literal so supabase-js can type the row. */
export const PROFILE_EDIT_SELECT =
  'full_name, username, avatar_url, poster_url, poster_background_id, bio, profession, birth_date, gender, continent, country, country_code, current_city, current_city_id, origin_continent, origin_country, origin_country_code, origin_city, origin_city_id, destination_country_code, spoken_languages, interests';

export type ProfileEditTextColumn =
  | 'full_name' | 'username' | 'avatar_url' | 'poster_url' | 'poster_background_id'
  | 'bio' | 'profession' | 'birth_date' | 'gender'
  | 'continent' | 'country' | 'current_city'
  | 'origin_continent' | 'origin_country' | 'origin_city'
  | 'country_code' | 'origin_country_code' | 'destination_country_code';
export type ProfileEditListColumn = 'spoken_languages' | 'interests';
/**
 * GeoNames city ids. Held in the form as text (an input's value is text, and '' is "none"); sent
 * as a number or NULL. The database refuses an id that does not belong to the profile's country.
 */
export type ProfileEditIdColumn = 'current_city_id' | 'origin_city_id';
export type ProfileEditColumn = ProfileEditTextColumn | ProfileEditListColumn | ProfileEditIdColumn;

const TEXT_COLUMNS: readonly ProfileEditTextColumn[] = [
  'full_name', 'username', 'avatar_url', 'poster_url', 'poster_background_id',
  'bio', 'profession', 'birth_date', 'gender',
  'continent', 'country', 'current_city',
  'origin_continent', 'origin_country', 'origin_city',
  'country_code', 'origin_country_code', 'destination_country_code',
];
const LIST_COLUMNS: readonly ProfileEditListColumn[] = ['spoken_languages', 'interests'];
const ID_COLUMNS: readonly ProfileEditIdColumn[] = ['current_city_id', 'origin_city_id'];

/**
 * Columns where an empty input means "unset" and must be stored as NULL, not '': `birth_date`
 * is a date and rejects ''; `username` is unique, so two cleared usernames would collide;
 * `poster_background_id` has a CHECK that refuses ''; and the two media URLs are tested
 * with `||` fallbacks everywhere, so NULL is the honest "no picture". Free-text columns keep
 * '' as they always have.
 */
const NULL_WHEN_EMPTY: ReadonlySet<ProfileEditTextColumn> = new Set([
  'username', 'birth_date', 'avatar_url', 'poster_url', 'poster_background_id',
  // ISO codes: a CHECK refuses '', and "no country" is NULL.
  'country_code', 'origin_country_code', 'destination_country_code',
]);

export type ProfileEditForm = Record<ProfileEditTextColumn, string>
  & Record<ProfileEditListColumn, string[]>
  & Record<ProfileEditIdColumn, string>;

export const EMPTY_PROFILE_EDIT_FORM: ProfileEditForm = {
  full_name: '', username: '', avatar_url: '', poster_url: '', poster_background_id: '',
  bio: '', profession: '', birth_date: '', gender: '',
  continent: '', country: '', current_city: '',
  origin_continent: '', origin_country: '', origin_city: '',
  country_code: '', origin_country_code: '', destination_country_code: '',
  current_city_id: '', origin_city_id: '',
  spoken_languages: [], interests: [],
};

/** The PATCH body: only the columns that changed, '' normalised to NULL where it must be. */
export type ProfileEditPatch = Partial<
  Record<ProfileEditTextColumn, string | null>
  & Record<ProfileEditListColumn, string[]>
  & Record<ProfileEditIdColumn, number | null>
>;

/** Seeds the form from a row: NULL/missing becomes '' or [] so every input stays controlled. */
export function profileEditFormFromRow(row: Record<string, unknown> | null | undefined): ProfileEditForm {
  const form: ProfileEditForm = { ...EMPTY_PROFILE_EDIT_FORM, spoken_languages: [], interests: [] };
  if (!row) return form;
  for (const column of TEXT_COLUMNS) {
    const value = row[column];
    form[column] = typeof value === 'string' ? value : '';
  }
  for (const column of LIST_COLUMNS) {
    const value = row[column];
    form[column] = Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  }
  for (const column of ID_COLUMNS) {
    const value = row[column];
    form[column] = typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? String(value) : '';
  }
  return form;
}

/** Chips toggle on and off, so two lists with the same members in another order are equal. */
function sameMembers(a: readonly string[], b: readonly string[]): boolean {
  const left = new Set(a);
  const right = new Set(b);
  if (left.size !== right.size) return false;
  for (const item of left) if (!right.has(item)) return false;
  return true;
}

/**
 * What the save sends: exactly the columns whose value differs from the loaded row. An empty
 * object means there is nothing to save. Columns the person never touched are absent, which
 * is what keeps a stale seed from ever writing itself back over the row.
 */
export function profileEditChanges(loaded: ProfileEditForm, form: ProfileEditForm): ProfileEditPatch {
  const patch: ProfileEditPatch = {};
  for (const column of TEXT_COLUMNS) {
    if (loaded[column] === form[column]) continue;
    patch[column] = form[column] === '' && NULL_WHEN_EMPTY.has(column) ? null : form[column];
  }
  for (const column of LIST_COLUMNS) {
    if (sameMembers(loaded[column], form[column])) continue;
    patch[column] = [...form[column]];
  }
  for (const column of ID_COLUMNS) {
    if (loaded[column] === form[column]) continue;
    const id = Number(form[column]);
    patch[column] = form[column] !== '' && Number.isSafeInteger(id) && id > 0 ? id : null;
  }
  return patch;
}

/**
 * R2 objects nothing references once the row is saved: pictures this visit loaded or uploaded
 * that the SAVED row (as the database returned it, not as the form assumed it) no longer
 * names. Deciding from the returned row rather than from the form means a picture the row
 * still points at is never deleted, however stale the seed was.
 */
export function orphanedProfileMedia(args: {
  loaded: Pick<ProfileEditForm, 'avatar_url' | 'poster_url'>;
  unsaved: Iterable<string>;
  saved: { avatar_url?: string | null; poster_url?: string | null } | null | undefined;
}): string[] {
  const kept = new Set<string>();
  for (const url of [args.saved?.avatar_url, args.saved?.poster_url]) if (url) kept.add(url);
  const candidates = new Set<string>();
  for (const url of [args.loaded.avatar_url, args.loaded.poster_url, ...args.unsaved]) if (url) candidates.add(url);
  return [...candidates].filter((url) => !kept.has(url));
}
