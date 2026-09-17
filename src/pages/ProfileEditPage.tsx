import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Check, ImagePlus, Loader2, Trash2, X } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { useImageCropper } from '../components/useImageCropper';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { fetchContinents, fetchCountriesByContinent } from '../lib/referenceGeo';
import { uploadToR2 } from '../lib/storage';
import { queryKeys } from '../lib/queryKeys';
import { cn } from '../lib/utils';
import './profileEdit.css';

const LANGUAGE_OPTIONS = ['Português', 'Inglês', 'Francês', 'Espanhol', 'Árabe', 'Mandarim', 'Suaíli', 'Lingala', 'Africâner'];

const INTEREST_OPTIONS = [
  'interestEmployment', 'interestStudy', 'interestTourism', 'interestInvestment',
  'interestEntrepreneurship', 'interestImmigration', 'interestFamily', 'interestBusiness',
  'interestTechnology', 'interestOther',
];

const EMPTY_FORM = {
  full_name: '', username: '', avatar_url: '', poster_url: '', bio: '', profession: '',
  birth_date: '', gender: '', continent: '', country: '', current_city: '',
  origin_continent: '', origin_country: '', origin_city: '',
  spoken_languages: [] as string[], interests: [] as string[],
};

type Form = typeof EMPTY_FORM;
type ImageKind = 'avatar' | 'poster';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="profile-edit-field">
      <span className="profile-edit-field-label">{label}</span>
      {children}
    </label>
  );
}

function Chips({ options, selected, onToggle, renderLabel }: {
  options: string[]; selected: string[]; onToggle: (value: string) => void; renderLabel: (value: string) => string;
}) {
  return (
    <div className="profile-edit-chips">
      {options.map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={selected.includes(value)}
          onClick={() => onToggle(value)}
          className={cn('profile-edit-chip', selected.includes(value) && 'profile-edit-chip--on')}
        >
          {renderLabel(value)}
          {selected.includes(value) && <Check size={13} />}
        </button>
      ))}
    </div>
  );
}

