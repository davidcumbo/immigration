import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Calendar, MapPin, Users, CheckCircle2, ArrowRight, ArrowLeft, ShieldAlert, Coins } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { supabase } from '../lib/supabase';
import { fetchContinents as fetchContinentsReference, fetchCountriesByContinent } from '../lib/referenceGeo';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { EVENT_CATEGORIES } from '../lib/eventCategories';
import { PageHeader } from '../components/ui/PageHeader';

export function CreateEventPage() {
  const { t } = useLanguage();
  const { profile } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();

  // A Country Leader/City Leader may only create events inside their own
  // assignment — events_insert (20260821200000_events_insert_scope_hardening.sql)
  // enforces the same containment server-side, so these gates are UX, not the
  // security boundary: a leader cannot actually widen this by editing the DOM.
  const isAdmin = profile?.role === 'admin';
  const isCountryLeader = !isAdmin && profile?.platform_role === 'leader';
  const isCityLeader = !isAdmin && profile?.platform_role === 'coordinator';
  const canCreate = isAdmin || isCountryLeader || isCityLeader;

  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [continents, setContinents] = useState<any[]>([]);
  const [countries, setCountries] = useState<any[]>([]);
  const [noLimit, setNoLimit] = useState(true);
  const [collectContributions, setCollectContributions] = useState(false);
  const [contributionCurrency, setContributionCurrency] = useState('EUR');
  // Optional floor. Empty means no minimum; the server enforces it either way.
  const [contributionMinimum, setContributionMinimum] = useState('');
  const [currencies, setCurrencies] = useState<{ code: string; name: string }[]>([]);
  // The event's wall-clock time is stored with this zone, so calendar exports
  // and the day-before reminder resolve to the right real-world instant.
  // Defaults to the organizer's own zone, which is where they are creating it.
  const [timezone, setTimezone] = useState(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  });
  const timezoneOptions = useMemo(() => {
    // Intl.supportedValuesOf is unavailable on older Safari; the detected zone
    // alone is a correct, if short, list in that case.
    try {
      const all = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] })
        .supportedValuesOf?.('timeZone');
      if (all?.length) return all;
    } catch { /* fall through */ }
    return Array.from(new Set([timezone, 'UTC'].filter(Boolean)));
  }, [timezone]);
  // Cities inside the leader's own country that already have an assigned city
  // leader — a Country Leader picks among these rather than free-typing a city.
  const [ledCities, setLedCities] = useState<string[]>([]);
  // A Country Leader isn't limited to led cities — they can also name a new
  // one (the DB only scopes them to their own country, never to a city).
  const [customCity, setCustomCity] = useState(false);

  const [formData, setFormData] = useState({
    title: '',
    category: '',
    description: '',
    continent_id: '',
    country_id: '',
    city: '',
    venue_name: '',
    address: '',
    event_date: '',
    start_time: '',
    end_time: '',
    max_participants: ''
  });

  useEffect(() => {
    const init = async () => {
      setContinents(await fetchContinentsReference());

      const { data: currencyData } = await supabase
        .from('financial_currencies')
        .select('code, name')
        .eq('is_active', true)
        .order('code');
      setCurrencies(currencyData || []);

      // Country/City Leaders never pick a location — it is fixed to their own
      // assignment (see the RLS policy note above), so only Global Admin gets
      // the free continent -> country cascade below.
      if (!isAdmin && profile?.leadership_country_id) {
        const { data: countryRow } = await supabase
          .from('countries')
          .select('id, continent_id, name')
          .eq('id', profile.leadership_country_id)
          .maybeSingle();
        if (countryRow) {
          setCountries([countryRow]);
          setFormData((prev) => ({
            ...prev,
            continent_id: countryRow.continent_id,
            country_id: countryRow.id,
            city: isCityLeader ? (profile?.leadership_city || '') : prev.city,
          }));

          if (isCountryLeader) {
            const { data: cityRows } = await supabase.rpc('community_led_cities', { p_country_id: countryRow.id });
            setLedCities(((cityRows as { city: string }[] | null) || []).map((row) => row.city));
          }
        }
      }
    };
    init();
  }, [profile?.leadership_country_id, profile?.leadership_city, isAdmin, isCityLeader, isCountryLeader]);

  const fetchCountries = async (continentId: string) => {
    setCountries(await fetchCountriesByContinent(continentId));
  };

  const handleContinentChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const continentId = e.target.value;
    setFormData({ ...formData, continent_id: continentId, country_id: '' });
    if (continentId) fetchCountries(continentId); else setCountries([]);
  };

  const nextStep = () => setStep(step + 1);
  const prevStep = () => setStep(step - 1);

  const handleSubmit = async () => {
    if (!formData.title || !formData.category || !formData.country_id || !formData.city || !formData.event_date || !formData.start_time) {
      addToast(t('fillAllRequiredFields'), 'error');
      return;
    }
    try {
      setLoading(true);
      if (!profile?.id) throw new Error('Not authenticated');

      const { data, error } = await supabase.from('events').insert({
        organizer_id: profile.id,
        title: formData.title,
        category: formData.category,
        description: formData.description || null,
        country_id: formData.country_id,
        city: formData.city,
        venue_name: formData.venue_name || null,
        address: formData.address || null,
        event_date: formData.event_date,
        start_time: formData.start_time,
        end_time: formData.end_time || null,
        max_participants: noLimit ? null : (formData.max_participants ? parseInt(formData.max_participants, 10) : null),
        contributions_enabled: collectContributions,
        // A DB check constraint keeps these two consistent, so the currency must
        // be cleared when the event does not collect.
        contribution_currency: collectContributions ? contributionCurrency : null,
        // A DB check keeps the floor tied to a collecting event, so it must be
        // cleared alongside the currency when contributions are off.
        contribution_minimum: collectContributions && contributionMinimum.trim() !== ''
          ? Number(contributionMinimum.replace(',', '.'))
          : null,
        timezone: timezone || null,
      }).select('id').single();

      if (error) throw error;

      addToast(t('createEvent'), 'success');
      navigate(`/eventos/${data.id}`);
    } catch (err) {
      console.error('Error creating event:', err);
      addToast(t('errorSavingProfile'), 'error');
    } finally {
      setLoading(false);
    }
  };

  if (!canCreate) {
    return (
      <div className="max-w-lg mx-auto p-8 pt-24 text-center">
        <ShieldAlert size={40} className="text-muted-foreground mx-auto mb-4" />
        <p className="text-sm text-muted-foreground">{t('createEventGate')}</p>
      </div>
    );
  }

  return (
    <div className="ui-page min-h-screen bg-background pb-24">
      <div className="max-w-4xl mx-auto px-1 sm:px-4">
        <PageHeader
          backTo="/eventos"
          icon={<Calendar className="text-accent shrink-0" size={28} />}
          title={t('createEvent')}
        />
        {/* No subtitle in the bar — the step count is already the progress rail right below,
            drawing it a second time here would just repeat it. */}

        <div className="mb-10 max-w-md mx-auto">
          <div className="flex items-center justify-between relative">
            <div className="absolute left-0 right-0 top-5 h-[2px] bg-surface-2 z-0" />
            <div className="absolute left-0 top-5 h-[2px] bg-accent z-0 transition-all duration-500" style={{ width: `${((step - 1) / 3) * 100}%` }} />
            {[
              { id: 1, label: t('eventGeneralInfo') },
              { id: 2, label: t('eventLocationStep') },
              { id: 3, label: t('eventDateStep') },
              { id: 4, label: t('eventParticipantsStep') }
            ].map((s) => (
              <div key={s.id} className="relative z-10 flex flex-col items-center">
                <button
                  type="button"
                  onClick={() => step > s.id && setStep(s.id)}
                  className={`w-10 h-10 rounded-full flex items-center justify-center font-semibold text-sm border-2 transition-all duration-500 ${
                    step > s.id ? 'bg-cta border-cta text-cta-foreground cursor-pointer'
                      : step === s.id ? 'bg-black border-accent text-white' : 'bg-black border-border text-muted-foreground'
                  }`}
                >
                  {step > s.id ? <CheckCircle2 size={16} /> : s.id}
                </button>
                <span className={`text-xs font-semibold mt-2 transition-all text-center ${step >= s.id ? 'text-foreground' : 'text-slate-500'}`}>{s.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-surface border border-border rounded-sm overflow-hidden max-w-2xl mx-auto">
          <div className="p-8">
            <AnimatePresence mode="wait">
              {step === 1 && (
                <motion.div key="step1" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-6">
                  <div>
                    <label className="text-sm font-bold text-muted-foreground mb-2 block">{t('eventTitle')} *</label>
                    <input
                      type="text" value={formData.title}
                      onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                      className="w-full bg-background border border-border rounded-sm p-4 text-sm text-foreground outline-none focus:border-accent focus:ring-1 focus:ring-accent/30 transition-all"
                    />
                  </div>
                  <div>
                    <label className="text-sm font-bold text-muted-foreground mb-2 block">{t('category')} *</label>
                    <select
                      value={formData.category}
                      onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                      className="w-full bg-background border border-border rounded-sm p-4 text-sm text-foreground outline-none focus:border-accent focus:ring-1 focus:ring-accent/30 transition-all appearance-none"
                    >
                      <option value="">{t('category')}</option>
                      {EVENT_CATEGORIES.map((key) => (
                        <option key={key} value={key}>{t(`eventCategory_${key}`)}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-sm font-bold text-muted-foreground mb-2 block">{t('eventDescription')}</label>
                    <textarea
                      rows={4} value={formData.description}
                      onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                      className="w-full bg-background border border-border rounded-sm p-4 text-sm text-foreground outline-none focus:border-accent focus:ring-1 focus:ring-accent/30 transition-all resize-none"
                    />
                  </div>
                  <button
                    onClick={nextStep}
                    disabled={!formData.title || !formData.category}
                    className="w-full min-h-10 px-4 py-2.5 bg-cta text-cta-foreground font-semibold rounded-sm flex items-center justify-center gap-2 disabled:opacity-40 transition-all"
                  >
                    {t('next')} <ArrowRight size={16} />
                  </button>
                </motion.div>
              )}

              {step === 2 && (
                <motion.div key="step2" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="text-sm font-bold text-muted-foreground mb-2 block">{t('continent')}</label>
                      <select
                        value={formData.continent_id}
                        onChange={handleContinentChange}
                        disabled={!isAdmin}
                        className="w-full bg-background border border-border rounded-sm p-4 text-sm text-foreground outline-none focus:border-accent focus:ring-1 focus:ring-accent/30 transition-all appearance-none disabled:opacity-60"
                      >
                        <option value="">{t('selectContinent')}</option>
                        {continents.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="text-sm font-bold text-muted-foreground mb-2 block">{t('country')} *</label>
                      <select
                        value={formData.country_id}
                        disabled={!isAdmin || !formData.continent_id}
                        onChange={(e) => setFormData({ ...formData, country_id: e.target.value })}
                        className="w-full bg-background border border-border rounded-sm p-4 text-sm text-foreground outline-none focus:border-accent focus:ring-1 focus:ring-accent/30 transition-all appearance-none disabled:opacity-60"
                      >
                        <option value="">{t('selectCountry')}</option>
                        {countries.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    </div>
                  </div>
                  {!isAdmin && (
                    // Country/City Leaders create only inside their own assignment;
                    // events_insert enforces the same containment server-side.
                    <p className="-mt-2 text-xs text-muted-foreground">{t('eventLocationLocked')}</p>
                  )}
                  <div>
                    <label className="text-sm font-bold text-muted-foreground mb-2 block">{t('city')} *</label>
                    {isCityLeader ? (
                      <input
                        type="text" value={formData.city} disabled readOnly
                        className="w-full bg-background border border-border rounded-sm p-4 text-sm text-muted-foreground outline-none disabled:opacity-60"
                      />
                    ) : isCountryLeader && ledCities.length > 0 && !customCity ? (
                      <select
                        value={formData.city}
                        onChange={(e) => {
                          if (e.target.value === '__other__') {
                            setCustomCity(true);
                            setFormData({ ...formData, city: '' });
                          } else {
                            setFormData({ ...formData, city: e.target.value });
                          }
                        }}
                        className="w-full bg-background border border-border rounded-sm p-4 text-sm text-foreground outline-none focus:border-accent focus:ring-1 focus:ring-accent/30 transition-all appearance-none"
                      >
                        <option value="">{t('selectCity')}</option>
                        {ledCities.map((city) => <option key={city} value={city}>{city}</option>)}
                        <option value="__other__">{t('eventCityOther')}</option>
                      </select>
                    ) : isCountryLeader && ledCities.length > 0 && customCity ? (
                      <div className="space-y-2">
                        <input
                          type="text" value={formData.city} autoFocus
                          onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                          className="w-full bg-background border border-border rounded-sm p-4 text-sm text-foreground outline-none focus:border-accent focus:ring-1 focus:ring-accent/30 transition-all"
                          placeholder={t('city')}
                        />
                        <button
                          type="button"
                          onClick={() => { setCustomCity(false); setFormData({ ...formData, city: '' }); }}
                          className="text-xs font-semibold text-accent hover:underline"
                        >
                          {t('eventCityBackToList')}
                        </button>
                      </div>
                    ) : (
                      <input
                        type="text" value={formData.city}
                        onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                        className="w-full bg-background border border-border rounded-sm p-4 text-sm text-foreground outline-none focus:border-accent focus:ring-1 focus:ring-accent/30 transition-all"
                      />
                    )}
                    {isCityLeader && (
                      <p className="mt-1.5 text-xs text-muted-foreground">{t('eventLocationLocked')}</p>
                    )}
                    {isCountryLeader && ledCities.length > 0 && !customCity && (
                      <p className="mt-1.5 text-xs text-muted-foreground">{t('eventCityLedHint')}</p>
                    )}
                    {isCountryLeader && ledCities.length === 0 && (
                      <p className="mt-1.5 text-xs text-muted-foreground">{t('eventNoLedCitiesHint')}</p>
                    )}
                  </div>
                  <div>
                    <label className="text-sm font-bold text-muted-foreground mb-2 block">{t('eventVenue')}</label>
                    <input
                      type="text" value={formData.venue_name}
                      onChange={(e) => setFormData({ ...formData, venue_name: e.target.value })}
                      className="w-full bg-background border border-border rounded-sm p-4 text-sm text-foreground outline-none focus:border-accent focus:ring-1 focus:ring-accent/30 transition-all"
                    />
                  </div>
                  <div>
                    <label className="text-sm font-bold text-muted-foreground mb-2 block">{t('eventAddress')}</label>
                    <input
                      type="text" value={formData.address}
                      onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                      className="w-full bg-background border border-border rounded-sm p-4 text-sm text-foreground outline-none focus:border-accent focus:ring-1 focus:ring-accent/30 transition-all"
                    />
                  </div>
                  <div className="flex gap-4">
                    <button onClick={prevStep} className="flex-1 min-h-10 px-4 py-2.5 bg-surface-2 border border-border text-foreground font-semibold rounded-sm flex items-center justify-center gap-2 transition-all">
                      <ArrowLeft size={16} /> {t('back')}
                    </button>
                    <button
                      onClick={nextStep}
                      disabled={!formData.country_id || !formData.city}
                      className="flex-[2] min-h-10 px-4 py-2.5 bg-cta text-cta-foreground font-semibold rounded-sm flex items-center justify-center gap-2 disabled:opacity-40 transition-all"
                    >
                      {t('next')} <ArrowRight size={16} />
                    </button>
                  </div>
                </motion.div>
              )}

              {step === 3 && (
                <motion.div key="step3" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-6">
                  <div>
                    <label className="text-sm font-bold text-muted-foreground mb-2 block">{t('eventDate')} *</label>
                    <input
                      type="date" value={formData.event_date}
                      onChange={(e) => setFormData({ ...formData, event_date: e.target.value })}
                      className="w-full bg-background border border-border rounded-sm p-4 text-sm text-foreground outline-none focus:border-accent focus:ring-1 focus:ring-accent/30 transition-all"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-sm font-bold text-muted-foreground mb-2 block">{t('eventStartTime')} *</label>
                      <input
                        type="time" value={formData.start_time}
                        onChange={(e) => setFormData({ ...formData, start_time: e.target.value })}
                        className="w-full bg-background border border-border rounded-sm p-4 text-sm text-foreground outline-none focus:border-accent focus:ring-1 focus:ring-accent/30 transition-all"
                      />
                    </div>
                    <div>
                      <label className="text-sm font-bold text-muted-foreground mb-2 block">{t('eventEndTime')}</label>
                      <input
                        type="time" value={formData.end_time}
                        onChange={(e) => setFormData({ ...formData, end_time: e.target.value })}
                        className="w-full bg-background border border-border rounded-sm p-4 text-sm text-foreground outline-none focus:border-accent focus:ring-1 focus:ring-accent/30 transition-all"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-sm font-bold text-muted-foreground mb-2 block">{t('eventTimezone')} *</label>
                    <select
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                      className="w-full bg-background border border-border rounded-sm p-4 text-sm text-foreground outline-none focus:border-accent focus:ring-1 focus:ring-accent/30 transition-all"
                    >
                      {timezoneOptions.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
                    </select>
                    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{t('eventTimezoneHint')}</p>
                  </div>
                  <div className="flex gap-4">
                    <button onClick={prevStep} className="flex-1 min-h-10 px-4 py-2.5 bg-surface-2 border border-border text-foreground font-semibold rounded-sm flex items-center justify-center gap-2 transition-all">
                      <ArrowLeft size={16} /> {t('back')}
                    </button>
                    <button
                      onClick={nextStep}
                      disabled={!formData.event_date || !formData.start_time || !timezone}
                      className="flex-[2] min-h-10 px-4 py-2.5 bg-cta text-cta-foreground font-semibold rounded-sm flex items-center justify-center gap-2 disabled:opacity-40 transition-all"
                    >
                      {t('next')} <ArrowRight size={16} />
                    </button>
                  </div>
                </motion.div>
              )}

              {step === 4 && (
                <motion.div key="step4" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-6">
                  <div>
                    <label className="text-sm font-bold text-muted-foreground mb-3 block">{t('maxParticipants')}</label>
                    <div className="grid grid-cols-2 gap-4 mb-4">
                      <button
                        type="button"
                        onClick={() => setNoLimit(true)}
                        className={`p-4 rounded-sm border text-sm font-semibold transition-all ${noLimit ? 'bg-accent/10 border-accent text-accent' : 'bg-background border-border text-muted-foreground'}`}
                      >
                        {t('noParticipantLimit')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setNoLimit(false)}
                        className={`p-4 rounded-sm border text-sm font-semibold transition-all ${!noLimit ? 'bg-accent/10 border-accent text-accent' : 'bg-background border-border text-muted-foreground'}`}
                      >
                        {t('maxParticipants')}
                      </button>
                    </div>
                    {!noLimit && (
                      <input
                        type="number" min={1} value={formData.max_participants}
                        onChange={(e) => setFormData({ ...formData, max_participants: e.target.value })}
                        className="w-full bg-background border border-border rounded-sm p-4 text-sm text-foreground outline-none focus:border-accent focus:ring-1 focus:ring-accent/30 transition-all"
                      />
                    )}
                  </div>

                  {/* Turning this on changes how people join: joining becomes a
                      request carrying a declared amount, which a leader accepts
                      before it counts as a contribution. */}
                  <div className="pt-6 border-t border-border">
                    <label className="text-sm font-bold text-muted-foreground mb-3 block">
                      {t('evCollectContributions')}
                    </label>
                    <div className="grid grid-cols-2 gap-4 mb-4">
                      <button
                        type="button"
                        onClick={() => setCollectContributions(false)}
                        className={`p-4 rounded-sm border text-sm font-semibold transition-all ${!collectContributions ? 'bg-accent/10 border-accent text-accent' : 'bg-background border-border text-muted-foreground'}`}
                      >
                        {t('evNoContributions')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCollectContributions(true)}
                        className={`p-4 rounded-sm border text-sm font-semibold transition-all ${collectContributions ? 'bg-accent/10 border-accent text-accent' : 'bg-background border-border text-muted-foreground'}`}
                      >
                        {t('evCollectContributions')}
                      </button>
                    </div>
                    {collectContributions && (
                      <div className="space-y-2">
                        <label className="text-xs font-bold text-muted-foreground block">
                          {t('evContributionCurrency')}
                        </label>
                        <select
                          value={contributionCurrency}
                          onChange={(e) => setContributionCurrency(e.target.value)}
                          className="w-full bg-background border border-border rounded-sm p-4 text-sm text-foreground outline-none focus:border-accent focus:ring-1 focus:ring-accent/30 transition-all"
                        >
                          {currencies.map((c) => (
                            <option key={c.code} value={c.code}>{c.code} — {c.name}</option>
                          ))}
                        </select>
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          {t('evContributionCurrencyHint')}
                        </p>

                        <label className="mt-4 block text-xs font-bold text-muted-foreground">
                          {t('evContributionMinimum')}
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min="0.01"
                            step="0.01"
                            inputMode="decimal"
                            value={contributionMinimum}
                            onChange={(e) => setContributionMinimum(e.target.value)}
                            placeholder={t('evContributionNoMinimum')}
                            className="w-full bg-background border border-border rounded-sm p-4 text-sm text-foreground outline-none focus:border-accent focus:ring-1 focus:ring-accent/30 transition-all"
                          />
                          <span className="shrink-0 text-sm font-bold text-muted-foreground">{contributionCurrency}</span>
                        </div>
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          {t('evContributionMinimumHint')}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="p-4 bg-surface-2 border border-border rounded-sm space-y-2 text-sm">
                    <p className="font-semibold text-foreground">{formData.title}</p>
                    <p className="text-muted-foreground flex items-center gap-2"><MapPin size={13} /> {formData.city}</p>
                    <p className="text-muted-foreground flex items-center gap-2"><Calendar size={13} /> {formData.event_date} · {formData.start_time}</p>
                    <p className="text-muted-foreground flex items-center gap-2"><Users size={13} /> {noLimit ? t('noParticipantLimit') : (formData.max_participants || '—')}</p>
                    {collectContributions && (
                      <p className="text-accent flex items-center gap-2 font-semibold">
                        <Coins size={13} /> {t('evCollectContributions')} · {contributionCurrency}
                      </p>
                    )}
                  </div>

                  <div className="flex gap-4">
                    <button onClick={prevStep} className="flex-1 min-h-10 px-4 py-2.5 bg-surface-2 border border-border text-foreground font-semibold rounded-sm flex items-center justify-center gap-2 transition-all">
                      <ArrowLeft size={16} /> {t('back')}
                    </button>
                    <button
                      onClick={handleSubmit}
                      disabled={loading}
                      className="flex-[2] min-h-10 px-4 py-2.5 bg-cta text-cta-foreground font-semibold rounded-sm flex items-center justify-center gap-2 disabled:opacity-40 transition-all"
                    >
                      {loading ? t('saving') : t('createEvent')}
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
}
