import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Check, CircleAlert, Images, ImagePlus, Loader2, MapPin, Trash2, X } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { useImageCropper } from '../components/useImageCropper';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { CityPicker } from '../components/geo/CityPicker';
import { PROFILE_INTEREST_KEYS } from '../lib/profileInterests';
import { SPOKEN_LANGUAGE_OPTIONS, spokenLanguageLabel } from '../lib/spokenLanguageLabel';
import { GEO_CONTINENTS, continentFromStoredName, countriesOf, countryByCode, countryName, geoLanguage } from '../lib/geo/countries';
import type { GeoContinent } from '../lib/geo/types';
import { deleteFromR2, mediaKeyFromUrl, uploadToR2 } from '../lib/storage';
import { cn } from '../lib/utils';
import { UiField, UiChips } from '../components/ui/Surface';
import { CanvasPicker } from '../components/canvas/CanvasPicker';
import { useCanvasEntry } from '../hooks/useCanvasCatalog';
import { posterCanvasId } from '../lib/canvas/defaultPosters';
import { resolveCanvasUrl } from '../lib/canvas/catalog';
import {
  EMPTY_PROFILE_EDIT_FORM,
  PROFILE_EDIT_SELECT,
  orphanedProfileMedia,
  profileEditChanges,
  profileEditFormFromRow,
  type ProfileEditForm,
} from '../lib/profileEditForm';
import { fetchContinents, fetchCountriesByContinent, type GeoRow } from '../lib/referenceGeo';
import { useHubBusinessProfile } from '../lib/professionalHub';
import { SPECIALIST_CATEGORIES, SPECIALIST_CATEGORIES_MAX } from '../lib/specialistCategories';
import {
  EMPTY_SPECIALIST_EDIT_FORM,
  specialistEditChanges,
  specialistEditFormFromRow,
  type SpecialistEditForm,
} from '../lib/specialistEditForm';
import { describeSpecialistError, updateSpecialist } from '../lib/specialistProfile';
import { hasSpecialistIdentity, specialistFormProblem, withCategoryToggled } from '../lib/specialistRegistration';
import './profileEdit.css';
import { mediaSrc } from '../lib/platform';
import { prefersReducedMotion } from '../lib/reduceMotion';
import { requestCurrentPosition } from '../lib/permissionAsk';
import {
  checkInFailure,
  checkInProfileVisit,
  locationResolveFailure,
  resolveProfileLocation,
  shouldAutoMarkVisitFromCurrent,
} from '../lib/profileVisitsClient';
import { CountryFlag } from '../components/ui/CountryFlag';
import { flagEmoji } from '../lib/countryGuide';

const LANGUAGE_OPTIONS: string[] = [...SPOKEN_LANGUAGE_OPTIONS];

// Travelling and migrating only (src/lib/profileInterests.ts).
const INTEREST_OPTIONS: string[] = [...PROFILE_INTEREST_KEYS];
// What a specialist offers (src/lib/specialistCategories.ts) — the registration's list, here for editing.
const CATEGORY_OPTIONS: string[] = [...SPECIALIST_CATEGORIES];

type Form = ProfileEditForm;
type ImageKind = 'avatar' | 'poster';
type Side = 'current' | 'origin' | 'destination';

const CONTINENT_LABEL: Record<GeoContinent, string> = {
  africa: 'geoContinentAfrica', america: 'geoContinentAmerica', asia: 'geoContinentAsia',
  europe: 'geoContinentEurope', oceania: 'geoContinentOceania',
};

/**
 * The form fields each place of the profile owns: where they come from, where they live now, and
 * where they are going — a destination is a country, with no city.
 */
const PLACE: Record<Side, {
  code: 'country_code' | 'origin_country_code' | 'destination_country_code';
  cityId?: 'current_city_id' | 'origin_city_id';
  city?: 'current_city' | 'origin_city';
}> = {
  current: { code: 'country_code', cityId: 'current_city_id', city: 'current_city' },
  origin: { code: 'origin_country_code', cityId: 'origin_city_id', city: 'origin_city' },
  destination: { code: 'destination_country_code' },
};

/** A new country leaves no city of the old one behind (a destination has none to clear). */
function withCountry(prev: ProfileEditForm, side: Side, code: string): ProfileEditForm {
  const keys = PLACE[side];
  const next = { ...prev, [keys.code]: code };
  if (keys.cityId && keys.city) {
    next[keys.cityId] = '';
    next[keys.city] = '';
  }
  return next;
}

