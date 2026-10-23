import { describe, expect, it } from 'vitest';
import { EMPTY_SPECIALIST_EDIT_FORM, specialistEditChanges, specialistEditFormFromRow } from './specialistEditForm';

const row = {
  categories: ['lawyer', 'visaSpecialist'], category: null, continent_id: 'c-eu', country_id: 'c-pt',
  address: 'Lisboa', email: 'ana@example.com', phone: null,
};

describe('specialistEditFormFromRow', () => {
  it('seeds every field, turning NULL into controlled empties', () => {
    expect(specialistEditFormFromRow(row)).toEqual({
      categories: ['lawyer', 'visaSpecialist'], continent_id: 'c-eu', country_id: 'c-pt', address: 'Lisboa', email: 'ana@example.com', phone: '',
    });
    expect(specialistEditFormFromRow(null)).toEqual(EMPTY_SPECIALIST_EDIT_FORM);
    expect(specialistEditFormFromRow(undefined)).toEqual(EMPTY_SPECIALIST_EDIT_FORM);
  });

  it('reads a page that still carries only the single legacy category as the list of one', () => {
    expect(specialistEditFormFromRow({ ...row, categories: null, category: 'visaSpecialist' }).categories).toEqual(['visaSpecialist']);
    expect(specialistEditFormFromRow({ ...row, categories: null, category: null }).categories).toEqual([]);
  });

  it('copies the list, so editing the form never edits the cached row — nor another seed', () => {
    const form = specialistEditFormFromRow(row);
    form.categories.push('accounting');
    expect(row.categories).toEqual(['lawyer', 'visaSpecialist']);
    expect(specialistEditFormFromRow(null).categories).not.toBe(specialistEditFormFromRow(null).categories);
    expect(EMPTY_SPECIALIST_EDIT_FORM.categories).toEqual([]);
  });

  it('holds exactly the keys specialist_update accepts', () => {
    expect(Object.keys(EMPTY_SPECIALIST_EDIT_FORM).sort()).toEqual(['address', 'categories', 'continent_id', 'country_id', 'email', 'phone']);
  });
});

describe('specialistEditChanges', () => {
  const loaded = specialistEditFormFromRow(row);

  it('sends only the fields that changed, and nothing when nothing did', () => {
    expect(specialistEditChanges(loaded, { ...loaded })).toEqual({});
    expect(specialistEditChanges(loaded, specialistEditFormFromRow(row))).toEqual({});
    expect(specialistEditChanges(loaded, { ...loaded, address: 'Porto' })).toEqual({ address: 'Porto' });
  });

  it('stores a cleared field as NULL — every column is nullable; the database says which may not be empty', () => {
    expect(specialistEditChanges(loaded, { ...loaded, email: '', address: '' })).toEqual({ email: null, address: null });
    expect(specialistEditChanges(loaded, { ...loaded, phone: '+351 910 000 000' })).toEqual({ phone: '+351 910 000 000' });
    expect(specialistEditChanges(loaded, { ...loaded, continent_id: '', country_id: '' })).toEqual({ continent_id: null, country_id: null });
  });

  it('compares the categories in order: the first is the headline, so a new first is a change', () => {
    expect(specialistEditChanges(loaded, { ...loaded, categories: ['visaSpecialist', 'lawyer'] })).toEqual({ categories: ['visaSpecialist', 'lawyer'] });
    expect(specialistEditChanges(loaded, { ...loaded, categories: ['lawyer', 'visaSpecialist'] })).toEqual({});
    expect(specialistEditChanges(loaded, { ...loaded, categories: [] })).toEqual({ categories: [] });
  });

  it('hands over a copy of the list, never the form’s own', () => {
    const form = { ...loaded, categories: ['accounting'] };
    const patch = specialistEditChanges(loaded, form);
    expect(patch.categories).toEqual(['accounting']);
    expect(patch.categories).not.toBe(form.categories);
  });
});
