import { useEffect, useRef, useState, type ComponentType } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ChevronRight, ImagePlus, MapPin, Tags } from 'lucide-react';
import { countryByName, fetchContinents, fetchCountriesByContinent, type GeoRow } from '../lib/referenceGeo';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { useHubBusinessProfile } from '../lib/professionalHub';
import { SPECIALIST_CATEGORIES, SPECIALIST_CATEGORIES_MAX } from '../lib/specialistCategories';
import { EMPTY_SPECIALIST_EDIT_FORM, type SpecialistEditForm } from '../lib/specialistEditForm';
import { describeSpecialistError, registerSpecialist } from '../lib/specialistProfile';
import {
  REGISTRATION_STEPS, SPECIALIST_EMAIL_RE, SPECIALIST_PHONE_RE, hasSpecialistIdentity, registrationInput, registrationStepComplete,
  specialistFormProblem, withCategoryToggled, type RegistrationStep,
} from '../lib/specialistRegistration';
import {
  SPECIALIST_MIN_COMPANIONS,
  hasCompanionsForSpecialist,
} from '../lib/specialistCompanions';
import { useCanvasEntry } from '../hooks/useCanvasCatalog';
import { useSectionScreen } from '../hooks/useSectionScreen';
import { useAccompanyRelationship } from '../hooks/useAccompanyRelationship';
import { resolveCanvasUrl } from '../lib/canvas/catalog';
import { Avatar } from '../components/Avatar';
import { CompanionsGate } from '../components/CompanionsGate';
import { PageHeader } from '../components/ui/PageHeader';
import { SettingsSkeleton } from '../components/ui/Skeleton';
import { UiChips } from '../components/ui/Surface';
import '../components/ui/listRows.css';
import './screenLists.css';
import { mediaSrc } from '../lib/platform';
import { useGoBack, useScreenBack } from '../hooks/useGoBack';

/**
 * "Tornar-me especialista": the person's own profile becomes their specialist page (one person,
 * one profile — the owner, 2026-10-22). Nothing here asks for a name, a photo, a cartaz or a
 * bio: the first screen only shows the profile's, with the way to the editor, and the database
 * copies them onto the page. What the registration adds are the professional facts — the
 * categories, where the person works and how clients reach them — through specialist_register,
 * which refuses a profile without a name or a photo (a specialist is never anonymous) and
 * leaves the page pending until HIMMIH staff approve it; the notice lives on the profile.
 *
 * Laid out as Settings is (the owner, 2026-11-01): a list — the profile, then one row per topic with
 * what it holds so far — and a screen for each row, addressed by ?section= (the registration's steps).
 * What was typed stays while the person moves between screens; leaving the page asks first.
 */

const CATEGORY_OPTIONS = [...SPECIALIST_CATEGORIES];