export function ProfileEditPage() {
  const { t, language } = useLanguage();
  const geoLang = geoLanguage(language);
  const { user, profile, refreshProfile } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const { requestCrop, cropper } = useImageCropper();
  const fileInput = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState<Form>(EMPTY_PROFILE_EDIT_FORM);
  const [loaded, setLoaded] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [picker, setPicker] = useState<ImageKind | null>(null);
  const [uploading, setUploading] = useState<ImageKind | null>(null);
  const [locatingCurrent, setLocatingCurrent] = useState(false);
  const [showCanvasPicker, setShowCanvasPicker] = useState(false);
  // The cartaz shown is the one the member chose, or — with none chosen — their profile's default
  // Canvas photo (defaultPosters.ts), so the editor shows what the profile shows. Only once the
  // form holds the saved row: an empty form is not "no cartaz".
  const { data: posterCanvasEntry } = useCanvasEntry(
    loaded ? posterCanvasId({ id: user?.id, poster_url: form.poster_url, poster_background_id: form.poster_background_id }) : null,
  );
  // Pictures uploaded during this visit that the profile row does not point at yet.
  const unsaved = useRef(new Set<string>());
  // The form is seeded exactly once per visit (see below), from one read.
  const seeded = useRef(false);
  const seeding = useRef<{ id: string; form: Promise<Form> } | null>(null);

  // The "Especialista" group: the professional facts of the page this person owns, if any
  // (one person, one profile — the page is the profile since 2026-10-22). Its row comes from
  // the same cache entry the profile and the Hub read, is seeded once like the profile, and is
  // written through its own RPC (specialist_update) — the table takes no direct write.
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const page = useHubBusinessProfile();
  const [specialistForm, setSpecialistForm] = useState<SpecialistEditForm>(EMPTY_SPECIALIST_EDIT_FORM);
  const [specialistLoaded, setSpecialistLoaded] = useState<SpecialistEditForm | null>(null);
  const [identityError, setIdentityError] = useState<string | null>(null);
  const [specialistError, setSpecialistError] = useState<string | null>(null);
  const [continents, setContinents] = useState<GeoRow[]>([]);
  const [countries, setCountries] = useState<GeoRow[]>([]);
  const specialistSeeded = useRef(false);
  const specialistAnchor = useRef<HTMLHeadingElement>(null);
  const ownsPage = specialistLoaded !== null;

  // The continent is a FILTER for the country list, never a stored choice: the database derives the
  // stored continent from the country (profiles_geo_sync), so the two can never disagree.
  const [continentFilter, setContinentFilter] = useState<Record<Side, GeoContinent | ''>>({ current: '', origin: '', destination: '' });

  // Seed from the row as it is in the database RIGHT NOW, once, and never re-seed while the
  // person is editing. Two things went wrong with seeding from the cached session profile on
  // every change of that object: (1) the cache can be stale — the view behind it lacked a
  // column, and another device or a token refresh can change the row underneath — and a
  // stale seed is what ends up written back; (2) a profile refresh mid-edit (token refresh,
  // the pending-avatar claim) replaced the object and silently reset the form, dropping the
  // cartaz just picked while its upload stayed in `unsaved` to be deleted on save. The session
  // profile is only the fallback for when the direct read fails.
  useEffect(() => {
    if (!user || seeded.current) return;
    // One read per visit, whichever run of this effect applies it: React 19 runs an effect again,
    // after its cleanup, when the tree it is in is hidden and shown again (a Suspense boundary
    // above re-suspending for a lazy chunk). A read marked "done" when it was merely sent was
    // discarded by that cleanup and never asked for again, and the form stayed empty; now the run
    // alive when the answer lands applies it, and a later run waits on the read already in flight.
    if (seeding.current?.id !== user.id) {
      const id = user.id;
      seeding.current = {
        id,
        form: (async () => {
          const { data, error } = await supabase.from('profiles').select(PROFILE_EDIT_SELECT).eq('id', id).single();
          if (error) console.warn('Profile edit: fresh read failed, seeding from the session profile:', error.message);
          return profileEditFormFromRow(error ? profile : data);
        })(),
      };
    }
    let alive = true;
    void seeding.current.form.then((next) => {
      if (!alive) return;
      seeded.current = true;
      setForm(next);
      setLoaded(next);
    });
    return () => { alive = false; };
    // `profile` is deliberately not a dependency: it is the fallback for one failed read, not a
    // trigger — re-running on its every identity change is exactly the reset described above.
  }, [user]);

  // Each side's continent filter starts where the saved country is (or, for a profile saved before
  // codes, where its stored continent name says). No request: the list is generated and local.
  useEffect(() => {
    if (!loaded) return;
    const seed = (code: string, storedContinent: string): GeoContinent | '' =>
      countryByCode(code)?.continent ?? continentFromStoredName(storedContinent) ?? '';
    setContinentFilter({
      current: seed(loaded.country_code, loaded.continent),
      origin: seed(loaded.origin_country_code, loaded.origin_continent),
      destination: seed(loaded.destination_country_code, ''),
    });
  }, [loaded]);

  // The page row seeds its group once it has arrived, and never again while the person edits —
  // the same rule as the profile above, for the same reasons.
  useEffect(() => {
    if (!page.data || specialistSeeded.current) return;
    specialistSeeded.current = true;
    const next = specialistEditFormFromRow(page.data);
    setSpecialistForm(next);
    setSpecialistLoaded(next);
  }, [page.data]);

  // The page stores the database's own continent and country ids (not the profile's codes), so
  // its selects list the reference rows: one request for the tab (lib/referenceGeo), the
  // countries filtered locally from it when the continent changes.
  useEffect(() => {
    if (!ownsPage) return;
    let alive = true;
    void fetchContinents().then((rows) => { if (alive) setContinents(rows); });
    return () => { alive = false; };
  }, [ownsPage]);
  useEffect(() => {
    if (!ownsPage || !specialistForm.continent_id) {
      setCountries([]);
      return;
    }
    let alive = true;
    void fetchCountriesByContinent(specialistForm.continent_id).then((rows) => { if (alive) setCountries(rows); });
    return () => { alive = false; };
  }, [ownsPage, specialistForm.continent_id]);

  // ?section=specialist (the Hub's "Dados profissionais" row) lands on the group once it is on
  // the page and the profile above it is seeded — its cartaz and bio give the page its height,
  // and a scroll made before them stopped 130px short of the group. Once: a later re-render must
  // not pull the person back down.
  const wantsSpecialist = searchParams.get('section') === 'specialist';
  const scrolledToSpecialist = useRef(false);
  useEffect(() => {
    if (!ownsPage || !loaded || !wantsSpecialist || scrolledToSpecialist.current) return;
    scrolledToSpecialist.current = true;
    const calm = prefersReducedMotion();
    specialistAnchor.current?.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
  }, [ownsPage, loaded, wantsSpecialist]);

  // What a save would send. Empty ⇒ nothing changed ⇒ the save control stays disabled.
  const changes = useMemo(() => (loaded ? profileEditChanges(loaded, form) : {}), [loaded, form]);
  const specialistChanges = useMemo(
    () => (specialistLoaded ? specialistEditChanges(specialistLoaded, specialistForm) : {}),
    [specialistLoaded, specialistForm],
  );
  const profileDirty = Object.keys(changes).length > 0;
  const specialistDirty = Object.keys(specialistChanges).length > 0;
  const dirty = profileDirty || specialistDirty;

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((prev) => ({ ...prev, [key]: value }));

  const toggle = (key: 'spoken_languages' | 'interests', value: string) =>
    setForm((prev) => ({
      ...prev,
      [key]: prev[key].includes(value) ? prev[key].filter((v) => v !== value) : [...prev[key], value],
    }));

  /** A new country leaves no city behind: a city belongs to exactly one country. */
  const pickCountry = (side: Side, code: string) => {
    setForm((prev) => (prev[PLACE[side].code] === code ? prev : withCountry(prev, side, code)));
  };

  const pickContinent = (side: Side, continent: GeoContinent | '') => {
    setContinentFilter((prev) => ({ ...prev, [side]: continent }));
    // A country outside the newly chosen continent is no longer a choice the list shows.
    setForm((prev) => (countryByCode(prev[PLACE[side].code])?.continent === continent ? prev : withCountry(prev, side, '')));
  };

  const setSpecialist = <K extends keyof SpecialistEditForm>(key: K, value: SpecialistEditForm[K]) =>
    setSpecialistForm((prev) => ({ ...prev, [key]: value }));

  /** The page's continent is a stored id, and a new one leaves no country of the old one behind. */
  const pickSpecialistContinent = (continentId: string) =>
    setSpecialistForm((prev) => (prev.continent_id === continentId ? prev : { ...prev, continent_id: continentId, country_id: '' }));

  const toggleCategory = (key: string) => {
    const next = withCategoryToggled(specialistForm.categories, key);
    if (!next) {
      addToast(t('maxCategoriesReached') || `Podes escolher no máximo ${SPECIALIST_CATEGORIES_MAX} categorias.`, 'warning');
      return;
    }
    setSpecialist('categories', next);
  };

  /** Origin / destination: continent (a filter), country list, and — except the destination — city. */
  const placeFields = (side: Exclude<Side, 'current'>, countryLabel: string, cityLabel?: string) => {
    const keys = PLACE[side];
    const continent = continentFilter[side];
    // A country saved as a name nobody could match has no code: the list asks for it again. (The
    // destination is new and only ever written as a code.)
    const legacyName = side === 'origin' ? form.origin_country : '';
    const unresolved = !form[keys.code] && Boolean(legacyName);
    const { cityId, city } = keys;
    return (
      <>
        <UiField label={t('continent')}>
          <select value={continent} onChange={(e) => pickContinent(side, e.target.value as GeoContinent | '')}>
            <option value="">{t('selectContinent')}</option>
            {GEO_CONTINENTS.map((c) => <option key={c} value={c}>{t(CONTINENT_LABEL[c])}</option>)}
          </select>
        </UiField>
        <UiField label={countryLabel}>
          <select value={form[keys.code]} disabled={!continent} onChange={(e) => pickCountry(side, e.target.value)}>
            <option value="">{unresolved ? t('geoCountryConfirmHint') : t('selectCountry')}</option>
            {countriesOf(continent || null, geoLang).map((c) => <option key={c.code} value={c.code}>{c.names[geoLang]}</option>)}
          </select>
        </UiField>
        {cityId && city && cityLabel && (
          <CityPicker
            label={cityLabel}
            countryCode={form[keys.code]}
            value={{ id: form[cityId], text: form[city] }}
            language={geoLang}
            onChange={(next) => setForm((prev) => ({ ...prev, [cityId]: next.id, [city]: next.text }))}
          />
        )}
      </>
    );
  };

  /**
   * Current country is GPS-only: tap → device location → Worker reverse-geocode → platform
   * country list. When that country differs from origin, also write a Visitas check-in.
   */
  const detectCurrentCountry = () => {
    if (locatingCurrent) return;
    const originAtTap = form.origin_country_code;
    setLocatingCurrent(true);
    requestCurrentPosition(
      async (position) => {
        try {
          const lat = position.coords.latitude;
          const lon = position.coords.longitude;
          const resolved = await resolveProfileLocation(lat, lon);
          const resolveError = locationResolveFailure(resolved);
          if (resolveError || !('countryCode' in resolved)) {
            if (resolveError === 'Too many requests.') {
              addToast(t('visitsRateLimited') || 'Demasiados pedidos. Tente mais tarde.', 'error');
            } else {
              addToast(t('currentCountryGpsFailed') || 'Não foi possível detetar o país actual.', 'error');
            }
            return;
          }
          const known = countryByCode(resolved.countryCode);
          if (!known) {
            addToast(t('currentCountryGpsUnknown') || 'Este país ainda não está na lista da plataforma.', 'error');
            return;
          }
          setContinentFilter((prev) => ({ ...prev, current: known.continent }));
          setForm((prev) => {
            const next = withCountry(prev, 'current', known.code);
            // Seed the city label from the place name; the member can refine via CityPicker.
            next.current_city = resolved.placeName;
            next.current_city_id = '';
            return next;
          });
          addToast(
            (t('currentCountryGpsOk') || 'País actual: {country}').replace(
              '{country}',
              countryName(known.code, geoLang) || resolved.countryName,
            ),
            'success',
          );
          if (shouldAutoMarkVisitFromCurrent(originAtTap, known.code)) {
            const visitResult = await checkInProfileVisit(lat, lon);
            const visitError = checkInFailure(visitResult);
            if (!visitError) {
              addToast(t('visitsCheckInOk') || 'Visita registada.', 'success');
            } else if (visitError === 'duplicate') {
              addToast(t('visitsDuplicate') || 'Este local já está nas suas visitas.', 'info');
            }
            // Other visit errors stay quiet here — the country was still set.
          }
        } finally {
          setLocatingCurrent(false);
        }
      },
      () => {
        setLocatingCurrent(false);
        addToast(
          t('currentCountryGpsDenied') || t('visitsLocationDenied') || 'Precisamos da sua localização para registar o país actual.',
          'error',
        );
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  };

  const currentCountryLabel = form.country_code
    ? (countryName(form.country_code, geoLang) || form.country || form.country_code)
    : '';

  /**
   * Frees the R2 object behind a picture the profile has stopped using. Scoped to this
   * user's own keys: /api/delete refuses anything else anyway, and the earliest uploads
   * (avatars/avatars/<random>.jpg) predate the per-user key layout, so they are left be.
   */
  const discardObject = async (url: string) => {
    const key = mediaKeyFromUrl(url);
    if (!key || !user || !key.includes(`/${user.id}/`)) return;
    try {
      await deleteFromR2(key);
    } catch (err) {
      console.warn('Could not remove the replaced profile picture:', err);
    }
  };

  const handlePick = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    const kind = picker;
    if (!file || !kind) return;
    // The avatar renders in a circle; the cartaz is the full-height backdrop behind the profile.
    const cropped = await requestCrop(file, kind === 'avatar' ? 'avatar' : 'poster');
    if (!cropped) return;
    try {
      setUploading(kind);
      const { url } = await uploadToR2('avatars', cropped);
      const field = kind === 'avatar' ? 'avatar_url' : 'poster_url';
      const replaced = form[field];
      set(field, url);
      // A fresh upload replaces a Canvas pick, not sits alongside it.
      if (kind === 'poster') set('poster_background_id', '');
      unsaved.current.add(url);
      // Replacing a picture picked moments ago and never saved: no row ever pointed at
      // it, so it goes now instead of waiting for a save that may not come.
      if (unsaved.current.delete(replaced)) void discardObject(replaced);
    } catch (err) {
      console.error('Error uploading image:', err);
      const detail = err instanceof Error ? err.message : '';
      // R2 entitlement (Cloudflare 10042) — storage is down, not a bad photo.
      if (/storage_unavailable|server error|r2|storage/i.test(detail)) {
        addToast(t('errorUploadingAvatarStorage') || 'Não foi possível guardar a fotografia (armazenamento indisponível). Tenta mais tarde.', 'error');
      } else {
        addToast(t('errorUploadingAvatar'), 'error');
      }
    } finally {
      setUploading(null);
    }
  };

  // A specialist is never anonymous (the owner, 2026-10-22): whoever owns a page keeps a name and
  // a photo. Said before any write, and the same line when the database refuses it anyway.
  const showIdentityRequired = () =>
    setIdentityError(t('specialistErrIdentityRequired') || 'Um especialista não pode ficar sem nome nem sem foto.');

  const handleSave = async () => {
    if (!user || !loaded) return;
    if (!dirty) {
      navigate('/profile');
      return;
    }
    if (ownsPage && !hasSpecialistIdentity({ full_name: form.full_name, avatar_url: form.avatar_url })) {
      showIdentityRequired();
      return;
    }
    const problem = specialistDirty ? specialistFormProblem(specialistForm) : null;
    if (problem) {
      setSpecialistError(t(problem) || 'Verifica os dados profissionais.');
      return;
    }
    setIdentityError(null);
    setSpecialistError(null);
    try {
      setSaving(true);
      // A PATCH of the changed columns only (src/lib/profileEditForm.ts). Columns the person
      // did not touch are not in `changes`, so nothing stale can be written over the row —
      // this is what used to erase the cartaz. The row comes back as the database now holds
      // it, and that row — not the form — decides which pictures are orphans below. When only
      // the professional facts changed there is no write, and the row as it was loaded stands
      // in: the orphan rule must never take the current picture for an orphan.
      let saved: { avatar_url?: string | null; poster_url?: string | null } = { avatar_url: loaded.avatar_url, poster_url: loaded.poster_url };
      if (profileDirty) {
        const { data, error } = await supabase
          .from('profiles')
          .update(changes)
          .eq('id', user.id)
          .select('avatar_url, poster_url')
          .single();
        if (error) throw error;
        saved = data;
        // What was just written is the row now: should the step below fail, a retry sends it no
        // second time, and the session already holds it — the header, the Hub and the page's
        // mirror draw from there — whatever the professional facts answer.
        setLoaded(form);
        await refreshProfile();
      }

      // Pictures the saved row no longer names — replaced, removed, or picked and then
      // abandoned during this visit — are referenced by nothing. Only after the write
      // succeeds: a failed save must leave the profile's current picture exactly where it
      // is. The search projection copies avatar_url, and its trigger ran inside this update.
      const orphans = orphanedProfileMedia({ loaded, unsaved: unsaved.current, saved });
      unsaved.current.clear();
      orphans.forEach((url) => void discardObject(url));

      // Then the professional facts, only the ones that changed, through their RPC. The page's
      // standing is untouched (owner's decision 5). A refusal is said in red under the group,
      // and the profile's own save above stands.
      if (specialistDirty) {
        try {
          await updateSpecialist(specialistChanges);
        } catch (err) {
          console.error('Error saving the specialist facts:', err);
          setSpecialistError(t(describeSpecialistError(err)) || 'Não foi possível guardar os dados profissionais.');
          return;
        }
        setSpecialistLoaded(specialistForm);
        await queryClient.invalidateQueries({ queryKey: ['business-profile', user.id] });
      }

      addToast(t('profileSavedSuccessfully'), 'success');
      navigate('/profile');
    } catch (err: any) {
      console.error('Error saving profile:', err);
      // The identity trigger (a page owner clearing the name or the photo) names its refusal.
      if (describeSpecialistError(err) === 'specialistErrIdentityRequired') showIdentityRequired();
      else if (err?.code === '23505' && err?.message?.includes('username')) addToast(t('usernameTaken'), 'error');
      // The database refused a place (profiles_geo_sync): a city outside its country, an unknown code.
      else if (err?.code === '23514' && /city_|country_code_/.test(String(err?.message))) addToast(t('geoPlaceRefused'), 'error');
      else addToast(t('errorSavingProfile'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleClose = () => {
    if (dirty && !window.confirm(t('discardChanges'))) return;
    // Leaving without saving: whatever was uploaded here is now referenced by nothing.
    unsaved.current.forEach((url) => void discardObject(url));
    unsaved.current.clear();
    navigate(-1);
  };

  const pickerValue = picker === 'poster' ? form.poster_url : form.avatar_url;
  const pickerPreview = picker === 'poster' && posterCanvasEntry
    ? resolveCanvasUrl(posterCanvasEntry, 'preview')
    : pickerValue;

  return (
    <div className="ui-page">
      <div className="ui-shell">
        <header className="ui-bar">
          <button type="button" className="ui-control" onClick={handleClose} aria-label={t('cancel')}>
            <X size={20} />
          </button>
          <h1>{t('editProfile')}</h1>
          <button
            type="button"
            className="ui-control ui-control--primary"
            onClick={handleSave}
            disabled={saving || !dirty}
            aria-label={t('saveChanges')}
          >
            {saving ? <Loader2 size={20} className="animate-spin" /> : <Check size={20} />}
          </button>
        </header>

        <section className="profile-edit-identity">
          <div className="profile-edit-avatar">
            <Avatar src={form.avatar_url} alt={form.full_name} userId={user?.id} className="h-full w-full rounded-full object-cover" />
            {uploading === 'avatar' && <div className="profile-edit-avatar-busy"><Loader2 size={24} className="animate-spin" /></div>}
          </div>
          <button type="button" className="ui-pill" onClick={() => setPicker('avatar')}>
            {t('addPhoto')}
          </button>
        </section>

        {identityError && (
          <p role="alert" className="flex items-start gap-2 pb-3 text-sm font-semibold text-error">
            <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            {identityError}
          </p>
        )}

        <section className="ui-card">
          <UiField label={t('fullName')}>
            <input value={form.full_name} onChange={(e) => set('full_name', e.target.value)} placeholder={t('fullName')} />
          </UiField>
          <UiField label={t('username')}>
            <input value={form.username} onChange={(e) => set('username', e.target.value)} placeholder={t('username')} />
          </UiField>
          <UiField label={t('profession')}>
            <input value={form.profession} onChange={(e) => set('profession', e.target.value)} placeholder={t('profession')} />
          </UiField>
          <UiField label={t('bio')}>
            <textarea rows={3} value={form.bio} onChange={(e) => set('bio', e.target.value)} placeholder={t('bio')} />
          </UiField>
        </section>

        <section className="ui-card">
          <button type="button" className="profile-edit-poster-row" onClick={() => setPicker('poster')}>
            <span className="ui-field-label">{t('posterImage')}</span>
            <span className="profile-edit-poster-thumb">
              {posterCanvasEntry
                ? <img src={mediaSrc(resolveCanvasUrl(posterCanvasEntry, 'thumb'))} alt={t('posterImage')} referrerPolicy="no-referrer" />
                : form.poster_url
                ? <img src={mediaSrc(form.poster_url)} alt={t('posterImage')} referrerPolicy="no-referrer" />
                : <ImagePlus size={18} />}
              {uploading === 'poster' && <span className="profile-edit-avatar-busy"><Loader2 size={18} className="animate-spin" /></span>}
            </span>
          </button>
          <p className="ui-card-hint">{t('posterHint')}</p>
        </section>

        <section className="ui-card">
          <UiField label={t('birthDate')}>
            <input type="date" value={form.birth_date} onChange={(e) => set('birth_date', e.target.value)} />
          </UiField>
          <UiField label={t('gender')}>
            <select value={form.gender} onChange={(e) => set('gender', e.target.value)}>
              <option value="">—</option>
              <option value="masculino">{t('male')}</option>
              <option value="feminino">{t('female')}</option>
            </select>
          </UiField>
        </section>

        <h2 className="ui-section-label">{t('placeOfOrigin')}</h2>
        <section className="ui-card">
          {placeFields('origin', t('originCountry'), t('originCity'))}
        </section>

        <h2 className="ui-section-label">{t('currentLocationLabel')}</h2>
        <section className="ui-card">
          <UiField label={t('currentCountry') || t('country')}>
            <button
              type="button"
              className={cn(
                'profile-edit-gps-country flex w-full items-center gap-3 rounded-xl border border-border bg-input px-3 py-3 text-left',
                locatingCurrent && 'opacity-70',
              )}
              onClick={detectCurrentCountry}
              disabled={locatingCurrent}
              aria-busy={locatingCurrent}
            >
              {locatingCurrent ? (
                <Loader2 size={20} className="shrink-0 animate-spin text-accent" aria-hidden="true" />
              ) : form.country_code ? (
                <CountryFlag code={form.country_code} emoji={flagEmoji(form.country_code)} size="sm" />
              ) : (
                <MapPin size={20} className="shrink-0 text-accent" aria-hidden="true" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-foreground">
                  {locatingCurrent
                    ? (t('currentCountryGpsLocating') || 'A detetar localização…')
                    : currentCountryLabel || (t('currentCountryGpsAction') || 'Tocar para registar com GPS')}
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {t('currentCountryGpsHint') || 'Liga o GPS e regista automaticamente um país da lista.'}
                </span>
              </span>
            </button>
          </UiField>
          <CityPicker
            label={t('currentCity')}
            countryCode={form.country_code}
            value={{ id: form.current_city_id, text: form.current_city }}
            language={geoLang}
            onChange={(next) => setForm((prev) => ({ ...prev, current_city_id: next.id, current_city: next.text }))}
          />
        </section>

        <h2 className="ui-section-label">{t('destination')}</h2>
        <section className="ui-card">
          {placeFields('destination', t('destinationCountry'))}
        </section>

        <h2 className="ui-section-label">{t('spokenLanguages')}</h2>
        <section className="ui-card ui-card--padded">
          <UiChips options={LANGUAGE_OPTIONS} selected={form.spoken_languages} onToggle={(v) => toggle('spoken_languages', v)} renderLabel={(v) => spokenLanguageLabel(v, t)} />
        </section>

        <h2 className="ui-section-label">{t('areaOfInterest')}</h2>
        <section className="ui-card ui-card--padded">
          <UiChips options={INTEREST_OPTIONS} selected={form.interests} onToggle={(v) => toggle('interests', v)} renderLabel={(v) => t(v)} />
        </section>

        {/* The specialist's professional facts — the page is this profile; its name, photo,
            cartaz and bio are the ones above. Only for someone who owns a page. */}
        {ownsPage && (
          <>
            <h2 ref={specialistAnchor} id="especialista" className="ui-section-label">{t('specialistSection') || 'Especialista'}</h2>
            <section className="ui-card ui-card--padded">
              <p className="ui-row-desc mb-3">
                {t('specialistIdentityHint') || 'Um especialista nunca é anónimo: a tua página usa o nome, a fotografia e o cartaz do teu perfil, e nenhum deles pode ficar vazio.'}
              </p>
              <p className="ui-field-label ui-field-label--inline mb-2">
                {t('categories') || 'Categorias'} · {specialistForm.categories.length}/{SPECIALIST_CATEGORIES_MAX}
              </p>
              <UiChips
                options={CATEGORY_OPTIONS}
                selected={specialistForm.categories}
                onToggle={toggleCategory}
                renderLabel={(v) => t(v) || v}
                label={t('categories') || 'Categorias'}
              />
            </section>
            <section className="ui-card">
              <UiField label={t('continent')}>
                <select value={specialistForm.continent_id} onChange={(e) => pickSpecialistContinent(e.target.value)}>
                  <option value="">{t('selectContinent')}</option>
                  {continents.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
                </select>
              </UiField>
              <UiField label={t('country')}>
                <select value={specialistForm.country_id} disabled={!specialistForm.continent_id} onChange={(e) => setSpecialist('country_id', e.target.value)}>
                  <option value="">{t('selectCountry')}</option>
                  {countries.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
                </select>
              </UiField>
              <UiField label={t('fullAddress')}>
                <input value={specialistForm.address} maxLength={200} onChange={(e) => setSpecialist('address', e.target.value)} placeholder={t('streetAddressPlaceholder')} />
              </UiField>
              <UiField label={t('emailContact')}>
                <input type="email" inputMode="email" autoComplete="email" value={specialistForm.email} onChange={(e) => setSpecialist('email', e.target.value)} placeholder={t('businessEmailPlaceholder')} />
              </UiField>
              <UiField label={t('phoneContact')}>
                <input type="tel" inputMode="tel" autoComplete="tel" value={specialistForm.phone} onChange={(e) => setSpecialist('phone', e.target.value)} placeholder="+351 912 345 678" />
              </UiField>
            </section>
            {specialistError && (
              <p role="alert" className="flex items-start gap-2 pb-3 text-sm font-semibold text-error">
                <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                {specialistError}
              </p>
            )}
          </>
        )}
      </div>

      {picker && (
        <div className="profile-edit-picker" role="dialog" aria-modal="true">
          <div className="profile-edit-picker-bar">
            <button type="button" className="ui-control" onClick={() => setPicker(null)} aria-label={t('close')}>
              <X size={20} />
            </button>
            <div className="ui-segmented">
              <button type="button" aria-pressed={picker === 'avatar'} onClick={() => setPicker('avatar')}>{t('avatar')}</button>
              <button type="button" aria-pressed={picker === 'poster'} onClick={() => setPicker('poster')}>{t('posterImage')}</button>
            </div>
            <span className="ui-control-spacer" aria-hidden="true" />
          </div>

          <h2>{picker === 'poster' ? t('choosePoster') : t('chooseAvatar')}</h2>

          <div className={cn('profile-edit-preview', picker === 'poster' && 'profile-edit-preview--poster')}>
            {pickerPreview
              ? <img src={mediaSrc(pickerPreview)} alt="" referrerPolicy="no-referrer" />
              : <ImagePlus size={30} />}
          </div>

          <div className="profile-edit-picker-actions flex-nowrap items-center">
            <button
              type="button"
              aria-label={t('photosSource')}
              title={t('photosSource')}
              className="ui-pill !h-6 !w-6 shrink-0 !gap-0 !p-0 !fs-11 !font-bold !leading-none sm:!w-auto sm:!gap-1 sm:!px-2"
              onClick={() => fileInput.current?.click()}
            >
              <ImagePlus size={13} className="shrink-0" />
              <span className="hidden whitespace-nowrap sm:inline">{t('photosSource')}</span>
            </button>
            {(pickerValue || (picker === 'poster' && form.poster_background_id)) && (
              <button
                type="button"
                aria-label={t('removeImage')}
                title={t('removeImage')}
                className="ui-pill !h-6 !w-6 shrink-0 !gap-0 !p-0 !fs-11 !font-bold !leading-none sm:!w-auto sm:!gap-1 sm:!px-2"
                onClick={() => {
                  set(picker === 'poster' ? 'poster_url' : 'avatar_url', '');
                  if (picker === 'poster') set('poster_background_id', '');
                }}
              >
                <Trash2 size={13} className="shrink-0" />
                <span className="hidden whitespace-nowrap sm:inline">{t('removeImage')}</span>
              </button>
            )}
          </div>

          {picker === 'poster' && (
            <button
              type="button"
              className="ui-pill ui-pill--keep-label w-full"
              onClick={() => setShowCanvasPicker(true)}
            >
              <Images size={16} />
              {t('useCanvasBackground')}
            </button>
          )}
        </div>
      )}

      <input ref={fileInput} type="file" accept="image/*" className="hidden" onChange={handlePick} />
      {cropper}

      {/* The cartaz is always 9:16 — same frame the story composer's picker uses. */}
      <CanvasPicker
        open={showCanvasPicker}
        value={form.poster_background_id || null}
        onSelect={(id) => {
          set('poster_background_id', id ?? '');
          // A Canvas pick replaces an upload, not sits alongside it — same
          // mutual-exclusivity rule the post/story composers already use.
          if (id) {
            const replaced = form.poster_url;
            set('poster_url', '');
            if (unsaved.current.delete(replaced)) void discardObject(replaced);
          }
        }}
        onClose={() => setShowCanvasPicker(false)}
        frame="story"
      />
    </div>
  );
}
