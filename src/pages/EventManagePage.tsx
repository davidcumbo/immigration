import React, { useEffect, useMemo, useState } from 'react';
import { PageHeader } from '../components/ui/PageHeader';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { Check, ChevronRight, Loader2, Pencil, ScanLine, ShieldAlert } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cityKey } from '../lib/communityPermissions';
import { canMonetizeEvents } from '../lib/eventPermissions';
import { useCommunityContributions, useCommunityEventParticipants } from '../hooks/queries/useCommunityManagement';
import { formatMoney } from '../lib/money';
import { fillCopy } from '../lib/bookingTime';
import {
  eventManageScreen, participantStatusFilter, PARTICIPANT_STATUS_FILTERS,
  type EventManageScreen, type ParticipantStatusFilter,
} from '../lib/eventScreens';
import { Avatar } from '../components/Avatar';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Skeleton } from '../components/ui/Skeleton';
import { UiEmptyState, UiField, UiTabStrip } from '../components/ui/Surface';
import { useScreenBack } from '../hooks/useGoBack';
import '../components/ui/listRows.css';

const QrScanner = React.lazy(() => import('../components/QrScanner').then((module) => ({ default: module.QrScanner })));

const EVENT_CACHE_TTL = 5 * 60 * 1000;

function readCachedEvent(eventId?: string) {
  if (!eventId || typeof window === 'undefined') return null;
  try {
    const cached = JSON.parse(sessionStorage.getItem(`event-management:v2:${eventId}`) || 'null');
    return cached?.expiresAt > Date.now() ? cached.event : null;
  } catch {
    return null;
  }
}

/** What an organizer may change without moving the event out of the scope it belongs to. */
interface EditForm {
  title: string;
  description: string;
  city: string;
  venue_name: string;
  address: string;
  event_date: string;
  start_time: string;
  end_time: string;
  max_participants: string;
  contribution_minimum: string;
}

const EMPTY_FORM: EditForm = {
  title: '', description: '', city: '', venue_name: '', address: '', event_date: '', start_time: '', end_time: '',
  max_participants: '', contribution_minimum: '',
};

function formFromEvent(event: any): EditForm {
  return {
    title: event.title ?? '',
    description: event.description ?? '',
    city: event.city ?? '',
    venue_name: event.venue_name ?? '',
    address: event.address ?? '',
    event_date: event.event_date ?? '',
    start_time: (event.start_time ?? '').slice(0, 5),
    end_time: (event.end_time ?? '').slice(0, 5),
    max_participants: event.max_participants == null ? '' : String(event.max_participants),
    contribution_minimum: event.contribution_minimum == null ? '' : String(event.contribution_minimum),
  };
}

/**
 * An event's management, as Settings is laid out: the entry lists what you can do (edit it, see who comes,
 * scan a ticket) and each figure or row opens its own screen, addressed by `?section=` so Back returns to the
 * list and a link can land straight on one. Edits that are not saved are asked about before leaving.
 */