export function RegisterBusinessPage() {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { session, sessionLoading, user, profile, loading: accountLoading } = useAuth();
  const page = useHubBusinessProfile();
  const { data: posterCanvasEntry } = useCanvasEntry(profile?.poster_background_id || null);
  const [screen, openScreen] = useSectionScreen(REGISTRATION_STEPS);
  const screenBack = useScreenBack();
  const goBack = useGoBack('/profile');

  const [form, setForm] = useState<SpecialistEditForm>(EMPTY_SPECIALIST_EDIT_FORM);
  const [continents, setContinents] = useState<GeoRow[]>([]);
  const [countries, setCountries] = useState<GeoRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const stepLabels: Record<RegistrationStep, string> = {
    identity: t('specialistStepIdentity') || 'Identidade',
    categories: t('categories') || 'Categorias',
    location: t('locationAndContact') || 'Localização e contacto',
    review: t('reviewAndSubmit') || 'Revisão e envio',
  };
  const identityComplete = hasSpecialistIdentity(profile);
  const accompanyRel = useAccompanyRelationship(user?.id, 'register-business', { includeCounts: Boolean(user?.id) });
  const companionsEnough = hasCompanionsForSpecialist(accompanyRel.companionCount);
  const stepComplete = (which: RegistrationStep) => registrationStepComplete(which, { identity: profile, form });
  /** Something was typed or chosen here — leaving the page would lose it. */
  const dirty = form.categories.length > 0 || Boolean(form.address.trim() || form.email.trim() || form.phone.trim());

  // One page per person: whoever already has one (in any state) is sent to the profile, where
  // its notice and the Hub live. Said once, however many times the row re-renders.
  const redirected = useRef(false);
  useEffect(() => {
    if (!page.data || redirected.current) return;
    redirected.current = true;
    addToast(t('specialistErrAlreadyRegistered') || 'Já estás registado como especialista.', 'info');
    navigate('/profile', { replace: true });
  }, [page.data]);

  // The reference lists: one request for the tab (lib/referenceGeo), the countries filtered locally.
  useEffect(() => {
    let alive = true;
    void fetchContinents().then((rows) => { if (alive) setContinents(rows); });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (!form.continent_id) {
      setCountries([]);
      return;
    }
    let alive = true;
    void fetchCountriesByContinent(form.continent_id).then((rows) => { if (alive) setCountries(rows); });
    return () => { alive = false; };
  }, [form.continent_id]);

  // The profile already says where the person lives: the place starts there, when the
  // stored country name matches a reference row, and only while nothing was chosen yet.
  const profileCountry: unknown = profile?.country;
  useEffect(() => {
    if (typeof profileCountry !== 'string' || !profileCountry) return;
    let alive = true;
    void countryByName(profileCountry).then((row) => {
      if (!alive || !row) return;
      setForm((prev) => (prev.continent_id || prev.country_id ? prev : { ...prev, continent_id: row.continent_id ?? '', country_id: row.id }));
    });
    return () => { alive = false; };
  }, [profileCountry]);

  const set = <K extends keyof SpecialistEditForm>(key: K, value: SpecialistEditForm[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  /** A new continent leaves no country of the old one behind. */
  const pickContinent = (continentId: string) =>
    setForm((prev) => (prev.continent_id === continentId ? prev : { ...prev, continent_id: continentId, country_id: '' }));

  const toggleCategory = (key: string) => {
    const next = withCategoryToggled(form.categories, key);
    if (!next) {
      addToast(t('maxCategoriesReached') || `Podes escolher no máximo ${SPECIALIST_CATEGORIES_MAX} categorias.`, 'warning');
      return;
    }
    set('categories', next);
  };

  const open = (next: RegistrationStep | null) => {
    setError(null);
    openScreen(next);
  };

  /** Back from the list leaves the page: what was typed is a draft, so asks first. */
  const leavePage = () => {
    if (dirty && !window.confirm(t('discardChanges'))) return;
    goBack();
  };

  const submit = async () => {
    if (!user || submitting || !stepComplete('review')) return;
    if (!hasCompanionsForSpecialist(accompanyRel.companionCount)) {
      setError(t('specialistErrCompanionsInsufficient') || 'Precisas de pelo menos 15 companheiros para te tornares especialista.');
      return;
    }
    const problem = specialistFormProblem(form);
    if (problem) {
      setError(t(problem) || 'Verifica os dados antes de enviar.');
      return;
    }
    try {
      setSubmitting(true);
      setError(null);
      await registerSpecialist(registrationInput(form));
      // The profile and the Hub read the page through this key: the new, pending page is theirs
      // now. The guard above would greet that row as "already registered" while this page is
      // still mounted — it is this registration, so the guard is told before the row arrives.
      redirected.current = true;
      await queryClient.invalidateQueries({ queryKey: ['business-profile', user.id] });
      addToast(t('businessRegistrationSuccess') || 'Pedido enviado. A tua página de especialista está em análise pela equipa HIMMIH TRIP.', 'success');
      navigate('/profile');
    } catch (err) {
      console.error('Error registering as a specialist:', err);
      setError(t(describeSpecialistError(err)) || 'Não foi possível concluir. Tenta novamente.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!sessionLoading && !session) {
    return <Navigate to="/auth" replace state={{ from: location }} />;
  }
  // The gate below reads the profile and the page row: neither is known until both have loaded.
  if (sessionLoading || accountLoading || page.isPending || page.data) {
    return (
      <div className="ui-page min-h-screen bg-background">
        <SettingsSkeleton />
      </div>
    );
  }

  const title = t('registerBusinessTitle') || 'Tornar-me especialista';
  const identityHint = t('specialistIdentityHint')
    || 'Um especialista nunca é anónimo: a tua página usa o nome, a fotografia e o cartaz do teu perfil, e nenhum deles pode ficar vazio.';
  // The reference ids are numbers in the payload and strings in the form: compared as text.
  const continentName = continents.find((row) => String(row.id) === String(form.continent_id))?.name ?? '';
  const countryName = countries.find((row) => String(row.id) === String(form.country_id))?.name ?? '';
  const posterSrc = posterCanvasEntry ? resolveCanvasUrl(posterCanvasEntry, 'thumb') : profile?.poster_url || '';
  // The shape of a contact is said as it is typed (the rest of the form is said by what the rows hold).
  const email = form.email.trim();
  const phone = form.phone.trim();
  const contactProblem = Boolean(email && !SPECIALIST_EMAIL_RE.test(email)) || Boolean(phone && !SPECIALIST_PHONE_RE.test(phone));

  const errorLine = error && (
    <p role="alert" className="px-1 text-sm font-semibold text-error">{error}</p>
  );

  /** The profile's own name, picture, profession and cartaz, as the page will show them. */
  const identityRow = (
    <div className="ui-list-row">
      <span className="settings-avatar"><Avatar src={profile?.avatar_url} alt={profile?.full_name || ''} userId={profile?.id} className="w-full h-full" /></span>
      <span className="ui-list-main">
        <span className="ui-list-title settings-name">{profile?.full_name || ''}</span>
        {profile?.profession && <span className="ui-list-desc">{profile.profession}</span>}
      </span>
      <span className="ui-row-thumb" aria-hidden={posterSrc ? undefined : true}>
        {posterSrc
          ? <img src={mediaSrc(posterSrc)} alt={t('posterImage') || 'Cartaz'} referrerPolicy="no-referrer" />
          : <ImagePlus size={16} aria-hidden="true" />}
      </span>
    </div>
  );

  /** A fact the review lists: the label, and what was chosen on the right. */
  const factRow = (label: string, value: string) => (
    <div className="ui-list-row">
      <span className="ui-list-main ui-list-title">{label}</span>
      <span className="ui-list-value ui-list-value--quiet">{value}</span>
    </div>
  );

  const topicRow = (icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>, step: RegistrationStep, value: string) => {
    const Icon = icon;
    return (
      <button type="button" className="ui-list-row" onClick={() => open(step)}>
        <Icon className="ui-list-icon" aria-hidden />
        <span className="ui-list-main ui-list-title">{stepLabels[step]}</span>
        {value && <span className="ui-list-value ui-list-value--quiet">{value}</span>}
        <ChevronRight className="ui-list-chevron" aria-hidden="true" />
      </button>
    );
  };

  return (
    <div className="ui-page min-h-screen bg-background text-foreground pb-20">
      <div className="ui-shell settings-shell screen-list">
        {screen === null || page.isError || !identityComplete || !companionsEnough
          ? <PageHeader showOnMobile onBack={leavePage} title={title} />
          : <PageHeader showOnMobile onBack={() => screenBack(() => open(null))} title={stepLabels[screen]} />}

        {page.isError ? (
          <section className="ui-card ui-card--padded" role="alert">
            <p className="text-sm font-semibold text-error">{t('hubLoadError') || 'Não foi possível carregar os dados. Tenta novamente.'}</p>
            <button type="button" className="ui-pill mt-3" onClick={() => void page.refetch()}>{t('retry') || 'Tentar novamente'}</button>
          </section>
        ) : !identityComplete ? (
          // A specialist is never anonymous: without a name and a photo there is no form, only the way to add them.
          <div className="ui-list-page">
            <section>
              <h2 className="ui-list-heading">{t('completeYourProfile') || 'Completa o teu perfil'}</h2>
              <div className="ui-card">
                <div className="ui-list-row ui-list-notice">
                  <span className="ui-list-main ui-list-desc">
                    {t('completeProfileToBecomeSpecialist') || 'Para te tornares especialista, o teu perfil precisa de um nome e de uma fotografia.'}
                  </span>
                </div>
                {identityRow}
              </div>
            </section>
            <nav className="ui-card" aria-label={t('editProfile') || 'Editar perfil'}>
              <button type="button" className="ui-list-row" onClick={() => navigate('/profile/edit')}>
                <span className="ui-list-main ui-list-title">{t('editProfile') || 'Editar perfil'}</span>
                <ChevronRight className="ui-list-chevron" aria-hidden="true" />
              </button>
            </nav>
          </div>
        ) : !companionsEnough && user ? (
          <div className="ui-list-page">
            <section>
              <h2 className="ui-list-heading">{t('specialistCompanionsGateTitle') || 'Precisas de mais companheiros'}</h2>
              <div className="ui-card ui-card--padded">
                <CompanionsGate
                  kind="specialist"
                  companions={accompanyRel.companionCount}
                  min={SPECIALIST_MIN_COMPANIONS}
                  userId={user.id}
                />
              </div>
            </section>
          </div>
        ) : screen === null ? (
          <div className="ui-list-page">
            <p className="ui-page-lead text-sm font-semibold text-muted-foreground">
              {t('specialistIntro') || 'Acrescenta ao teu perfil os serviços, a agenda, as avaliações e o selo de especialista. A equipa HIMMIH TRIP analisa o pedido antes de a página ficar pública.'}
            </p>

            <section className="ui-card">
              <button type="button" className="ui-list-row" onClick={() => open('identity')}>
                <span className="settings-avatar"><Avatar src={profile?.avatar_url} alt={profile?.full_name || ''} userId={profile?.id} className="w-full h-full" /></span>
                <span className="ui-list-main">
                  <span className="ui-list-title settings-name">{profile?.full_name || ''}</span>
                  <span className="ui-list-desc">{profile?.profession || stepLabels.identity}</span>
                </span>
                <ChevronRight className="ui-list-chevron" aria-hidden="true" />
              </button>
            </section>

            <section>
              <h2 className="ui-list-heading">{t('registerAsSpecialist') || 'Registar como especialista'}</h2>
              <nav className="ui-card" aria-label={t('registerAsSpecialist') || 'Registar como especialista'}>
                {topicRow(Tags, 'categories', form.categories.length ? `${form.categories.length}/${SPECIALIST_CATEGORIES_MAX}` : '')}
                {topicRow(MapPin, 'location', countryName)}
                {topicRow(CheckCircle2, 'review', '')}
              </nav>
            </section>
          </div>
        ) : (
          <>
            {screen === 'identity' && (
              <>
                {/* Read only: the page is the profile. Changing any of this is editing the profile. */}
                <div className="ui-card">{identityRow}</div>
                <p className="ui-card-hint">{identityHint}</p>
                <nav className="ui-card" aria-label={t('editProfile') || 'Editar perfil'}>
                  <button type="button" className="ui-list-row" onClick={() => navigate('/profile/edit')}>
                    <span className="ui-list-main ui-list-title">{t('editProfile') || 'Editar perfil'}</span>
                    <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                  </button>
                </nav>
              </>
            )}

            {screen === 'categories' && (
              <>
                <div className="ui-list-heading-row">
                  <h2 className="ui-list-heading">{t('categories') || 'Categorias'} *</h2>
                  <span className="ui-list-value--quiet">{form.categories.length}/{SPECIALIST_CATEGORIES_MAX}</span>
                </div>
                <div className="ui-card ui-card--padded">
                  <UiChips
                    options={CATEGORY_OPTIONS}
                    selected={form.categories}
                    onToggle={toggleCategory}
                    renderLabel={(key) => t(key) || key}
                    label={t('categories') || 'Categorias'}
                  />
                </div>
                <p className="ui-card-hint">{t('selectMultiple') || 'selecionar múltiplos'} - max {SPECIALIST_CATEGORIES_MAX}</p>
              </>
            )}

            {screen === 'location' && (
              <>
                <div className="ui-card">
                  <label className="ui-field">
                    <span className="ui-field-label">{t('continent') || 'Continente'} *</span>
                    <select id="specialist-continent" value={form.continent_id} onChange={(e) => pickContinent(e.target.value)}>
                      <option value="">{t('selectContinent') || 'Selecionar continente'}</option>
                      {continents.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
                    </select>
                  </label>
                  <label className="ui-field">
                    <span className="ui-field-label">{t('country') || 'País'} *</span>
                    <select id="specialist-country" value={form.country_id} disabled={!form.continent_id} onChange={(e) => set('country_id', e.target.value)}>
                      <option value="">{t('selectCountry') || 'Selecionar país'}</option>
                      {countries.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
                    </select>
                  </label>
                  <label className="ui-field">
                    <span className="ui-field-label">{t('fullAddress') || 'Morada'}</span>
                    <input
                      id="specialist-address"
                      type="text"
                      value={form.address}
                      maxLength={200}
                      onChange={(e) => set('address', e.target.value)}
                      placeholder={t('streetAddressPlaceholder') || 'Rua das Camélias, 123...'}
                    />
                  </label>
                </div>

                <h2 className="ui-list-heading">{t('professionalContacts') || 'Contactos profissionais'}</h2>
                <div className="ui-card">
                  <label className="ui-field">
                    <span className="ui-field-label">{t('emailContact') || 'Email de contacto'}</span>
                    <input
                      id="specialist-email"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      value={form.email}
                      onChange={(e) => set('email', e.target.value)}
                      placeholder={t('businessEmailPlaceholder') || 'contacto@exemplo.com'}
                    />
                  </label>
                  <label className="ui-field">
                    <span className="ui-field-label">{t('phoneContact') || 'Telefone de contacto'}</span>
                    <input
                      id="specialist-phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      value={form.phone}
                      onChange={(e) => set('phone', e.target.value)}
                      placeholder="+351 912 345 678"
                    />
                  </label>
                </div>
                {contactProblem && <p role="alert" className="px-1 text-sm font-semibold text-error">{t('specialistErrContact')}</p>}
              </>
            )}

            {screen === 'review' && (
              <>
                <p className="ui-card-hint">{t('reviewDesc') || ''}</p>

                <div className="ui-list-heading-row">
                  <h2 className="ui-list-heading">{stepLabels.identity}</h2>
                </div>
                <div className="ui-card">{identityRow}</div>

                <div className="ui-list-heading-row">
                  <h2 className="ui-list-heading">{stepLabels.categories}</h2>
                  <button type="button" className="ui-list-link" onClick={() => open('categories')}>{t('edit') || 'Editar'}</button>
                </div>
                <div className="ui-card ui-card--padded">
                  <div className="ui-chips">
                    {form.categories.map((key) => <span key={key} className="ui-chip ui-chip--on">{t(key) || key}</span>)}
                  </div>
                </div>

                <div className="ui-list-heading-row">
                  <h2 className="ui-list-heading">{stepLabels.location}</h2>
                  <button type="button" className="ui-list-link" onClick={() => open('location')}>{t('edit') || 'Editar'}</button>
                </div>
                <div className="ui-card">
                  {factRow(`${t('continent') || 'Continente'} / ${t('country') || 'País'}`, `${continentName} / ${countryName}`)}
                  {form.address && factRow(t('fullAddress') || 'Morada', form.address)}
                  {form.email && factRow(t('emailContact') || 'Email de contacto', form.email)}
                  {form.phone && factRow(t('phoneContact') || 'Telefone de contacto', form.phone)}
                </div>

                <p className="ui-card-hint">{t('verificationNotice') || ''}</p>
                {errorLine}
                <div className="ui-card">
                  <div className="ui-row ui-row--actions">
                    <button type="button" className="ui-pill ui-pill--primary disabled:opacity-60" onClick={() => void submit()} disabled={submitting || !stepComplete('review')}>
                      {t('completeRegistration') || 'Concluir registo'}
                    </button>
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
