import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';
import {
  EMPTY_PROFILE_EDIT_FORM,
  PROFILE_EDIT_SELECT,
  orphanedProfileMedia,
  profileEditChanges,
  profileEditFormFromRow,
} from './profileEditForm';

const CARTAZ = '/media/avatars/u1/cartaz.jpg';
const AVATAR = '/media/avatars/u1/avatar.jpg';

function loadedForm() {
  return profileEditFormFromRow({
    full_name: 'Olivia Rico', username: 'olivia', avatar_url: AVATAR, poster_url: CARTAZ,
    poster_background_id: null, bio: 'Olá', profession: null, birth_date: '1990-05-01', gender: 'feminino',
    continent: 'Europa', country: 'Portugal', current_city: 'Lisboa',
    origin_continent: 'África', origin_country: 'Angola', origin_city: 'Luanda',
    spoken_languages: ['Português', 'Inglês'], interests: ['interestStudy'],
  });
}

describe('profileEditFormFromRow', () => {
  it('seeds every column, turning NULL and missing values into controlled empties', () => {
    const form = loadedForm();
    expect(form.poster_url).toBe(CARTAZ);
    expect(form.poster_background_id).toBe('');
    expect(form.profession).toBe('');
    expect(form.spoken_languages).toEqual(['Português', 'Inglês']);
    expect(profileEditFormFromRow(null)).toEqual(EMPTY_PROFILE_EDIT_FORM);
    expect(profileEditFormFromRow({ spoken_languages: 'not-a-list', interests: [1, 'ok'] }).spoken_languages).toEqual([]);
    expect(profileEditFormFromRow({ interests: [1, 'ok'] }).interests).toEqual(['ok']);
  });

  it('reads the columns the page selects — the seed and the select must name the same set', () => {
    const selected = PROFILE_EDIT_SELECT.split(',').map((column) => column.trim()).sort();
    expect(selected).toEqual(Object.keys(EMPTY_PROFILE_EDIT_FORM).sort());
  });
});

describe('profileEditChanges', () => {
  it('sends only the columns that changed — an untouched cartaz is never rewritten', () => {
    const loaded = loadedForm();
    const form = { ...loaded, bio: 'Nova bio' };
    expect(profileEditChanges(loaded, form)).toEqual({ bio: 'Nova bio' });
  });

  // The regression itself: the form was seeded without poster_background_id and spread whole
  // into the update, so a Canvas cartaz was erased by any save. A seed that lacks a value now
  // simply does not mention that column.
  it('cannot erase a Canvas cartaz the seed did not know about', () => {
    const loaded = { ...loadedForm(), poster_url: '', poster_background_id: '' };
    const form = { ...loaded, bio: 'Nova bio' };
    const patch = profileEditChanges(loaded, form);
    expect(patch).not.toHaveProperty('poster_background_id');
    expect(patch).not.toHaveProperty('poster_url');
  });

  it('returns an empty patch when nothing changed', () => {
    const loaded = loadedForm();
    expect(profileEditChanges(loaded, { ...loaded })).toEqual({});
  });

  it('stores a cleared picture, username, date or Canvas id as NULL, and cleared free text as empty', () => {
    const loaded = loadedForm();
    const form = { ...loaded, poster_url: '', username: '', birth_date: '', bio: '' };
    expect(profileEditChanges(loaded, form)).toEqual({ poster_url: null, username: null, birth_date: null, bio: '' });
    const canvas = { ...loaded, poster_url: '', poster_background_id: 'europe-lisboa' };
    expect(profileEditChanges(loaded, canvas)).toEqual({ poster_url: null, poster_background_id: 'europe-lisboa' });
    const upload = { ...canvas, poster_url: '/media/avatars/u1/new.jpg', poster_background_id: '' };
    expect(profileEditChanges(canvas, upload)).toEqual({ poster_url: '/media/avatars/u1/new.jpg', poster_background_id: null });
  });

  it('compares chip lists by membership, not order', () => {
    const loaded = loadedForm();
    expect(profileEditChanges(loaded, { ...loaded, spoken_languages: ['Inglês', 'Português'] })).toEqual({});
    expect(profileEditChanges(loaded, { ...loaded, interests: ['interestStudy', 'interestTourism'] }))
      .toEqual({ interests: ['interestStudy', 'interestTourism'] });
  });
});

describe('orphanedProfileMedia', () => {
  it('frees a replaced picture and an abandoned upload, never what the saved row still names', () => {
    const loaded = { avatar_url: AVATAR, poster_url: CARTAZ };
    const replacement = '/media/avatars/u1/new-cartaz.jpg';
    const abandoned = '/media/avatars/u1/abandoned.jpg';
    expect(orphanedProfileMedia({
      loaded, unsaved: [replacement, abandoned], saved: { avatar_url: AVATAR, poster_url: replacement },
    })).toEqual([CARTAZ, abandoned]);
  });

  it('keeps the row’s picture even when the seed was stale, and deletes nothing on a no-op save', () => {
    const current = '/media/avatars/u1/set-on-another-device.jpg';
    // Stale seed: this device still thought the cartaz was CARTAZ. The row says otherwise;
    // the row wins, and the stale object is what gets freed.
    expect(orphanedProfileMedia({
      loaded: { avatar_url: AVATAR, poster_url: CARTAZ }, unsaved: [], saved: { avatar_url: AVATAR, poster_url: current },
    })).toEqual([CARTAZ]);
    expect(orphanedProfileMedia({
      loaded: { avatar_url: AVATAR, poster_url: CARTAZ }, unsaved: [], saved: { avatar_url: AVATAR, poster_url: CARTAZ },
    })).toEqual([]);
    expect(orphanedProfileMedia({ loaded: { avatar_url: '', poster_url: '' }, unsaved: [], saved: null })).toEqual([]);
  });
});