export function EventManagePage() {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const screenBack = useScreenBack();
  const { profile } = useAuth();
  const { t, language } = useLanguage();
  const { addToast } = useToast();

  const [event, setEvent] = useState<any>(() => readCachedEvent(id));
  const [isLoading, setIsLoading] = useState(() => !readCachedEvent(id));
  const [isAuthorizationLoading, setIsAuthorizationLoading] = useState(true);
  const [showScanner, setShowScanner] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [isCoOrganizer, setIsCoOrganizer] = useState(false);

  // Editing is deliberately limited to what an organizer can change without
  // moving the event out of the scope it belongs to: country is fixed, and a
  // DB trigger (20260822130000) refuses it even if this form were bypassed.
  // The same trigger closes the event to editing entirely once it has ended
  // (20260910230000) — mostly to stop a finished event being rescheduled
  // forward, which strands the no-show verdicts mark_event_no_shows() has
  // already written against the old date.
  const [isSaving, setIsSaving] = useState(false);
  const [draft, setDraft] = useState<EditForm | null>(null);
  const [leaving, setLeaving] = useState(false);
  const savedForm = useMemo(() => (event ? formFromEvent(event) : EMPTY_FORM), [event]);
  const form = draft ?? savedForm;
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(savedForm);
  const setField = (key: keyof EditForm, value: string) => setDraft({ ...form, [key]: value });

  const canMonetize = canMonetizeEvents(profile);
  const canManage = Boolean(event && (
    profile?.id === event.organizer_id
    || profile?.role === 'admin'
    || isCoOrganizer
    || (profile?.platform_role === 'leader' && profile?.leadership_country_id === event.country_id)
    || (profile?.platform_role === 'coordinator'
        && profile?.leadership_country_id === event.country_id
        && cityKey(profile?.leadership_city) === cityKey(event.city))
  ));
  // UX gate only — the trigger refuses the UPDATE regardless. Admins keep the
  // form because the trigger exempts them, which is the only way back from an
  // event created with a mistyped year.
  const eventEnd = event?.event_date
    ? new Date(`${event.event_date}T${event.end_time || event.start_time || '23:59:59'}`)
    : null;
  const hasEnded = !!eventEnd && !Number.isNaN(eventEnd.getTime()) && eventEnd < new Date();
  const isEditLocked = hasEnded && profile?.role !== 'admin';
  const requestedScreen = eventManageScreen(searchParams.get('section'));
  const screen = requestedScreen === 'edit' && isEditLocked ? null : requestedScreen;
  const statusFilter = participantStatusFilter(searchParams.get('status'));
  const contributionsQuery = useCommunityContributions({
    countryId: event?.country_id ?? null,
    eventId: id ?? null,
    status: 'confirmed',
    limit: 200,
    offset: 0,
  }, canManage && canMonetize && Boolean(id));
  const participantsQuery = useCommunityEventParticipants(canManage && id ? id : null, null);
  const participants = (participantsQuery.data ?? []).map((participant) => ({
    ...participant,
    id: participant.registration_id,
    profiles: {
      full_name: participant.full_name,
      username: participant.username,
      avatar_url: participant.avatar_url,
    },
  }));

  const fetchData = async () => {
    if (!id) return;
    const cachedEvent = readCachedEvent(id);
    if (cachedEvent) setEvent(cachedEvent);
    setIsLoading(!cachedEvent);
    try {
      const [eventResult, organizerResult] = await Promise.all([
        supabase
          .from('events')
          .select('id, title, description, organizer_id, country_id, city, venue_name, address, event_date, start_time, end_time, timezone, max_participants, contributions_enabled, contribution_currency, contribution_minimum')
          .eq('id', id)
          .maybeSingle(),
        supabase.rpc('community_is_organizer_of', { p_event_id: id }),
      ]);
      setEvent(eventResult.data);
      setIsCoOrganizer(organizerResult.data === true);
      if (eventResult.data) {
        sessionStorage.setItem(`event-management:v2:${id}`, JSON.stringify({
          event: eventResult.data,
          expiresAt: Date.now() + EVENT_CACHE_TTL,
        }));
      }
    } finally {
      setIsLoading(false);
      setIsAuthorizationLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, [id]);

  // Closing the tab with edits that are not saved asks first, as the Hub's own editors do.
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // UX gate only — checkin_participant()/mark_no_show() re-check all of this
  // server-side. Kept in step with those RPCs: a City Leader is scoped to their
  // own city, not the whole country.
  const handleCheckin = async (registrationId: string, code?: string) => {
    try {
      setProcessingId(registrationId);
      const { error } = await supabase.rpc('checkin_participant', { p_registration_id: registrationId, p_code: code || null });
      if (error) throw error;
      const participantName = participants.find((p) => p.id === registrationId)?.profiles?.full_name;
      addToast(participantName ? `${participantName} — ${t('statusPresente')}` : t('statusPresente'), 'success');
      await Promise.all([participantsQuery.refetch(), contributionsQuery.refetch()]);
    } catch (err: any) {
      console.error('Error checking in participant:', err);
      addToast(err?.message || t('errorSavingProfile'), 'error');
    } finally {
      setProcessingId(null);
    }
  };

  const handleScanDecode = async (text: string) => {
    setShowScanner(false);
    try {
      const payload = JSON.parse(text);
      if (!payload?.registration_id || !payload?.code) throw new Error('invalid');
      await handleCheckin(payload.registration_id, payload.code);
    } catch {
      addToast(t('errorSavingProfile'), 'error');
    }
  };

  /** Opens a screen of the page (or the entry) the way Settings does: a new place in the history. */
  const openScreen = (next: EventManageScreen | null, status?: ParticipantStatusFilter) => {
    const params: Record<string, string> = {};
    if (next) params.section = next;
    if (next === 'participants' && status && status !== 'all') params.status = status;
    setSearchParams(params);
  };

  if (isLoading || (!canManage && isAuthorizationLoading)) {
    return (
      <div className="ui-shell settings-shell pb-16">
        <PageHeader showOnMobile backTo={`/eventos/${id}`} title={t('events')} />
        <div className="ui-list-page" aria-busy="true">
          <section className="ui-card">
            <div className="ui-list-row">
              <Skeleton className="h-11 w-11 shrink-0" />
              <span className="ui-list-main"><Skeleton className="h-4 w-56 max-w-full" /><Skeleton className="h-3 w-32" /></span>
            </div>
          </section>
        </div>
      </div>
    );
  }

  if (!event) {
    return (
      <div className="ui-shell settings-shell pb-16">
        <PageHeader showOnMobile backTo="/eventos" title={t('events')} />
        <UiEmptyState title={t('eventNotFound')} />
      </div>
    );
  }

  if (!canManage) {
    return (
      <div className="ui-shell settings-shell pb-16">
        <PageHeader showOnMobile backTo={`/eventos/${id}`} title={event.title} />
        <UiEmptyState icon={<ShieldAlert size={26} />} title={t('createEventGate')} />
      </div>
    );
  }

  const countOf = (status: string) => participants.filter((p) => p.status === status).length;
  const participantsLoading = participantsQuery.isLoading;
  const figure = (value: number) => (participantsLoading ? '—' : value);

  const filteredParticipants = statusFilter === 'all' ? participants : participants.filter((p) => p.status === statusFilter);
  const contributionByUser = new Map(
    (contributionsQuery.data ?? []).map((contribution) => [contribution.user_id, contribution]),
  );

  const handleSaveEvent = async () => {
    if (!id) return;
    if (!form.title.trim() || !form.city.trim() || !form.event_date || !form.start_time) {
      addToast(t('fillAllRequiredFields'), 'error');
      return;
    }

    const minimumRaw = form.contribution_minimum.replace(',', '.').trim();
    const minimum = minimumRaw === '' ? null : Number(minimumRaw);
    if (minimum !== null && (!Number.isFinite(minimum) || minimum <= 0)) {
      addToast(t('evContributionInvalid'), 'error');
      return;
    }

    try {
      setIsSaving(true);
      // country_id is deliberately absent: moving an event between countries
      // is not an organizer's call, and the DB refuses it regardless.
      const { error } = await supabase
        .from('events')
        .update({
          title: form.title.trim(),
          description: form.description.trim() || null,
          city: form.city.trim(),
          venue_name: form.venue_name.trim() || null,
          address: form.address.trim() || null,
          event_date: form.event_date,
          start_time: form.start_time,
          end_time: form.end_time || null,
          max_participants: form.max_participants === '' ? null : Number(form.max_participants),
          // Only meaningful on a collecting event; a DB check keeps the two
          // consistent, so it is cleared rather than sent for the others.
          contribution_minimum: event.contributions_enabled ? minimum : null,
        })
        .eq('id', id);
      if (error) throw error;

      addToast(t('changesSaved'), 'success');
      setDraft(null);
      openScreen(null);
      await fetchData();
    } catch (err: any) {
      console.error('Error updating event:', err);
      // The scope guard raises a readable, already-localized message; anything
      // else falls back to the generic save error.
      addToast(err?.message?.startsWith('Não é possível') ? err.message : t('errorSavingProfile'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const statusLabel = (status: string) => {
    if (status === 'inscrito') return t('statusInscrito');
    if (status === 'presente') return t('statusPresente');
    if (status === 'cancelou') return t('statusCancelou');
    return t('statusNaoCompareceu');
  };
  const filterLabel = (filter: ParticipantStatusFilter) => (filter === 'all' ? t('all') || 'Todos' : statusLabel(filter));

  const dateLabel = event.event_date
    ? new Date(`${event.event_date}T00:00:00`).toLocaleDateString(language)
    : '';

  return (
    <div className="ui-shell settings-shell pb-16">
      <ConfirmDialog
        open={leaving}
        title={t('hubLeaveTitle')}
        message={fillCopy(t('hubLeaveMessage'), { section: t('editEvent') })}
        confirmLabel={t('hubLeaveConfirm')}
        onConfirm={() => { setDraft(null); setLeaving(false); screenBack(() => openScreen(null)); }}
        onCancel={() => setLeaving(false)}
      />

      {screen === null && (
        <>
          <PageHeader showOnMobile backTo={`/eventos/${id}`} title={event.title} />
          <div className="ui-list-page">
            <section className="ui-card">
              <Link to={`/eventos/${id}`} className="ui-list-row">
                <span className="ui-list-main">
                  <span className="ui-list-title settings-name">{event.title}</span>
                  <span className="ui-list-desc">{[event.city, dateLabel].filter(Boolean).join(' · ')}</span>
                </span>
                <ChevronRight className="ui-list-chevron" aria-hidden="true" />
              </Link>
            </section>

            <section>
              <h2 className="ui-list-heading">{t('detailsLabel')}</h2>
              <nav className="ui-card" aria-label={t('detailsLabel')}>
                {isEditLocked ? (
                  <div className="ui-list-row">
                    <Pencil className="ui-list-icon" aria-hidden="true" />
                    <span className="ui-list-main ui-list-desc">{t('eventEndedNoEdit')}</span>
                  </div>
                ) : (
                  <button type="button" className="ui-list-row" onClick={() => openScreen('edit')}>
                    <Pencil className="ui-list-icon" aria-hidden="true" />
                    <span className="ui-list-main ui-list-title">{t('editEvent')}</span>
                    <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                  </button>
                )}
              </nav>
            </section>

            <section>
              <h2 className="ui-list-heading">{t('participantsList')}</h2>
              <nav className="ui-card" aria-label={t('participantsList')}>
                <button type="button" className="ui-list-row" onClick={() => setShowScanner(true)}>
                  <ScanLine className="ui-list-icon" aria-hidden="true" />
                  <span className="ui-list-main ui-list-title">{t('scanQrCode')}</span>
                </button>
                <button type="button" className="ui-list-row" onClick={() => openScreen('participants')}>
                  <span className="ui-list-main ui-list-title">{t('all') || 'Todos'}</span>
                  <span className="ui-list-value">{figure(participants.length)}</span>
                  <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                </button>
                {PARTICIPANT_STATUS_FILTERS.filter((status) => status !== 'all').map((status) => (
                  <button key={status} type="button" className="ui-list-row" onClick={() => openScreen('participants', status)}>
                    <span className="ui-list-main ui-list-title">{statusLabel(status)}</span>
                    <span className="ui-list-value ui-list-value--quiet">{figure(countOf(status))}</span>
                    <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                  </button>
                ))}
              </nav>
            </section>
          </div>
        </>
      )}

      {screen === 'edit' && (
        <>
          <PageHeader
            showOnMobile
            onBack={() => (dirty ? setLeaving(true) : screenBack(() => openScreen(null)))}
            title={t('editEvent')}
            right={(
              <button
                type="button"
                className="ui-control ui-control--primary"
                onClick={handleSaveEvent}
                disabled={isSaving || !dirty}
                aria-label={t('saveChanges')}
              >
                <Check size={20} />
              </button>
            )}
          />
          <div>
            <h2 className="ui-section-label">{t('eventGeneralInfo')}</h2>
            <section className="ui-card">
              <UiField label={`${t('title')} *`}>
                <input type="text" value={form.title} onChange={(e) => setField('title', e.target.value)} />
              </UiField>
              <UiField label={t('description')}>
                <textarea rows={3} value={form.description} onChange={(e) => setField('description', e.target.value)} />
              </UiField>
            </section>

            <h2 className="ui-section-label">{t('eventDateStep')}</h2>
            <section className="ui-card">
              <UiField label={`${t('eventDate')} *`}>
                <input type="date" value={form.event_date} onChange={(e) => setField('event_date', e.target.value)} />
              </UiField>
              <UiField label={`${t('eventStartTime')} *`}>
                <input type="time" value={form.start_time} onChange={(e) => setField('start_time', e.target.value)} />
              </UiField>
              <UiField label={t('eventEndTime')}>
                <input type="time" value={form.end_time} onChange={(e) => setField('end_time', e.target.value)} />
              </UiField>
            </section>

            <h2 className="ui-section-label">{t('eventLocationStep')}</h2>
            <section className="ui-card">
              <UiField label={`${t('city')} *`}>
                <input type="text" value={form.city} onChange={(e) => setField('city', e.target.value)} />
              </UiField>
              <UiField label={t('eventVenue')}>
                <input type="text" value={form.venue_name} onChange={(e) => setField('venue_name', e.target.value)} />
              </UiField>
              <UiField label={t('eventAddress')}>
                <input type="text" value={form.address} onChange={(e) => setField('address', e.target.value)} />
              </UiField>
              <p className="ui-row-desc px-4 pb-3">{t('eventCountryLocked')}</p>
            </section>

            <h2 className="ui-section-label">{t('eventParticipantsStep')}</h2>
            <section className="ui-card">
              <UiField label={t('maxParticipants')}>
                <input
                  type="number"
                  min={1}
                  value={form.max_participants}
                  onChange={(e) => setField('max_participants', e.target.value)}
                  placeholder={t('noParticipantLimit')}
                />
              </UiField>
              {canMonetize && event.contributions_enabled && (
                <UiField label={`${t('evContributionMinimum')}${event.contribution_currency ? ` (${event.contribution_currency})` : ''}`}>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    inputMode="decimal"
                    value={form.contribution_minimum}
                    onChange={(e) => setField('contribution_minimum', e.target.value)}
                    placeholder={t('evContributionNoMinimum')}
                  />
                </UiField>
              )}
            </section>
          </div>
        </>
      )}

      {screen === 'participants' && (
        <>
          <PageHeader showOnMobile onBack={() => screenBack(() => openScreen(null))} title={t('participantsList')} />
          <div className="ui-list-page">
            <UiTabStrip
              label={t('participantsList')}
              tabs={PARTICIPANT_STATUS_FILTERS.map((filter) => ({ id: filter, label: filterLabel(filter) }))}
              value={statusFilter}
              onChange={(filter) => openScreen('participants', filter)}
            />

            <section>
              <div className="ui-list-heading-row">
                <h2 className="ui-list-heading">{t('participantsList')}</h2>
                <span className="ui-list-value--quiet mx-1 mb-2.5">{participants.length}</span>
              </div>
              <div className="ui-card">
                {participantsQuery.isLoading ? (
                  <div aria-busy="true">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div key={i} className="ui-list-row">
                        <Skeleton className="h-11 w-11 shrink-0 rounded-full" />
                        <span className="ui-list-main"><Skeleton className="h-4 w-40 max-w-full" /><Skeleton className="h-3 w-24" /></span>
                      </div>
                    ))}
                  </div>
                ) : participantsQuery.isError ? (
                  <div className="ui-list-row">
                    <span className="ui-list-main ui-list-desc">{t('noResultsForFilter')}</span>
                    <button type="button" onClick={() => participantsQuery.refetch()} className="ui-pill">{t('tryAgain')}</button>
                  </div>
                ) : filteredParticipants.length === 0 ? (
                  <div className="ui-list-row"><span className="ui-list-main ui-list-desc">{t('noResultsForFilter')}</span></div>
                ) : (
                  filteredParticipants.map((p) => {
                    const contribution = contributionByUser.get(p.user_id);
                    const contributedAmount = contribution
                      ? formatMoney(contribution.amount, contribution.currency, language)
                      : '—';
                    return (
                      <div key={p.id} className="ui-list-row">
                        <Link to={`/profile/${p.user_id}`} className="ui-row-thumb ui-row-thumb--round shrink-0" aria-label={p.profiles?.full_name || p.profiles?.username || ''}>
                          <Avatar src={p.profiles?.avatar_url} userId={p.user_id} className="h-full w-full" iconClassName="h-5 w-5" />
                        </Link>
                        <span className="ui-list-main">
                          <Link to={`/profile/${p.user_id}`} className="ui-list-title text-inherit">{p.profiles?.full_name || p.profiles?.username}</Link>
                          <span className="ui-list-desc">{statusLabel(p.status)}</span>
                          {canMonetize && event.contributions_enabled && (
                            <span className="ui-list-desc">{t('cmContribAmount')}: {contributedAmount}</span>
                          )}
                        </span>
                        {p.status === 'inscrito' && (
                          <button
                            onClick={() => handleCheckin(p.id)}
                            disabled={processingId === p.id}
                            className="ui-pill ui-pill--primary shrink-0"
                          >
                            {t('checkIn')}
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          </div>
        </>
      )}

      {showScanner && (
        <React.Suspense fallback={<div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80"><Loader2 size={28} className="animate-spin text-accent" /></div>}>
          <QrScanner onDecode={handleScanDecode} onClose={() => setShowScanner(false)} />
        </React.Suspense>
      )}
    </div>
  );
}
