import type { SpecialistPatch, SpecialistPatchTextKey, SpecialistSummary } from './specialistProfile';

/**
 * The "Especialista" group of /profile/edit as pure data: how it is seeded from the owner's
 * page row, and which of its fields a save actually sends — the PATCH principle of
 * ./profileEditForm.ts, for the same reason: a field the person did not touch is never sent,
 * so a stale seed cannot write itself back over the row. The row is written by one RPC
 * (specialist_update) that accepts exactly these keys and validates each; the form's job is
 * only to say which ones changed.
 */

export type SpecialistEditColumn = SpecialistPatchTextKey | 'categories';

const TEXT_COLUMNS: readonly SpecialistPatchTextKey[] = ['continent_id', 'country_id', 'address', 'email', 'phone'];

export type SpecialistEditForm = Record<SpecialistPatchTextKey, string> & { categories: string[] };

export const EMPTY_SPECIALIST_EDIT_FORM: SpecialistEditForm = {
  categories: [], continent_id: '', country_id: '', address: '', email: '', phone: '',
};

/**
 * Seeds the form from the page row: NULL becomes '' or [] so every control stays controlled,
 * and a page that still carries only the single legacy category reads as the list of one (as
 * the directory reads it). The list is copied: the editor's form is never the cached row.
 */
export function specialistEditFormFromRow(
  row: Pick<SpecialistSummary, SpecialistEditColumn | 'category'> | null | undefined,
): SpecialistEditForm {
  const form: SpecialistEditForm = { ...EMPTY_SPECIALIST_EDIT_FORM, categories: [] };
  if (!row) return form;
  form.categories = row.categories ? [...row.categories] : row.category ? [row.category] : [];
  for (const column of TEXT_COLUMNS) form[column] = row[column] ?? '';
  return form;
}

/**
 * The categories compare in order, not by membership as the profile's chip lists do: the
 * first one is the specialist's headline (the profile's subtitle, the directory card), so a
 * new first category is a change worth saving.
 */
function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

/**
 * What the save sends: exactly the fields whose value differs from the loaded row, a cleared
 * field as NULL (every column is nullable; the database says which may not be empty). An
 * empty object means there is nothing to save.
 */
export function specialistEditChanges(loaded: SpecialistEditForm, form: SpecialistEditForm): SpecialistPatch {
  const patch: SpecialistPatch = {};
  for (const column of TEXT_COLUMNS) {
    if (loaded[column] === form[column]) continue;
    patch[column] = form[column] === '' ? null : form[column];
  }
  if (!sameList(loaded.categories, form.categories)) patch.categories = [...form.categories];
  return patch;
}
