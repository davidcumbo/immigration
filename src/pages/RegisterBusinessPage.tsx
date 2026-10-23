import React, { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, ArrowRight, Briefcase, CheckCircle2, CircleAlert, ImagePlus, Loader2, MapPin, Pencil, Tags, User, X,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { countryByName, fetchContinents, fetchCountriesByContinent, type GeoRow } from '../lib/referenceGeo';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { useHubBusinessProfile } from '../lib/professionalHub';
import { SPECIALIST_CATEGORIES, SPECIALIST_CATEGORIES_MAX } from '../lib/specialistCategories';
import { EMPTY_SPECIALIST_EDIT_FORM, type SpecialistEditForm } from '../lib/specialistEditForm';
import { describeSpecialistError, registerSpecialist } from '../lib/specialistProfile';
import {
  REGISTRATION_STEPS, hasSpecialistIdentity, registrationInput, registrationStepComplete,
  specialistFormProblem, withCategoryToggled, type RegistrationStep,
} from '../lib/specialistRegistration';
import { useCanvasEntry } from '../hooks/useCanvasCatalog';
import { resolveCanvasUrl } from '../lib/canvas/catalog';
import { Avatar } from '../components/Avatar';
import { PageHeader } from '../components/ui/PageHeader';
import { SettingsSkeleton } from '../components/ui/Skeleton';

/**
 * "Tornar-me especialista": the person's own profile becomes their specialist page (one person,
 * one profile — the owner, 2026-10-22). Nothing here asks for a name, a photo, a cartaz or a
 * bio: the first step only shows the profile's, with the way to the editor, and the database
 * copies them onto the page. What the registration adds are the professional facts — the
 * categories, where the person works and how clients reach them — through specialist_register,
 * which refuses a profile without a name or a photo (a specialist is never anonymous) and
 * leaves the page pending until HIMMIH staff approve it; the notice lives on the profile.
 */

const STEP_ICON: Record<RegistrationStep, React.ComponentType<{ size?: number; className?: string }>> = {
  identity: User, categories: Tags, location: MapPin, review: CheckCircle2,
};

const INPUT = 'w-full bg-background border border-border rounded-sm p-4 text-sm text-foreground outline-none focus:border-accent focus:ring-1 focus:ring-accent/30 transition-all font-medium placeholder-slate-600';
const SELECT = `${INPUT} appearance-none disabled:opacity-50`;
const LABEL = 'text-sm font-bold text-muted-foreground mb-2 block';
const PRIMARY = 'py-4 bg-cta text-cta-foreground font-bold rounded-sm hover:bg-cta-hover transition-all flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.98] text-sm';
const SECONDARY = 'flex-1 py-4 bg-surface-2 text-muted-foreground border border-border font-semibold rounded-sm hover:bg-border hover:text-foreground transition-all flex items-center justify-center gap-2 text-xs';

const STEP_MOTION = { initial: { opacity: 0, x: 20 }, animate: { opacity: 1, x: 0 }, exit: { opacity: 0, x: -20 } };

export function RegisterBusinessPage() {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { session, sessionLoading, user, profile, loading: accountLoading } = useAuth();
  const page = useHubBusinessProfile();
  const { data: posterCanvasEntry } = useCanvasEntry(profile?.poster_background_id || null);

  const [step, setStep] = useState<RegistrationStep>('identity');
  const [form, setForm] = useState<SpecialistEditForm>(EMPTY_SPECIALIST_EDIT_FORM);
  const [continents, setContinents] = useState<GeoRow[]>([]);
  const [countries, setCountries] = useState<GeoRow[]>([]);
  const [categoriesExpanded, setCategoriesExpanded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const stepLabels: Record<RegistrationStep, string> = {
    identity: t('specialistStepIdentity') || 'Identidade',
    categories: t('categories') || 'Categorias',
    location: t('locationAndContact') || 'Localização e contacto',
    review: t('reviewAndSubmit') || 'Revisão e envio',
  };
  const stepNumber = REGISTRATION_STEPS.indexOf(step) + 1;
  const identityComplete = hasSpecialistIdentity(profile);
  const stepComplete = (which: RegistrationStep) => registrationStepComplete(which, { identity: profile, form });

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

  // The profile already says where the person lives: the place step starts there, when the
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
    if (next.length === SPECIALIST_CATEGORIES_MAX) setCategoriesExpanded(false);
  };

  const goTo = (next: RegistrationStep) => {
    setError(null);
    setStep(next);
  };
  const back = () => goTo(REGISTRATION_STEPS[Math.max(0, stepNumber - 2)]);
  /** Moving on from the place step is where a wrong email or phone is said, in red, before the round trip. */
  const next = () => {
    if (step === 'location') {
      const problem = specialistFormProblem(form);
      if (problem) {
        setError(t(problem) || 'Verifica a morada, o email e o telefone.');
        return;
      }
    }
    goTo(REGISTRATION_STEPS[Math.min(REGISTRATION_STEPS.length - 1, stepNumber)]);
  };

  const submit = async () => {
    if (!user || submitting || !stepComplete('review')) return;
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
      addToast(t('businessRegistrationSuccess') || 'Pedido enviado. A tua página de especialista está em análise pela equipa HIMMIH.', 'success');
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
  const continentName = continents.find((row) => row.id === form.continent_id)?.name ?? '';
  const countryName = countries.find((row) => row.id === form.country_id)?.name ?? '';
  const posterSrc = posterCanvasEntry ? resolveCanvasUrl(posterCanvasEntry, 'thumb') : profile?.poster_url || '';

  const identityCard = (
    <div className="flex items-center gap-4 p-4 bg-surface-2 border border-border rounded-sm">
      <div className="w-16 h-16 rounded-full overflow-hidden border border-border shrink-0">
        <Avatar src={profile?.avatar_url} alt={profile?.full_name || ''} className="w-full h-full" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-base font-semibold text-foreground truncate">{profile?.full_name || ''}</p>
        {profile?.profession && <p className="text-xs font-bold text-muted-foreground truncate mt-0.5">{profile.profession}</p>}
      </div>
      <div className="w-11 h-[66px] rounded-sm overflow-hidden border border-border bg-background flex items-center justify-center shrink-0 text-muted-foreground">
        {posterSrc
          ? <img src={posterSrc} alt={t('posterImage') || 'Cartaz'} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
          : <ImagePlus size={16} aria-hidden="true" />}
      </div>
    </div>
  );

  const categoryChips = (
    <div className="flex flex-wrap gap-1.5">
      {form.categories.map((key) => (
        <span key={key} className="px-2 py-0.5 bg-accent/10 text-accent border border-accent/20 rounded-sm text-xs font-semibold">
          {t(key) || key}
        </span>
      ))}
    </div>
  );

  const errorLine = error && (
    <p role="alert" className="flex items-start gap-2 text-sm font-semibold text-error">
      <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      {error}
    </p>
  );

  return (
    <div className="ui-page min-h-screen bg-background text-foreground pb-20">
      <div className="max-w-4xl mx-auto px-1 sm:px-4">
        {/* Same shared page header used by My Groups and other platform pages. */}
        <PageHeader
          backTo="/profile"
          icon={<Briefcase className="text-accent shrink-0" size={28} />}
          title={title}
        />
        <p className="text-sm font-semibold text-muted-foreground mb-6">
          {t('specialistIntro') || 'Acrescenta ao teu perfil os serviços, a agenda, as avaliações e o selo de especialista. A equipa HIMMIH analisa o pedido antes de a página ficar pública.'}
        </p>

        {page.isError ? (
          <div className="bg-surface border border-border rounded-sm p-5 sm:p-8 space-y-4">
            <p role="alert" className="flex items-start gap-2 text-sm font-semibold text-error">
              <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              {t('hubLoadError') || 'Não foi possível carregar os dados. Tenta novamente.'}
            </p>
            <button type="button" className="ui-pill" onClick={() => void page.refetch()}>{t('retry') || 'Tentar novamente'}</button>
          </div>
        ) : !identityComplete ? (
          // A specialist is never anonymous: without a name and a photo there is no form, only the way to add them.
          <div className="bg-surface border border-border rounded-sm p-5 sm:p-8 space-y-6">
            <h2 className="text-xl font-semibold text-foreground flex items-center gap-2">
              <User className="text-accent" size={20} /> {t('completeYourProfile') || 'Completa o teu perfil'}
            </h2>
            <p className="text-sm font-semibold text-muted-foreground leading-relaxed">
              {t('completeProfileToBecomeSpecialist') || 'Para te tornares especialista, o teu perfil precisa de um nome e de uma fotografia.'}
            </p>
            {identityCard}
            <button type="button" onClick={() => navigate('/profile/edit')} className={`w-full ${PRIMARY}`}>
              <Pencil size={16} /> {t('editProfile') || 'Editar perfil'}
            </button>
          </div>
        ) : (
          <>
            {/* Progress navigation */}
            <div className="mb-5 rounded-sm border border-border bg-surface px-3 py-4 sm:px-6">
              <div className="relative grid grid-cols-4">
                <div className="absolute left-[12.5%] right-[12.5%] top-5 h-px bg-border" />
                <div
                  className="absolute left-[12.5%] top-5 h-px bg-accent transition-all duration-500"
                  style={{ width: `${((stepNumber - 1) / 3) * 75}%` }}
                />
                {REGISTRATION_STEPS.map((item, index) => {
                  const number = index + 1;
                  const complete = stepNumber > number;
                  const active = step === item;
                  return (
                    <div key={item} className="relative z-10 flex min-w-0 flex-col items-center px-1">
                      <button
                        type="button"
                        onClick={() => complete && goTo(item)}
                        disabled={!complete}
                        aria-current={active ? 'step' : undefined}
                        className={`flex h-10 w-10 items-center justify-center rounded-full border-2 text-sm font-bold transition-all ${
                          complete ? 'cursor-pointer border-cta bg-cta text-cta-foreground' : active ? 'border-cta bg-[#1a1a1b] text-white' : 'border-border bg-[#1a1a1b] text-muted-foreground'
                        }`}
                      >
                        {complete ? <CheckCircle2 size={16} /> : number}
                      </button>
                      <span className={`mt-2 hidden max-w-[9rem] text-center text-xs font-semibold leading-snug sm:block ${active || complete ? 'text-foreground' : 'text-muted-foreground'}`}>
                        {stepLabels[item]}
                      </span>
                      <span className={`mt-2 text-[10px] font-bold sm:hidden ${active ? 'text-accent' : 'text-muted-foreground'}`}>
                        {number}/4
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Card Form */}
            <div className="bg-surface border border-border rounded-sm overflow-hidden">
              <div className="border-b border-border px-5 py-3 sm:px-8">
                <p className="text-xs font-bold text-muted-foreground">{t('registerAsSpecialist') || 'Registar como especialista'} · {stepNumber}/4</p>
              </div>
              <div className="p-5 sm:p-8">
                <AnimatePresence mode="wait">
                  {step === 'identity' && (
                    <motion.div key="identity" {...STEP_MOTION} className="space-y-6">
                      <div className="space-y-6">
                        <h2 className="text-xl font-semibold text-foreground flex items-center gap-2">
                          <User className="text-accent" size={20} /> {stepLabels.identity}
                        </h2>
                        {/* Read only: the page is the profile. Changing any of this is editing the profile. */}
                        {identityCard}
                        <p className="text-xs font-semibold text-muted-foreground leading-relaxed">{identityHint}</p>
                        <button
                          type="button"
                          onClick={() => navigate('/profile/edit')}
                          className="text-sm font-semibold text-accent bg-accent/10 px-3 py-1.5 rounded-sm border border-accent/20 hover:bg-accent/20 transition-all inline-flex items-center gap-1.5"
                        >
                          <Pencil size={14} /> {t('editProfile') || 'Editar perfil'}
                        </button>
                      </div>
                      <button type="button" onClick={next} disabled={!stepComplete('identity')} className={`w-full ${PRIMARY}`}>
                        {t('next') || 'Seguinte'} <ArrowRight size={16} />
                      </button>
                    </motion.div>
                  )}

                  {step === 'categories' && (
                    <motion.div key="categories" {...STEP_MOTION} className="space-y-6">
                      <div className="space-y-4">
                        <h2 className="text-xl font-semibold text-foreground flex items-center gap-2">
                          <Tags className="text-accent" size={20} /> {stepLabels.categories}
                        </h2>
                        <div className="flex items-center justify-between">
                          <label className="text-sm font-bold text-muted-foreground block">
                            {t('categories') || 'Categorias'} * <span className="lowercase font-medium opacity-60">({t('selectMultiple') || 'selecionar múltiplos'} - max {SPECIALIST_CATEGORIES_MAX})</span>
                            <span className="ml-2 font-semibold text-accent">
                              {form.categories.length}/{SPECIALIST_CATEGORIES_MAX}
                            </span>
                          </label>
                          <button
                            type="button"
                            onClick={() => setCategoriesExpanded(!categoriesExpanded)}
                            className="text-sm font-semibold text-accent bg-accent/10 px-3 py-1.5 rounded-sm border border-accent/20 hover:bg-accent/20 transition-all"
                          >
                            {categoriesExpanded ? t('collapse') || 'Recolher' : t('expand') || 'Expandir'}
                          </button>
                        </div>

                        {form.categories.length > 0 && !categoriesExpanded && (
                          <div className="flex flex-wrap gap-2 mb-2 p-3 bg-surface-2 border border-border rounded-sm">
                            {form.categories.map((key) => (
                              <span
                                key={key}
                                className="px-2.5 py-1 bg-accent/10 text-accent border border-accent/20 rounded-sm text-xs font-semibold flex items-center gap-1.5"
                              >
                                {t(key) || key}
                                <button type="button" onClick={() => toggleCategory(key)} aria-label={`${t('remove') || 'Remover'}: ${t(key) || key}`} className="text-slate-400 hover:text-foreground">
                                  <X size={11} />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}

                        <AnimatePresence>
                          {categoriesExpanded && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              className="overflow-hidden"
                            >
                              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 pb-4">
                                {SPECIALIST_CATEGORIES.map((key) => {
                                  const selected = form.categories.includes(key);
                                  return (
                                    <button
                                      key={key}
                                      type="button"
                                      aria-pressed={selected}
                                      onClick={() => toggleCategory(key)}
                                      className={`px-3 py-2.5 rounded-sm text-left transition-all border ${
                                        selected
                                          ? 'bg-accent/10 border-accent/30 text-accent font-bold'
                                          : 'bg-surface-2 border-border text-slate-400 hover:border-accent/40'
                                      }`}
                                    >
                                      <div className="flex items-center justify-between gap-2 overflow-hidden">
                                        <span className="text-sm truncate">{t(key) || key}</span>
                                        {selected && <CheckCircle2 size={12} className="shrink-0 text-accent" />}
                                      </div>
                                    </button>
                                  );
                                })}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>

                      <div className="flex gap-4">
                        <button type="button" onClick={back} className={SECONDARY}>
                          <ArrowLeft size={16} /> {t('back') || 'Voltar'}
                        </button>
                        <button type="button" onClick={next} disabled={!stepComplete('categories')} className={`flex-[2] ${PRIMARY}`}>
                          {t('next') || 'Seguinte'} <ArrowRight size={16} />
                        </button>
                      </div>
                    </motion.div>
                  )}

                  {step === 'location' && (
                    <motion.div key="location" {...STEP_MOTION} className="space-y-6">
                      <div className="space-y-6">
                        <h2 className="text-xl font-semibold text-foreground flex items-center gap-2">
                          <MapPin className="text-accent" size={20} /> {stepLabels.location}
                        </h2>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label htmlFor="specialist-continent" className={LABEL}>{t('continent') || 'Continente'} *</label>
                            <select id="specialist-continent" value={form.continent_id} onChange={(e) => pickContinent(e.target.value)} className={SELECT}>
                              <option value="">{t('selectContinent') || 'Selecionar continente'}</option>
                              {continents.map((row) => <option key={row.id} value={row.id} className="bg-black">{row.name}</option>)}
                            </select>
                          </div>
                          <div>
                            <label htmlFor="specialist-country" className={LABEL}>{t('country') || 'País'} *</label>
                            <select id="specialist-country" value={form.country_id} disabled={!form.continent_id} onChange={(e) => set('country_id', e.target.value)} className={SELECT}>
                              <option value="">{t('selectCountry') || 'Selecionar país'}</option>
                              {countries.map((row) => <option key={row.id} value={row.id} className="bg-black">{row.name}</option>)}
                            </select>
                          </div>
                        </div>

                        <div>
                          <label htmlFor="specialist-address" className={LABEL}>{t('fullAddress') || 'Morada'}</label>
                          <input
                            id="specialist-address"
                            type="text"
                            value={form.address}
                            maxLength={200}
                            onChange={(e) => set('address', e.target.value)}
                            className={INPUT}
                            placeholder={t('streetAddressPlaceholder') || 'Rua das Camélias, 123...'}
                          />
                        </div>

                        <h3 className="text-xs font-semibold text-accent">{t('professionalContacts') || 'Contactos profissionais'}</h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label htmlFor="specialist-email" className={LABEL}>{t('emailContact') || 'Email de contacto'}</label>
                            <input
                              id="specialist-email"
                              type="email"
                              inputMode="email"
                              autoComplete="email"
                              value={form.email}
                              onChange={(e) => set('email', e.target.value)}
                              className={INPUT}
                              placeholder={t('businessEmailPlaceholder') || 'contacto@exemplo.com'}
                            />
                          </div>
                          <div>
                            <label htmlFor="specialist-phone" className={LABEL}>{t('phoneContact') || 'Telefone de contacto'}</label>
                            <input
                              id="specialist-phone"
                              type="tel"
                              inputMode="tel"
                              autoComplete="tel"
                              value={form.phone}
                              onChange={(e) => set('phone', e.target.value)}
                              className={INPUT}
                              placeholder="+351 912 345 678"
                            />
                          </div>
                        </div>
                        {errorLine}
                      </div>

                      <div className="flex gap-4">
                        <button type="button" onClick={back} className={SECONDARY}>
                          <ArrowLeft size={16} /> {t('back') || 'Voltar'}
                        </button>
                        <button type="button" onClick={next} disabled={!stepComplete('location')} className={`flex-[2] ${PRIMARY}`}>
                          {t('next') || 'Seguinte'} <ArrowRight size={16} />
                        </button>
                      </div>
                    </motion.div>
                  )}

                  {step === 'review' && (
                    <motion.div key="review" {...STEP_MOTION} className="space-y-6">
                      <div className="space-y-6">
                        <h2 className="text-xl font-semibold text-foreground flex items-center gap-2">
                          <CheckCircle2 className="text-accent" size={20} /> {t('reviewTitle') || 'Revê o teu pedido'}
                        </h2>
                        <p className="text-xs text-muted-foreground leading-relaxed">{t('reviewDesc') || ''}</p>

                        <div className="space-y-4 divide-y divide-border">
                          <div className="pt-0 pb-4 space-y-3">
                            <h3 className="text-xs font-semibold text-accent">{stepLabels.identity}</h3>
                            {identityCard}
                          </div>

                          <div className="py-4 space-y-3">
                            <h3 className="text-xs font-semibold text-accent">{stepLabels.categories}</h3>
                            {categoryChips}
                          </div>

                          <div className="py-4 space-y-3">
                            <h3 className="text-xs font-semibold text-accent">{stepLabels.location}</h3>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                              <span className="text-sm font-semibold text-muted-foreground">{t('continent') || 'Continente'} / {t('country') || 'País'}:</span>
                              <span className="text-xs text-foreground font-bold md:col-span-2">{continentName} / {countryName}</span>
                            </div>
                            {form.address && (
                              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                                <span className="text-sm font-semibold text-muted-foreground">{t('fullAddress') || 'Morada'}:</span>
                                <span className="text-xs text-foreground font-medium md:col-span-2">{form.address}</span>
                              </div>
                            )}
                            {form.email && (
                              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                                <span className="text-sm font-semibold text-muted-foreground">{t('emailContact') || 'Email de contacto'}:</span>
                                <span className="text-xs text-foreground font-medium md:col-span-2">{form.email}</span>
                              </div>
                            )}
                            {form.phone && (
                              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                                <span className="text-sm font-semibold text-muted-foreground">{t('phoneContact') || 'Telefone de contacto'}:</span>
                                <span className="text-xs text-foreground font-medium md:col-span-2">{form.phone}</span>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="p-4 bg-accent/5 border border-accent/10 rounded-sm flex gap-3">
                          <CircleAlert className="text-accent shrink-0" size={18} />
                          <p className="text-sm text-accent/80 leading-relaxed font-semibold">{t('verificationNotice') || ''}</p>
                        </div>
                        {errorLine}
                      </div>

                      <div className="flex gap-4">
                        <button type="button" onClick={back} disabled={submitting} className={SECONDARY}>
                          <ArrowLeft size={16} /> {t('back') || 'Voltar'}
                        </button>
                        <button type="button" onClick={() => void submit()} disabled={submitting || !stepComplete('review')} className={`flex-[2] ${PRIMARY}`}>
                          {submitting ? <Loader2 className="animate-spin" size={16} /> : <CheckCircle2 size={16} />}
                          {t('completeRegistration') || 'Concluir registo'}
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