describe('geography: codes and city ids', () => {
  const row = {
    country: 'Portugal', country_code: 'PT', current_city: 'Lisboa', current_city_id: 2267057,
    origin_country: 'Angola', origin_country_code: 'AO', origin_city: 'Luanda', origin_city_id: 2240449,
  };

  it('seeds codes as text and ids as text, so every control stays controlled', () => {
    const form = profileEditFormFromRow(row);
    expect(form.country_code).toBe('PT');
    expect(form.current_city_id).toBe('2267057');
    expect(form.origin_city_id).toBe('2240449');
    expect(profileEditFormFromRow({ current_city_id: null, origin_city_id: 'x' })).toMatchObject({ current_city_id: '', origin_city_id: '' });
  });

  it('sends a chosen city as a NUMBER and a cleared one as NULL', () => {
    const loaded = profileEditFormFromRow(row);
    expect(profileEditChanges(loaded, { ...loaded, current_city_id: '2735943', current_city: 'Porto' }))
      .toEqual({ current_city_id: 2735943, current_city: 'Porto' });
    expect(profileEditChanges(loaded, { ...loaded, current_city_id: '', current_city: 'Aldeia do Meio' }))
      .toEqual({ current_city_id: null, current_city: 'Aldeia do Meio' });
  });

  it('sends a cleared country as NULL — the CHECK refuses an empty code', () => {
    const loaded = profileEditFormFromRow(row);
    expect(profileEditChanges(loaded, { ...loaded, country_code: '', current_city_id: '', current_city: '' }))
      .toEqual({ country_code: null, current_city_id: null, current_city: '' });
  });

  it('never sends the names or the continent the database derives from the code', () => {
    // A new country is the code alone: profiles_geo_sync writes the name and the continent.
    const loaded = profileEditFormFromRow(row);
    const patch = profileEditChanges(loaded, { ...loaded, country_code: 'FR', current_city_id: '', current_city: '' });
    expect(patch).not.toHaveProperty('country');
    expect(patch).not.toHaveProperty('continent');
    expect(patch.country_code).toBe('FR');
  });

  it('sends nothing when a stale id is just re-seeded unchanged', () => {
    const loaded = profileEditFormFromRow(row);
    expect(profileEditChanges(loaded, profileEditFormFromRow(row))).toEqual({});
  });

  it('sends the destination as a code alone — the database writes its name — and a cleared one as NULL', () => {
    const loaded = profileEditFormFromRow({ ...row, destination_country_code: 'CA', destination_country: 'Canadá' });
    expect(loaded.destination_country_code).toBe('CA');
    const moved = profileEditChanges(loaded, { ...loaded, destination_country_code: 'FR' });
    expect(moved).toEqual({ destination_country_code: 'FR' });
    expect(moved).not.toHaveProperty('destination_country');
    expect(profileEditChanges(loaded, { ...loaded, destination_country_code: '' })).toEqual({ destination_country_code: null });
  });
});

describe('ProfileEditPage wiring', () => {
  const source = readSource('src/pages/ProfileEditPage.tsx');

  it('picks places from the generated reference: no request per continent, codes not names', () => {
    // The profile's three places come from the generated list. The specialist group is the
    // one exception: business_profiles stores the database's own continent/country ids, so that
    // group alone reads the reference payload lib/referenceGeo memoises per tab — one request
    // for every caller, the countries filtered locally — and never a query of its own.
    expect(source.match(/fetchContinents\(/g)).toHaveLength(1);
    expect(source.match(/fetchCountriesByContinent\(/g)).toHaveLength(1);
    expect(source).toContain('fetchCountriesByContinent(specialistForm.continent_id)');
    expect(source).not.toContain("from('continents')");
    expect(source).not.toContain("from('countries')");
    expect(source).toContain('countriesOf(');
    expect(source).toContain('<CityPicker');
    // The continent is a filter, never written: the database derives it from the country.
    expect(source).not.toMatch(/\[keys\.\w+\]: [^,}]*continent/);
    expect(source).not.toMatch(/continent: name/);
  });

  it('seeds from a fresh row and saves through the diff — never by spreading the form', () => {
    expect(source).toContain('PROFILE_EDIT_SELECT');
    expect(source).toContain('profileEditChanges(');
    expect(source).toContain('orphanedProfileMedia(');
    expect(source).not.toContain('...form,');
    // The saved row, as the database returns it, decides which objects are orphans.
    expect(source).toMatch(/\.update\(changes\)[\s\S]*\.select\('avatar_url, poster_url'\)/);
  });

  it('keeps the one read alive across an effect re-run, so a re-suspend never leaves the form empty', () => {
    // React 19 runs an effect again, after its cleanup, when the tree is hidden and shown by a
    // Suspense boundary above re-suspending. Marking the form seeded when the read was SENT made
    // that re-run bail while the cleanup discarded the answer: an empty editor that could not save
    // (measured in the harness, 2026-10-23). The read in flight is kept by owner and reused by a
    // later run, and the form counts as seeded only once a live run has applied it.
    const effect = source.slice(source.indexOf('if (!user || seeded.current) return;'), source.indexOf('}, [user]);'));
    expect(effect).toContain('if (seeding.current?.id !== user.id)');
    expect(effect).toMatch(/void seeding\.current\.form\.then\(\(next\) => \{\s*if \(!alive\) return;\s*seeded\.current = true;\s*setForm\(next\);\s*setLoaded\(next\);/);
    expect(effect.indexOf('seeded.current = true')).toBeGreaterThan(effect.indexOf('if (!alive) return;'));
    expect(effect).toContain('return () => { alive = false; };');
  });
});
