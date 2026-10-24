import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';
import { EMPTY_SPECIALIST_EDIT_FORM, type SpecialistEditForm } from './specialistEditForm';
import { SPECIALIST_CATEGORIES_MAX } from './specialistCategories';
import {
  REGISTRATION_STEPS,
  SPECIALIST_ADDRESS_MAX,
  hasSpecialistIdentity,
  registrationInput,
  registrationStepComplete,
  specialistFormProblem,
  withCategoryToggled,
} from './specialistRegistration';

const identity = { full_name: 'Ana Silva', avatar_url: '/media/avatars/u1/avatar.jpg' };

const complete: SpecialistEditForm = {
  categories: ['lawyer', 'visaSpecialist'], continent_id: 'c-eu', country_id: 'c-pt',
  address: 'Rua das Camélias 12, Lisboa', email: 'ana@example.com', phone: '+351 910 000 000',
};

describe('hasSpecialistIdentity — a specialist is never anonymous', () => {
  it('needs a name that is not blank AND a photo', () => {
    expect(hasSpecialistIdentity(identity)).toBe(true);
    expect(hasSpecialistIdentity({ ...identity, full_name: '   ' })).toBe(false);
    expect(hasSpecialistIdentity({ ...identity, full_name: null })).toBe(false);
    expect(hasSpecialistIdentity({ ...identity, avatar_url: '' })).toBe(false);
    expect(hasSpecialistIdentity({ ...identity, avatar_url: undefined })).toBe(false);
    expect(hasSpecialistIdentity(null)).toBe(false);
    expect(hasSpecialistIdentity(undefined)).toBe(false);
  });
});

describe('specialistFormProblem — the database’s rules, said first', () => {
  it('accepts the complete form, and one without contacts or address', () => {
    expect(specialistFormProblem(complete)).toBeNull();
    expect(specialistFormProblem({ ...complete, email: '', phone: '', address: '' })).toBeNull();
    expect(specialistFormProblem({ ...complete, email: '  ', phone: '  ' })).toBeNull();
  });

  it('wants one to five distinct categories', () => {
    expect(specialistFormProblem({ ...complete, categories: [] })).toBe('specialistErrCategories');
    expect(specialistFormProblem({ ...complete, categories: ['a', 'b', 'c', 'd', 'e', 'f'] })).toBe('specialistErrCategories');
    expect(specialistFormProblem({ ...complete, categories: ['lawyer', 'lawyer'] })).toBe('specialistErrCategories');
    expect(specialistFormProblem({ ...complete, categories: ['a', 'b', 'c', 'd', 'e'] })).toBeNull();
  });

  it('wants a continent, a country and an address within the limit', () => {
    expect(specialistFormProblem({ ...complete, continent_id: '' })).toBe('specialistErrLocation');
    expect(specialistFormProblem({ ...complete, country_id: '' })).toBe('specialistErrLocation');
    expect(specialistFormProblem({ ...complete, address: 'x'.repeat(SPECIALIST_ADDRESS_MAX) })).toBeNull();
    expect(specialistFormProblem({ ...complete, address: 'x'.repeat(SPECIALIST_ADDRESS_MAX + 1) })).toBe('specialistErrLocation');
  });

  it('checks the shape of a contact only when one is given', () => {
    expect(specialistFormProblem({ ...complete, email: 'not an email' })).toBe('specialistErrContact');
    expect(specialistFormProblem({ ...complete, phone: '12' })).toBe('specialistErrContact');
    expect(specialistFormProblem({ ...complete, phone: 'call me' })).toBe('specialistErrContact');
    expect(specialistFormProblem({ ...complete, phone: '(+351) 910-000-000' })).toBeNull();
  });

  it('reports the categories before the place, and the place before the contacts — the order of the steps', () => {
    expect(specialistFormProblem({ ...complete, categories: [], country_id: '', email: 'x' })).toBe('specialistErrCategories');
    expect(specialistFormProblem({ ...complete, country_id: '', email: 'x' })).toBe('specialistErrLocation');
  });
});

describe('withCategoryToggled', () => {
  it('adds, removes, keeps the order and refuses the sixth with null', () => {
    expect(withCategoryToggled([], 'lawyer')).toEqual(['lawyer']);
    expect(withCategoryToggled(['lawyer', 'accounting'], 'lawyer')).toEqual(['accounting']);
    expect(withCategoryToggled(['a', 'b'], 'c')).toEqual(['a', 'b', 'c']);
    const full = Array.from({ length: SPECIALIST_CATEGORIES_MAX }, (_, index) => `k${index}`);
    expect(withCategoryToggled(full, 'another')).toBeNull();
    expect(withCategoryToggled(full, 'k0')).toEqual(full.slice(1));
  });

  it('never edits the list it was given', () => {
    const selected = ['lawyer'];
    withCategoryToggled(selected, 'accounting');
    withCategoryToggled(selected, 'lawyer');
    expect(selected).toEqual(['lawyer']);
  });
});

