import { SPECIALIST_CATEGORIES_MAX } from './specialistCategories';
import type { SpecialistEditForm } from './specialistEditForm';
import type { SpecialistRegistration } from './specialistProfile';

/**
 * Becoming a specialist, as pure rules: the identity a profile must carry first, the four
 * steps of /register-business and what lets each go on, the shape checks the database applies
 * again, and the registration call's input. The pages (pages/RegisterBusinessPage.tsx, the
 * "Especialista" group of pages/ProfileEditPage.tsx, pages/Dashboard.tsx) hold React and I/O
 * only; everything here is tested without mounting them.
 *
 * The form is the same record the editor keeps (specialistEditForm.ts): a registration is an
 * edit of a page that does not exist yet, with no loaded row to diff against.
 */

// ── Identity ─────────────────────────────────────────────────────────────────────────────────

/** The two profile columns a specialist must have. The session profile and the editor's form both fit. */
export interface SpecialistIdentity {
  full_name?: string | null;
  avatar_url?: string | null;
}

/**
 * A specialist is never anonymous (the owner, 2026-10-22): the profile names and shows the
 * person — a name that is not blank, and a photo. specialist_register refuses a profile without
 * them (profile_incomplete) and the identity trigger refuses clearing either afterwards
 * (specialist_identity_required); this says it before the round trip, and decides which call
 * to action the person sees.
 */
export function hasSpecialistIdentity(profile: SpecialistIdentity | null | undefined): boolean {
  if (!profile) return false;
  return Boolean(profile.full_name?.trim()) && Boolean(profile.avatar_url?.trim());
}

// ── The facts ────────────────────────────────────────────────────────────────────────────────

/** The database's own limits (specialist_register, specialist_update), so the form can say them first. */
export const SPECIALIST_ADDRESS_MAX = 200;
export const SPECIALIST_EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const SPECIALIST_PHONE_RE = /^[+0-9 ()\-]{6,32}$/;

/** The refusal the database would give, as its translation key (specialistProfile.ts maps the same hints). */
export type SpecialistFormProblem = 'specialistErrCategories' | 'specialistErrLocation' | 'specialistErrContact';

/**
 * The first rule the professional facts break, or null when the database would accept them:
 * one to five distinct categories; a continent and a country, and an address within the limit;
 * contacts that, when given, look like an email and a phone number.
 */
export function specialistFormProblem(form: SpecialistEditForm): SpecialistFormProblem | null {
  const { categories } = form;
  if (categories.length < 1 || categories.length > SPECIALIST_CATEGORIES_MAX || new Set(categories).size !== categories.length) {
    return 'specialistErrCategories';
  }
  if (!form.continent_id || !form.country_id || form.address.trim().length > SPECIALIST_ADDRESS_MAX) {
    return 'specialistErrLocation';
  }
  const email = form.email.trim();
  const phone = form.phone.trim();
  if ((email && !SPECIALIST_EMAIL_RE.test(email)) || (phone && !SPECIALIST_PHONE_RE.test(phone))) {
    return 'specialistErrContact';
  }
  return null;
}

/**
 * The list with one category toggled, or null when adding it would pass the cap — the caller
 * says so (the database refuses a sixth too: invalid_categories). Order is kept: the first
 * category is the specialist's headline.
 */
export function withCategoryToggled(selected: readonly string[], key: string, max = SPECIALIST_CATEGORIES_MAX): string[] | null {
  if (selected.includes(key)) return selected.filter((item) => item !== key);
  if (selected.length >= max) return null;
  return [...selected, key];
}

/** What the registration sends: the facts trimmed, and a blank contact as null (the database checks each). */
export function registrationInput(form: SpecialistEditForm): SpecialistRegistration {
  const email = form.email.trim();
  const phone = form.phone.trim();
  return {
    categories: [...form.categories],
    continentId: form.continent_id,
    countryId: form.country_id,
    address: form.address.trim(),
    email: email || null,
    phone: phone || null,
  };
}

// ── Steps ────────────────────────────────────────────────────────────────────────────────────

/** The registration's steps, in order: who (read from the profile), what, where and how to reach, then the review. */
export const REGISTRATION_STEPS = ['identity', 'categories', 'location', 'review'] as const;
export type RegistrationStep = (typeof REGISTRATION_STEPS)[number];

/**
 * Whether a step's own fields are complete — what lets "Seguinte" (and, on the review, the
 * submission) go on. The review is complete when every step before it is. The shape checks
 * (specialistFormProblem) are a different question, asked when the person moves on, so that
 * a wrong email is explained rather than silently disabling the button.
 */
export function registrationStepComplete(
  step: RegistrationStep,
  input: { identity: SpecialistIdentity | null | undefined; form: SpecialistEditForm },
): boolean {
  switch (step) {
    case 'identity':
      return hasSpecialistIdentity(input.identity);
    case 'categories':
      return input.form.categories.length >= 1 && input.form.categories.length <= SPECIALIST_CATEGORIES_MAX;
    case 'location':
      return Boolean(input.form.continent_id) && Boolean(input.form.country_id);
    case 'review':
      return REGISTRATION_STEPS.slice(0, 3).every((earlier) => registrationStepComplete(earlier, input));
  }
}
