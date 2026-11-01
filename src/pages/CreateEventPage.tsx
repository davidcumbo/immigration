import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Calendar, ChevronRight, Coins, MapPin, ShieldAlert, Users } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { countryById, fetchContinents as fetchContinentsReference, fetchCountriesByContinent } from '../lib/referenceGeo';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { EVENT_CATEGORIES } from '../lib/eventCategories';
import { fillCopy } from '../lib/bookingTime';
import { CREATE_EVENT_SCREENS, createEventScreen, type CreateEventScreen } from '../lib/eventScreens';
import { PageHeader } from '../components/ui/PageHeader';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Switch } from '../components/ui/Switch';
import { UiEmptyState, UiField, UiRow } from '../components/ui/Surface';
import '../components/ui/listRows.css';

/**
 * Creating an event, as Settings is laid out: the entry lists the parts of the form with what each holds now,
 * every row opens its own screen (`?section=`, Back returns to the list), and the button at the foot creates
 * it. The draft lives in the page, so moving between the screens loses nothing; leaving the page with a
 * draft asks first.
 */
export function CreateEventPage() {
  const { t } = useLanguage();
  const { profile } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // A Country Leader/City Leader may only create events inside their own
  // assignment — events_insert (20260821200000_events_insert_scope_hardening.sql)
  // enforces the same containment server-side, so these gates are UX, not the
  // security boundary: a leader cannot actually widen this by editing the DOM.
  const isAdmin = profile?.role === 'admin';
  const isCountryLeader = !isAdmin && profile?.platform_role === 'leader';
  const isCityLeader = !isAdmin && profile?.platform_role === 'coordinator';
  const canCreate = isAdmin || isCountryLeader || isCityLeader;

  const screen = createEventScreen(searchParams.get('section'));
  const [loading, setLoading] = useState(false);
  const [leaving, setLeaving] = useState(false);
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

  // What the person has typed — the location a leader is given is not a draft.
  const hasDraft = Boolean(
    formData.title || formData.category || formData.description || formData.venue_name || formData.address
    || formData.event_date || formData.start_time || formData.end_time || formData.max_participants,
  );
  useEffect(() => {
    if (!hasDraft) return undefined;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasDraft]);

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
        const countryRow = await countryById(profile.leadership_country_id);
        if (countryRow) {
          setCountries([countryRow]);
          setFormData((prev) => ({
            ...prev,
            continent_id: String(countryRow.continent_id ?? ''),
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

  const openScreen = (next: CreateEventScreen | null) => setSearchParams(next ? { section: next } : {});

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
      <div className="ui-shell settings-shell pb-16">
        <PageHeader showOnMobile backTo="/eventos" title={t('createEvent')} />
        <UiEmptyState icon={<ShieldAlert size={26} />} title={t('createEventGate')} />
      </div>
    );
  }

  const countryName = countries.find((c) => c.id === formData.country_id)?.name;
  const place = [formData.city, countryName].filter(Boolean).join(', ');
  const when = [formData.event_date, formData.start_time].filter(Boolean).join(' · ');
  const limitLabel = noLimit ? t('noParticipantLimit') : (formData.max_participants || '—');
  const contributionLabel = collectContributions ? contributionCurrency : t('evNoContributions');

  const entryRow = (target: CreateEventScreen, icon: React.ReactNode, value?: string, label = t(CREATE_EVENT_SCREENS[target].labelKey)) => (
    <button key={label} type="button" className="ui-list-row" onClick={() => openScreen(target)}>
      {icon}
      <span className="ui-list-main ui-list-title">{label}</span>
      {value && <span className="ui-list-value ui-list-value--quiet">{value}</span>}
      <ChevronRight className="ui-list-chevron" aria-hidden="true" />
    </button>
  );

  return (
    <div className="ui-shell settings-shell pb-16">
      <ConfirmDialog
        open={leaving}
        title={t('hubLeaveTitle')}
        message={fillCopy(t('hubLeaveMessage'), { section: t('createEvent') })}
        confirmLabel={t('hubLeaveConfirm')}
        onConfirm={() => navigate('/eventos')}
        onCancel={() => setLeaving(false)}
      />

      {screen === null ? (
        <PageHeader showOnMobile onBack={() => (hasDraft ? setLeaving(true) : navigate('/eventos'))} title={t('createEvent')} />
      ) : (
        <PageHeader showOnMobile onBack={() => openScreen(null)} title={t(CREATE_EVENT_SCREENS[screen].labelKey)} />
      )}

      {screen === null && (
        <div className="ui-list-page">
          <section>
            <h2 className="ui-list-heading">{t('events')}</h2>
            <nav className="ui-card" aria-label={t('events')}>
              {entryRow('info', <Calendar className="ui-list-icon" aria-hidden="true" />, formData.title)}
              {entryRow('location', <MapPin className="ui-list-icon" aria-hidden="true" />, place)}
              {entryRow('date', <Calendar className="ui-list-icon" aria-hidden="true" />, when)}
            </nav>
          </section>

          <section>
            <h2 className="ui-list-heading">{t('eventParticipantsStep')}</h2>
            <nav className="ui-card" aria-label={t('eventParticipantsStep')}>
              {entryRow('participants', <Users className="ui-list-icon" aria-hidden="true" />, limitLabel, t('maxParticipants'))}
              {entryRow('participants', <Coins className="ui-list-icon" aria-hidden="true" />, contributionLabel, t('evCollectContributions'))}
            </nav>
          </section>

          <button type="button" onClick={handleSubmit} disabled={loading} className="ui-pill ui-pill--primary w-full disabled:opacity-40">
            {loading ? t('saving') : t('createEvent')}
          </button>
        </div>
      )}

      {screen === 'info' && (
        <div>
          <h2 className="ui-section-label">{t('eventGeneralInfo')}</h2>
          <section className="ui-card">
            <UiField label={`${t('eventTitle')} *`}>
              <input type="text" value={formData.title} onChange={(e) => setFormData({ ...formData, title: e.target.value })} />
            </UiField>
            <UiField label={`${t('category')} *`}>
              <select value={formData.category} onChange={(e) => setFormData({ ...formData, category: e.target.value })}>
                <option value="">{t('category')}</option>
                {EVENT_CATEGORIES.map((key) => (
                  <option key={key} value={key}>{t(`eventCategory_${key}`)}</option>
                ))}
              </select>
            </UiField>
            <UiField label={t('eventDescription')}>
              <textarea rows={4} value={formData.description} onChange={(e) => setFormData({ ...formData, description: e.target.value })} />
            </UiField>
          </section>
        </div>
      )}

      {screen === 'location' && (
        <div>
          <h2 className="ui-section-label">{t('location')}</h2>
          <section className="ui-card">
            <UiField label={t('continent')}>
              <select value={formData.continent_id} onChange={handleContinentChange} disabled={!isAdmin}>
                <option value="">{t('selectContinent')}</option>
                {continents.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </UiField>
            <UiField label={`${t('country')} *`}>
              <select
                value={formData.country_id}
                disabled={!isAdmin || !formData.continent_id}
                onChange={(e) => setFormData({ ...formData, country_id: e.target.value })}
              >
                <option value="">{t('selectCountry')}</option>
                {countries.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </UiField>
            <UiField label={`${t('city')} *`}>
              {isCityLeader ? (
                <input type="text" value={formData.city} disabled readOnly />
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
                >
                  <option value="">{t('selectCity')}</option>
                  {ledCities.map((city) => <option key={city} value={city}>{city}</option>)}
                  <option value="__other__">{t('eventCityOther')}</option>
                </select>
              ) : (
                <input
                  type="text"
                  value={formData.city}
                  autoFocus={isCountryLeader && ledCities.length > 0 && customCity}
                  placeholder={isCountryLeader && ledCities.length > 0 ? t('city') : undefined}
                  onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                />
              )}
            </UiField>
            {/* Country/City Leaders create only inside their own assignment;
                events_insert enforces the same containment server-side. */}
            {!isAdmin && <p className="ui-row-desc px-4 pb-3">{t('eventLocationLocked')}</p>}
            {isCountryLeader && ledCities.length > 0 && !customCity && <p className="ui-row-desc px-4 pb-3">{t('eventCityLedHint')}</p>}
            {isCountryLeader && ledCities.length === 0 && <p className="ui-row-desc px-4 pb-3">{t('eventNoLedCitiesHint')}</p>}
            {isCountryLeader && ledCities.length > 0 && customCity && (
              <div className="ui-row ui-row--actions">
                <button
                  type="button"
                  onClick={() => { setCustomCity(false); setFormData({ ...formData, city: '' }); }}
                  className="ui-pill ui-pill--keep-label"
                >
                  {t('eventCityBackToList')}
                </button>
              </div>
            )}
          </section>

          <h2 className="ui-section-label">{t('eventVenue')}</h2>
          <section className="ui-card">
            <UiField label={t('eventVenue')}>
              <input type="text" value={formData.venue_name} onChange={(e) => setFormData({ ...formData, venue_name: e.target.value })} />
            </UiField>
            <UiField label={t('eventAddress')}>
              <input type="text" value={formData.address} onChange={(e) => setFormData({ ...formData, address: e.target.value })} />
            </UiField>
          </section>
        </div>
      )}

      {screen === 'date' && (
        <div>
          <h2 className="ui-section-label">{t('eventDateStep')}</h2>
          <section className="ui-card">
            <UiField label={`${t('eventDate')} *`}>
              <input type="date" value={formData.event_date} onChange={(e) => setFormData({ ...formData, event_date: e.target.value })} />
            </UiField>
            <UiField label={`${t('eventStartTime')} *`}>
              <input type="time" value={formData.start_time} onChange={(e) => setFormData({ ...formData, start_time: e.target.value })} />
            </UiField>
            <UiField label={t('eventEndTime')}>
              <input type="time" value={formData.end_time} onChange={(e) => setFormData({ ...formData, end_time: e.target.value })} />
            </UiField>
            <UiField label={`${t('eventTimezone')} *`}>
              <select value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                {timezoneOptions.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
              </select>
            </UiField>
            <p className="ui-row-desc px-4 pb-3">{t('eventTimezoneHint')}</p>
          </section>
        </div>
      )}

      {screen === 'participants' && (
        <div>
          <h2 className="ui-section-label">{t('maxParticipants')}</h2>
          <section className="ui-card">
            <UiRow title={t('noParticipantLimit')}>
              <Switch checked={noLimit} onChange={setNoLimit} label={t('noParticipantLimit')} />
            </UiRow>
            {!noLimit && (
              <UiField label={t('maxParticipants')}>
                <input
                  type="number" min={1} value={formData.max_participants}
                  onChange={(e) => setFormData({ ...formData, max_participants: e.target.value })}
                />
              </UiField>
            )}
          </section>

          {/* Turning this on changes how people join: joining becomes a
              request carrying a declared amount, which a leader accepts
              before it counts as a contribution. */}
          <h2 className="ui-section-label">{t('cmTabContributions')}</h2>
          <section className="ui-card">
            <UiRow title={t('evCollectContributions')}>
              <Switch checked={collectContributions} onChange={setCollectContributions} label={t('evCollectContributions')} />
            </UiRow>
            {collectContributions && (
              <>
                <UiField label={t('evContributionCurrency')}>
                  <select value={contributionCurrency} onChange={(e) => setContributionCurrency(e.target.value)}>
                    {currencies.map((c) => (
                      <option key={c.code} value={c.code}>{c.code} — {c.name}</option>
                    ))}
                  </select>
                </UiField>
                <p className="ui-row-desc px-4 pb-3">{t('evContributionCurrencyHint')}</p>
                <UiField label={`${t('evContributionMinimum')} (${contributionCurrency})`}>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    inputMode="decimal"
                    value={contributionMinimum}
                    onChange={(e) => setContributionMinimum(e.target.value)}
                    placeholder={t('evContributionNoMinimum')}
                  />
                </UiField>
                <p className="ui-row-desc px-4 pb-3">{t('evContributionMinimumHint')}</p>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