export function ProfileEditPage() {
  const { t } = useLanguage();
  const { user, profile, refreshProfile } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { requestCrop, cropper } = useImageCropper();
  const fileInput = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const [loaded, setLoaded] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [picker, setPicker] = useState<ImageKind | null>(null);
  const [uploading, setUploading] = useState<ImageKind | null>(null);

  const [continents, setContinents] = useState<any[]>([]);
  const [countries, setCountries] = useState<any[]>([]);
  const [originCountries, setOriginCountries] = useState<any[]>([]);

  useEffect(() => {
    if (!profile) return;
    const next: Form = {
      full_name: profile.full_name || '', username: profile.username || '',
      avatar_url: profile.avatar_url || '', poster_url: profile.poster_url || '',
      bio: profile.bio || '', profession: profile.profession || '',
      birth_date: profile.birth_date || '', gender: profile.gender || '',
      continent: profile.continent || '', country: profile.country || '',
      current_city: profile.current_city || '',
      origin_continent: profile.origin_continent || '', origin_country: profile.origin_country || '',
      origin_city: profile.origin_city || '',
      spoken_languages: profile.spoken_languages || [], interests: profile.interests || [],
    };
    setForm(next);
    setLoaded(next);
  }, [profile]);

  useEffect(() => {
    let alive = true;
    fetchContinents()
      .then(async (list) => {
        if (!alive) return;
        setContinents(list);
        const current = list.find((c: any) => c.name === profile?.continent);
        const origin = list.find((c: any) => c.name === profile?.origin_continent);
        if (current) setCountries(await fetchCountriesByContinent(current.id));
        if (origin) setOriginCountries(await fetchCountriesByContinent(origin.id));
      })
      .catch((err) => console.error('Error loading geography:', err));
    return () => { alive = false; };
  }, [profile?.continent, profile?.origin_continent]);

  const dirty = useMemo(
    () => !!loaded && JSON.stringify(loaded) !== JSON.stringify(form),
    [loaded, form],
  );

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((prev) => ({ ...prev, [key]: value }));

  const toggle = (key: 'spoken_languages' | 'interests', value: string) =>
    setForm((prev) => ({
      ...prev,
      [key]: prev[key].includes(value) ? prev[key].filter((v) => v !== value) : [...prev[key], value],
    }));

  const pickContinent = async (kind: 'current' | 'origin', name: string) => {
    const match = continents.find((c: any) => c.name === name);
    if (kind === 'current') {
      setForm((prev) => ({ ...prev, continent: name, country: '' }));
      setCountries(match ? await fetchCountriesByContinent(match.id) : []);
    } else {
      setForm((prev) => ({ ...prev, origin_continent: name, origin_country: '' }));
      setOriginCountries(match ? await fetchCountriesByContinent(match.id) : []);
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
      set(kind === 'avatar' ? 'avatar_url' : 'poster_url', url);
    } catch (err) {
      console.error('Error uploading image:', err);
      addToast(t('errorUploadingAvatar'), 'error');
    } finally {
      setUploading(null);
    }
  };

  const handleSave = async () => {
    if (!user) return;
    try {
      setSaving(true);
      const { error } = await supabase
        .from('profiles')
        .update({
          ...form,
          // "date" and unique-constrained columns reject '' — unset means null, not empty string.
          birth_date: form.birth_date || null,
          username: form.username || null,
        })
        .eq('id', user.id);
      if (error) throw error;
      await refreshProfile();
      queryClient.invalidateQueries({ queryKey: queryKeys.profiles.detail(user.id) });
      addToast(t('profileSavedSuccessfully'), 'success');
      navigate('/profile');
    } catch (err: any) {
      console.error('Error saving profile:', err);
      if (err?.code === '23505' && err?.message?.includes('username')) addToast(t('usernameTaken'), 'error');
      else addToast(t('errorSavingProfile'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleClose = () => {
    if (dirty && !window.confirm(t('discardChanges'))) return;
    navigate(-1);
  };

  const pickerValue = picker === 'poster' ? form.poster_url : form.avatar_url;

  return (
    <div className="profile-edit-page">
      <div className="profile-edit-shell">
        <header className="profile-edit-bar">
          <button type="button" className="profile-edit-control" onClick={handleClose} aria-label={t('cancel')}>
            <X size={20} />
          </button>
          <h1>{t('editProfile')}</h1>
          <button
            type="button"
            className="profile-edit-control profile-edit-control--confirm"
            onClick={handleSave}
            disabled={saving || !dirty}
            aria-label={t('saveChanges')}
          >
            {saving ? <Loader2 size={20} className="animate-spin" /> : <Check size={20} />}
          </button>
        </header>

        <section className="profile-edit-identity">
          <div className="profile-edit-avatar">
            <Avatar src={form.avatar_url} alt={form.full_name} className="h-full w-full rounded-full object-cover" />
            {uploading === 'avatar' && <div className="profile-edit-avatar-busy"><Loader2 size={24} className="animate-spin" /></div>}
          </div>
          <button type="button" className="profile-edit-pill" onClick={() => setPicker('avatar')}>
            {t('addPhoto')}
          </button>
        </section>

        <section className="profile-edit-card">
          <Field label={t('fullName')}>
            <input value={form.full_name} onChange={(e) => set('full_name', e.target.value)} placeholder={t('fullName')} />
          </Field>
          <Field label={t('username')}>
            <input value={form.username} onChange={(e) => set('username', e.target.value)} placeholder={t('username')} />
          </Field>
          <Field label={t('profession')}>
            <input value={form.profession} onChange={(e) => set('profession', e.target.value)} placeholder={t('profession')} />
          </Field>
          <Field label={t('bio')}>
            <textarea rows={3} value={form.bio} onChange={(e) => set('bio', e.target.value)} placeholder={t('bio')} />
          </Field>
        </section>

        <section className="profile-edit-card">
          <button type="button" className="profile-edit-poster-row" onClick={() => setPicker('poster')}>
            <span className="profile-edit-field-label">{t('posterImage')}</span>
            <span className="profile-edit-poster-thumb">
              {form.poster_url
                ? <img src={form.poster_url} alt={t('posterImage')} referrerPolicy="no-referrer" />
                : <ImagePlus size={18} />}
              {uploading === 'poster' && <span className="profile-edit-avatar-busy"><Loader2 size={18} className="animate-spin" /></span>}
            </span>
          </button>
          <p className="profile-edit-hint">{t('posterHint')}</p>
        </section>

        <section className="profile-edit-card">
          <Field label={t('birthDate')}>
            <input type="date" value={form.birth_date} onChange={(e) => set('birth_date', e.target.value)} />
          </Field>
          <Field label={t('gender')}>
            <select value={form.gender} onChange={(e) => set('gender', e.target.value)}>
              <option value="">—</option>
              <option value="masculino">{t('male')}</option>
              <option value="feminino">{t('female')}</option>
            </select>
          </Field>
        </section>

        <h2 className="profile-edit-heading">{t('placeOfOrigin')}</h2>
        <section className="profile-edit-card">
          <Field label={t('continent')}>
            <select value={form.origin_continent} onChange={(e) => pickContinent('origin', e.target.value)}>
              <option value="">{t('selectContinent')}</option>
              {continents.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
            </select>
          </Field>
          <Field label={t('originCountry')}>
            <select value={form.origin_country} disabled={!form.origin_continent} onChange={(e) => set('origin_country', e.target.value)}>
              <option value="">{t('selectCountry')}</option>
              {originCountries.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
            </select>
          </Field>
          <Field label={t('originCity')}>
            <input value={form.origin_city} onChange={(e) => set('origin_city', e.target.value)} placeholder={t('originCity')} />
          </Field>
        </section>

        <h2 className="profile-edit-heading">{t('currentLocationLabel')}</h2>
        <section className="profile-edit-card">
          <Field label={t('continent')}>
            <select value={form.continent} onChange={(e) => pickContinent('current', e.target.value)}>
              <option value="">{t('selectContinent')}</option>
              {continents.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
            </select>
          </Field>
          <Field label={t('country')}>
            <select value={form.country} disabled={!form.continent} onChange={(e) => set('country', e.target.value)}>
              <option value="">{t('selectCountry')}</option>
              {countries.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
            </select>
          </Field>
          <Field label={t('currentCity')}>
            <input value={form.current_city} onChange={(e) => set('current_city', e.target.value)} placeholder={t('currentCity')} />
          </Field>
        </section>

        <h2 className="profile-edit-heading">{t('spokenLanguages')}</h2>
        <section className="profile-edit-card profile-edit-card--chips">
          <Chips options={LANGUAGE_OPTIONS} selected={form.spoken_languages} onToggle={(v) => toggle('spoken_languages', v)} renderLabel={(v) => v} />
        </section>

        <h2 className="profile-edit-heading">{t('areaOfInterest')}</h2>
        <section className="profile-edit-card profile-edit-card--chips">
          <Chips options={INTEREST_OPTIONS} selected={form.interests} onToggle={(v) => toggle('interests', v)} renderLabel={(v) => t(v)} />
        </section>
      </div>

      {picker && (
        <div className="profile-edit-picker" role="dialog" aria-modal="true">
          <div className="profile-edit-picker-bar">
            <button type="button" className="profile-edit-control" onClick={() => setPicker(null)} aria-label={t('close')}>
              <X size={20} />
            </button>
            <div className="profile-edit-segmented">
              <button type="button" aria-pressed={picker === 'avatar'} onClick={() => setPicker('avatar')}>{t('avatar')}</button>
              <button type="button" aria-pressed={picker === 'poster'} onClick={() => setPicker('poster')}>{t('posterImage')}</button>
            </div>
            <span className="profile-edit-control-spacer" aria-hidden="true" />
          </div>

          <h2>{picker === 'poster' ? t('choosePoster') : t('chooseAvatar')}</h2>

          <div className={cn('profile-edit-preview', picker === 'poster' && 'profile-edit-preview--poster')}>
            {pickerValue
              ? <img src={pickerValue} alt="" referrerPolicy="no-referrer" />
              : <ImagePlus size={30} />}
          </div>

          <div className="profile-edit-picker-actions">
            <button type="button" className="profile-edit-pill" onClick={() => fileInput.current?.click()}>
              <ImagePlus size={16} />{t('photosSource')}
            </button>
            {pickerValue && (
              <button
                type="button"
                className="profile-edit-pill profile-edit-pill--danger"
                onClick={() => set(picker === 'poster' ? 'poster_url' : 'avatar_url', '')}
              >
                <Trash2 size={16} />{t('removeImage')}
              </button>
            )}
          </div>
        </div>
      )}

      <input ref={fileInput} type="file" accept="image/*" className="hidden" onChange={handlePick} />
      {cropper}
    </div>
  );
}