describe('registrationInput', () => {
  it('trims the facts and sends a blank contact as null — every argument is present', () => {
    expect(registrationInput({ ...complete, address: '  Lisboa  ', email: ' ', phone: ' +351 910 000 000 ' })).toEqual({
      categories: ['lawyer', 'visaSpecialist'], continentId: 'c-eu', countryId: 'c-pt',
      address: 'Lisboa', email: null, phone: '+351 910 000 000',
    });
    expect(Object.keys(registrationInput(EMPTY_SPECIALIST_EDIT_FORM)).sort())
      .toEqual(['address', 'categories', 'continentId', 'countryId', 'email', 'phone']);
  });

  it('hands over a copy of the categories', () => {
    const input = registrationInput(complete);
    expect(input.categories).toEqual(complete.categories);
    expect(input.categories).not.toBe(complete.categories);
  });
});

describe('registrationStepComplete', () => {
  const empty = EMPTY_SPECIALIST_EDIT_FORM;

  it('has four steps, the identity first and the review last', () => {
    expect(REGISTRATION_STEPS).toEqual(['identity', 'categories', 'location', 'review']);
  });

  it('the identity step is the profile’s name and photo, not the form', () => {
    expect(registrationStepComplete('identity', { identity, form: empty })).toBe(true);
    expect(registrationStepComplete('identity', { identity: { full_name: 'Ana', avatar_url: null }, form: complete })).toBe(false);
  });

  it('the categories step wants one to five; the location step a continent and a country', () => {
    expect(registrationStepComplete('categories', { identity, form: empty })).toBe(false);
    expect(registrationStepComplete('categories', { identity, form: { ...empty, categories: ['lawyer'] } })).toBe(true);
    expect(registrationStepComplete('categories', { identity, form: { ...empty, categories: ['a', 'b', 'c', 'd', 'e', 'f'] } })).toBe(false);
    expect(registrationStepComplete('location', { identity, form: { ...empty, continent_id: 'c-eu' } })).toBe(false);
    expect(registrationStepComplete('location', { identity, form: { ...empty, continent_id: 'c-eu', country_id: 'c-pt' } })).toBe(true);
  });

  it('the review is complete only when every step before it is', () => {
    expect(registrationStepComplete('review', { identity, form: complete })).toBe(true);
    expect(registrationStepComplete('review', { identity, form: { ...complete, categories: [] } })).toBe(false);
    expect(registrationStepComplete('review', { identity, form: { ...complete, country_id: '' } })).toBe(false);
    expect(registrationStepComplete('review', { identity: null, form: complete })).toBe(false);
  });
});

describe('where the rules are applied', () => {
  const REGISTER = readSource('src/pages/RegisterBusinessPage.tsx');
  const EDITOR = readSource('src/pages/ProfileEditPage.tsx');
  const DASHBOARD = readSource('src/pages/Dashboard.tsx');

  it('the registration writes through the RPC only: no table insert, no id made in the browser, no uploads', () => {
    expect(REGISTER).toContain('registerSpecialist(registrationInput(form))');
    expect(REGISTER).not.toContain("from('business_profiles')");
    expect(REGISTER).not.toContain('public_id');
    expect(REGISTER).not.toContain('EDXIMMIG');
    expect(REGISTER).not.toContain('ImageUpload');
    expect(REGISTER).not.toContain('uploadToR2');
  });

  it('the registration gates on the profile’s identity and sends the incomplete to the editor', () => {
    expect(REGISTER).toContain('hasSpecialistIdentity(profile)');
    expect(REGISTER).toContain("navigate('/profile/edit')");
    expect(REGISTER).toContain('completeProfileToBecomeSpecialist');
    // Refusals are red text (owner's rule): the mapped hint, never a red fill.
    expect(REGISTER).toContain('describeSpecialistError(');
    expect(REGISTER).toContain('text-error');
    expect(REGISTER).not.toMatch(/bg-(red|error)/);
  });

  it('the editor keeps a page owner’s name and photo, and writes the professional facts through the RPC', () => {
    expect(EDITOR).toContain('hasSpecialistIdentity({ full_name: form.full_name, avatar_url: form.avatar_url })');
    expect(EDITOR).toContain('specialistErrIdentityRequired');
    expect(EDITOR).toContain('updateSpecialist(specialistChanges)');
    expect(EDITOR).toContain('specialistEditFormFromRow(');
    expect(EDITOR).toContain("invalidateQueries({ queryKey: ['business-profile', user.id] })");
    expect(EDITOR).not.toContain("from('business_profiles')");
    expect(EDITOR).toContain('id="especialista"');
  });

  it('the dashboard offers the registration only to a complete profile, and the editor otherwise', () => {
    expect(DASHBOARD).toContain('hasSpecialistIdentity(profile)');
    expect(DASHBOARD).toContain("'/register-business'");
    expect(DASHBOARD).toContain("'/profile/edit'");
  });
});
