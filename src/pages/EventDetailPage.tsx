import React, { useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useEntityView } from '../lib/recommendations/useEntityView';
import { Calendar, MapPin, Users, Clock, ArrowLeft, CheckCircle2, Settings, Loader2, User as UserIcon, Download, FileDown, Coins } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { fetchPublicEvent } from '../lib/publicSeoDetail';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { AddToCalendarButton } from '../components/AddToCalendarButton';
import { toCalendarEvent, CalendarError, type CalendarEvent } from '../lib/calendar';

const EVENT_DETAIL_CACHE_TTL = 5 * 60 * 1000;

function readCachedEventDetail(eventId?: string) {
  if (!eventId || typeof window === 'undefined') return null;
  try {
    const cached = JSON.parse(sessionStorage.getItem(`event-detail:${eventId}`) || 'null');
    return cached?.expiresAt > Date.now() ? cached.event : null;
  } catch {
    return null;
  }
}

function cacheEventDetail(eventId: string, event: any) {
  try {
    // Only public event metadata is cached. Registration, QR credentials and
    // management permissions always come from fresh, protected server calls.
    sessionStorage.setItem(`event-detail:${eventId}`, JSON.stringify({
      event,
      expiresAt: Date.now() + EVENT_DETAIL_CACHE_TTL,
    }));
  } catch {
    // Storage can be unavailable in private browsing; the network path remains valid.
  }
}

export function EventDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { t, language } = useLanguage();
  const { addToast } = useToast();

  const [event, setEvent] = useState<any>(() => readCachedEventDetail(id));
  const [registration, setRegistration] = useState<any>(null);

  useEntityView('event', id, 'event_detail');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [isLoading, setIsLoading] = useState(() => !readCachedEventDetail(id));
  const [isRegistrationLoading, setIsRegistrationLoading] = useState(() => Boolean(profile?.id));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [contributionInput, setContributionInput] = useState('');

  // Only appears once the registration is actually confirmed — not for a
  // pending request or one that was refused. Calendar export is otherwise
  // fully independent of participation: this gate is the only place the two
  // touch.
  const isConfirmed = registration?.status === 'inscrito' || registration?.status === 'presente';
  const calendarEvent: CalendarEvent | null = useMemo(() => {
    if (!event || !isConfirmed) return null;
    try {
      return toCalendarEvent(event);
    } catch (err) {
      if (!(err instanceof CalendarError)) console.error('Calendar normalization failed:', err);
      return null;
    }
  }, [event, isConfirmed]);

  const fetchEvent = async (showPageLoader = false) => {
    if (!id) return;
    const cachedEvent = readCachedEventDetail(id);
    if (cachedEvent) setEvent(cachedEvent);
    if (showPageLoader && !cachedEvent) setIsLoading(true);
    setIsRegistrationLoading(Boolean(profile?.id));
    setQrDataUrl('');

    try {
      // Anonymous visitors: `events` has no anon grant, and the individual event page is the
      // intended public surface here (the /eventos list is not). Signed-in visitors keep the
      // direct read — it is the same data shape, just via RLS rather than the public RPC.
      const eventRequest = profile?.id
        ? supabase
          .from('events')
          .select('*, countries(name), organizer:profiles!events_organizer_id_fkey(full_name)')
          .eq('id', id)
          .maybeSingle()
        : fetchPublicEvent(id as string).then((publicEvent) => ({
          // Reshaped to match the authenticated query above (`countries(name)`,
          // `organizer.full_name`) so the render code below needs no anon-specific branches.
          // `organizer_id` and `id`-based ownership checks stay undefined for an anonymous
          // viewer, which is correct — there is no viewer to own anything here.
          data: publicEvent ? {
            ...publicEvent,
            countries: publicEvent.country_name ? { name: publicEvent.country_name } : null,
            organizer: publicEvent.organizer,
          } : null,
          error: null,
        }));
      const registrationRequest = profile?.id
        ? supabase
          .from('event_participants')
          .select('id, event_id, user_id, status, registered_at, checkin_at, contribution_declared')
          .eq('event_id', id)
          .eq('user_id', profile.id)
          .maybeSingle()
        : Promise.resolve({ data: null, error: null });

      const [eventResult, registrationResult] = await Promise.all([eventRequest, registrationRequest]);
      if (eventResult.data) {
        setEvent(eventResult.data);
        cacheEventDetail(id, eventResult.data);
      } else if (!cachedEvent) {
        setEvent(null);
      }

      // Surfaced deliberately: this lookup decides whether the page offers to
      // register or shows the existing request, so a silent failure makes the
      // page invite someone to request a place they already asked for. That is
      // exactly what an ungranted column did here once (contribution_declared,
      // fixed in 20260822110000) — Postgres refuses the whole statement, and
      // discarding the error made it look like there was simply no registration.
      if (registrationResult.error) {
        console.error('Could not load your registration for this event:', registrationResult.error);
      }
      const reg = registrationResult.data;
      setRegistration(reg);
      if (reg?.status === 'inscrito' && profile?.id) {
        void (async () => {
          const { data } = await supabase.rpc('my_event_qr', { p_event_id: id });
          const qr = data as { registration_id: string; code: string } | null;
          if (!qr?.code) return;
          const payload = JSON.stringify({
            event_id: id,
            user_id: profile.id,
            registration_id: qr.registration_id,
            code: qr.code,
          });
          const { default: QRCode } = await import('qrcode');
          const dataUrl = await QRCode.toDataURL(payload, {
            margin: 1,
            width: 320,
            color: { dark: '#000000', light: '#ffffff' },
          });
          setQrDataUrl(dataUrl);
        })().catch(() => setQrDataUrl(''));
      }
    } finally {
      setIsLoading(false);
      setIsRegistrationLoading(false);
    }
  };

  useEffect(() => {
    const cachedEvent = readCachedEventDetail(id);
    if (cachedEvent) {
      setEvent(cachedEvent);
      setIsLoading(false);
    }
    void fetchEvent(!cachedEvent);
  }, [id, profile?.id]);

  const handleParticipate = async () => {
    if (!id) return;

    // Events that collect turn joining into a *request*: the member declares
    // what they will contribute and a leader confirms it. The server enforces
    // this too — it refuses a collecting event without a valid amount.
    let contribution: number | null = null;
    if (event?.contributions_enabled) {
      const parsed = Number(contributionInput.replace(',', '.'));
      if (!Number.isFinite(parsed) || parsed <= 0) {
        addToast(t('evContributionInvalid'), 'error');
        return;
      }
      // Checked here only so the member gets a localized message naming the
      // floor. register_for_event() re-checks and refuses regardless, which is
      // what actually enforces it.
      const minimum = event.contribution_minimum;
      if (minimum != null && parsed < Number(minimum)) {
        addToast(
          `${t('evContributionBelowMinimum')} ${Number(minimum).toFixed(2)} ${event.contribution_currency ?? ''}`.trim(),
          'error',
        );
        return;
      }
      contribution = parsed;
    }

    try {
      setIsSubmitting(true);
      const { data, error } = await supabase.rpc('register_for_event', {
        p_event_id: id,
        p_contribution: contribution,
      });
      if (error) throw error;
      const result = data as { status?: string } | null;
      addToast(
        result?.status === 'pendente' ? t('evRequestPending') : t('registrationConfirmed'),
        'success',
      );
      setContributionInput('');
      await fetchEvent();
    } catch (err: any) {
      console.error('Error registering for event:', err);
      addToast(err?.message === 'Este evento já atingiu o número máximo de participantes' ? t('eventFull') : t('errorSavingProfile'), 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const ticketFileName = () => (event?.title || 'evento').normalize('NFD').replace(/\p{Mn}/gu, '').replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase();

  const handleDownloadImage = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `bilhete-${ticketFileName()}.png`;
    a.click();
  };

  const handleDownloadPdf = async () => {
    if (!qrDataUrl || !event) return;
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.text(event.title, 15, 20);
    doc.setFontSize(11);
    doc.text(`${event.city}${event.countries?.name ? `, ${event.countries.name}` : ''}`, 15, 30);
    doc.text(`${new Date(event.event_date).toLocaleDateString()} · ${event.start_time?.slice(0, 5) || ''}`, 15, 38);
    doc.addImage(qrDataUrl, 'PNG', 15, 48, 80, 80);
    doc.save(`bilhete-${ticketFileName()}.pdf`);
  };

  const handleCancel = async () => {
    if (!registration) return;
    try {
      setIsSubmitting(true);
      const { error } = await supabase.rpc('cancel_my_registration', { p_registration_id: registration.id });
      if (error) throw error;
      addToast(t('cancelRegistration'), 'success');
      await fetchEvent();
    } catch (err) {
      console.error('Error cancelling registration:', err);
      addToast(t('errorSavingProfile'), 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return <div className="flex justify-center py-24"><Loader2 className="animate-spin text-muted-foreground" size={28} /></div>;
  }

  if (!event) {
    return <div className="max-w-lg mx-auto p-8 pt-24 text-center text-sm text-muted-foreground">{t('eventNotFound')}</div>;
  }

  const isOrganizer = profile?.id === event.organizer_id;
  const canManage = isOrganizer || profile?.role === 'admin' || (['leader', 'coordinator'].includes(profile?.platform_role) && profile?.leadership_country_id === event.country_id);
  const locale = { en: 'en-GB', pt: 'pt-PT', fr: 'fr-FR', es: 'es-ES' }[language] || 'en-GB';
  const rawEventDate = event.event_date ? new Date(`${event.event_date}T00:00:00`) : null;
  const eventDateLabel = rawEventDate && !Number.isNaN(rawEventDate.getTime())
    ? new Intl.DateTimeFormat(locale, { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }).format(rawEventDate)
    : '';
  const locationLabel = [event.city, event.countries?.name].filter(Boolean).join(', ');
  const participantCount = Number(event.participant_count) || 0;
  const maxParticipants = Number(event.max_participants) || 0;
  const hasCapacityLimit = maxParticipants > 0;
  const eventEnd = event.event_date ? new Date(`${event.event_date}T${event.end_time || event.start_time || '23:59:59'}`) : null;
  const isPastEvent = !!eventEnd && !Number.isNaN(eventEnd.getTime()) && eventEnd < new Date();
  // A no-show is a verdict about a date that is allowed to move.
  // mark_event_no_shows() stamps 'nao_compareceu' the morning after an event
  // ends, so an organizer who reschedules to a later month leaves that stamp
  // behind on an occurrence that no longer exists — nobody failed to show up
  // at the new date. While the end is back in the future the row is stale:
  // treat it as no registration and offer the place back. register_for_event()
  // permits exactly this overwrite (20260910220000), and participant_count
  // does not move because a no-show never released its seat.
  const isStaleNoShow = registration?.status === 'nao_compareceu' && !isPastEvent;
  const canRegister = !registration || isStaleNoShow;
  // A stale no-show is still counted in participant_count, so a full event is
  // not full *for them* — they are re-taking the seat they never gave back.
  // The server applies the same exemption, so this only keeps the button
  // honest rather than deciding anything.
  const isFull = hasCapacityLimit && participantCount >= maxParticipants && !isStaleNoShow;
  const capacityPercentage = hasCapacityLimit
    ? Math.min(100, Math.round((participantCount / maxParticipants) * 100))
    : 0;
  const timeLabel = [event.start_time?.slice(0, 5), event.end_time?.slice(0, 5)].filter(Boolean).join(' – ');

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 pb-28 sm:px-6 md:py-8">
      <button
        onClick={() => navigate('/eventos')}
        className="group mb-5 hidden items-center gap-2 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground md:flex"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-transparent transition-colors group-hover:border-border group-hover:bg-surface-2">
          <ArrowLeft size={20} />
        </span>
        <span>{t('events')}</span>
      </button>

      <article className="overflow-hidden rounded-sm border border-border bg-surface">
        <header className="border-b border-border p-5 sm:p-7">
          <div className="flex items-start justify-between gap-4 sm:gap-6">
            <div className="min-w-0">
              <span className="mb-4 inline-flex rounded-sm border border-accent/20 bg-accent/10 px-2.5 py-1 text-xs font-bold text-accent">
                {t(`eventCategory_${event.category}`)}
              </span>
              <h1 className="text-2xl font-bold leading-tight text-foreground sm:text-3xl">{event.title}</h1>
              <div className="mt-4 flex flex-col gap-2 text-sm text-muted-foreground sm:flex-row sm:flex-wrap sm:gap-x-5">
                {eventDateLabel && (
                  <span className="flex items-center gap-2 capitalize">
                    <Calendar size={16} className="shrink-0 text-accent" /> {eventDateLabel}
                  </span>
                )}
                {locationLabel && (
                  <span className="flex items-center gap-2">
                    <MapPin size={16} className="shrink-0 text-accent" /> {locationLabel}
                  </span>
                )}
              </div>
            </div>
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-sm border border-accent/20 bg-accent/10 sm:h-14 sm:w-14">
              <Calendar size={25} className="text-accent" />
            </div>
          </div>
        </header>

        <div className="grid lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="p-5 sm:p-7">
            <section aria-labelledby="event-details-heading">
              <h2 id="event-details-heading" className="mb-4 text-base font-bold text-foreground">{t('detailsLabel')}</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex min-w-0 items-start gap-3 rounded-sm border border-border bg-surface-2 p-4">
                  <Calendar size={18} className="mt-0.5 shrink-0 text-accent" />
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t('eventDate')}</p>
                    <p className="mt-1 text-sm font-semibold capitalize text-foreground">{eventDateLabel || '—'}</p>
                  </div>
                </div>
                <div className="flex min-w-0 items-start gap-3 rounded-sm border border-border bg-surface-2 p-4">
                  <Clock size={18} className="mt-0.5 shrink-0 text-accent" />
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t('time')}</p>
                    <p className="mt-1 text-sm font-semibold text-foreground">{timeLabel || '—'}</p>
                  </div>
                </div>
                <div className="flex min-w-0 items-start gap-3 rounded-sm border border-border bg-surface-2 p-4">
                  <MapPin size={18} className="mt-0.5 shrink-0 text-accent" />
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t('location')}</p>
                    <p className="mt-1 break-words text-sm font-semibold text-foreground">{locationLabel || '—'}</p>
                  </div>
                </div>
                <div className="flex min-w-0 items-start gap-3 rounded-sm border border-border bg-surface-2 p-4">
                  <UserIcon size={18} className="mt-0.5 shrink-0 text-accent" />
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t('organizer')}</p>
                    <p className="mt-1 break-words text-sm font-semibold text-foreground">{event.organizer?.full_name || t('organizer')}</p>
                  </div>
                </div>
              </div>
            </section>

            {event.description && (
              <section className="mt-6 border-t border-border pt-6" aria-labelledby="event-about-heading">
                <h2 id="event-about-heading" className="mb-3 text-base font-bold text-foreground">{t('about')}</h2>
                <p className="whitespace-pre-line text-sm leading-7 text-muted-foreground">{event.description}</p>
              </section>
            )}
          </div>

          <aside className="border-t border-border bg-surface-2 p-5 sm:p-7 lg:border-l lg:border-t-0" aria-label={t('participantsList')}>
            <div className="rounded-sm border border-border bg-surface p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t('participantsList')}</p>
                  <p className="mt-1 text-lg font-bold text-foreground">
                    {participantCount}{hasCapacityLimit ? ` / ${maxParticipants}` : ''}
                  </p>
                </div>
                <div className="flex h-9 w-9 items-center justify-center rounded-sm bg-accent/10">
                  <Users size={18} className="text-accent" />
                </div>
              </div>
              {hasCapacityLimit ? (
                <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-border" aria-label={`${capacityPercentage}%`}>
                  <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${capacityPercentage}%` }} />
                </div>
              ) : (
                <p className="mt-3 text-xs font-semibold text-accent">{t('unlimited')}</p>
              )}
            </div>

            <div className="mt-4">
              {isRegistrationLoading ? (
                <div className="flex h-11 items-center justify-center gap-2 rounded-sm border border-border bg-surface px-4 text-xs font-semibold text-muted-foreground">
                  <Loader2 size={15} className="animate-spin text-accent" />
                  {t('loading')}
                </div>
              ) : (
                <>
              {!registration && isPastEvent && (
                <div className="rounded-sm border border-border bg-surface p-4 text-center">
                  <p className="text-sm font-semibold text-muted-foreground">{t('eventEnded')}</p>
                </div>
              )}

              {canRegister && !isPastEvent && (
                <div className="space-y-3">
                  {event?.contributions_enabled && (
                    <div className="space-y-2 rounded-sm border border-accent/20 bg-surface p-4">
                      <div className="flex items-center gap-2 text-sm font-bold text-accent">
                        <Coins size={16} /> {t('evContributionRequired')}
                      </div>
                      <label className="block text-xs font-semibold text-muted-foreground">
                        {t('evContributionAmount')}
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={event.contribution_minimum ?? 0.01}
                          step="0.01"
                          inputMode="decimal"
                          value={contributionInput}
                          onChange={(e) => setContributionInput(e.target.value)}
                          className="h-10 w-full rounded-sm border border-border bg-background px-3 text-sm font-semibold text-foreground outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent/40"
                          placeholder="0.00"
                        />
                        <span className="shrink-0 text-sm font-bold text-muted-foreground">
                          {event.contribution_currency}
                        </span>
                      </div>
                      {event.contribution_minimum != null && (
                        <p className="text-xs font-semibold text-accent">
                          {t('evContributionMinimumIs')} {Number(event.contribution_minimum).toFixed(2)} {event.contribution_currency}
                        </p>
                      )}
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {t('evContributionExplain')}
                      </p>
                    </div>
                  )}
                  <button
                    onClick={handleParticipate}
                    disabled={isSubmitting || isFull}
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-sm bg-cta px-4 text-sm font-bold text-cta-foreground transition-colors hover:bg-[#1a8cd8] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {isSubmitting && <Loader2 size={16} className="animate-spin" />}
                    {isFull ? t('eventFull')
                      : event?.contributions_enabled ? t('evRequestParticipation')
                      : t('participate')}
                  </button>
                </div>
              )}

              {registration?.status === 'pendente' && (
                <div className="space-y-3 rounded-sm border border-border bg-surface p-4 text-center">
                  <div className="flex items-center justify-center gap-2 text-sm font-bold text-foreground">
                    <Clock size={16} /> {t('evRequestPending')}
                  </div>
                  {registration.contribution_declared !== null && (
                    <p className="text-sm font-semibold text-accent">
                      {t('evYourContribution')}: {registration.contribution_declared}{' '}
                      {event?.contribution_currency}
                    </p>
                  )}
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {t('evRequestPendingHint')}
                  </p>
                </div>
              )}

              {registration?.status === 'rejeitado' && (
                <div className="rounded-sm border border-border bg-surface p-4 text-center">
                  <p className="text-sm font-semibold text-muted-foreground">{t('evRequestRejected')}</p>
                </div>
              )}

              {registration?.status === 'inscrito' && (
                <div className="space-y-5 rounded-sm border border-accent/20 bg-surface p-4 text-center">
                  <div className="flex items-center justify-center gap-2 text-sm font-bold text-accent">
                    <CheckCircle2 size={18} /> {t('evAlreadyParticipant')}
                  </div>
                  {qrDataUrl && (
                    <div>
                      <img src={qrDataUrl} alt="QR Code" className="mx-auto w-full max-w-[220px] rounded-sm border border-border bg-white" />
                      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{t('oneTimeUseQr')}</p>
                      <div className="mt-4 grid grid-cols-2 gap-2">
                        <button
                          onClick={handleDownloadImage}
                          className="flex h-9 items-center justify-center gap-1.5 rounded-sm border border-border bg-surface-2 px-2 text-xs font-semibold text-foreground transition-colors hover:border-accent/40"
                        >
                          <Download size={14} /> {t('downloadImage')}
                        </button>
                        <button
                          onClick={handleDownloadPdf}
                          className="flex h-9 items-center justify-center gap-1.5 rounded-sm border border-border bg-surface-2 px-2 text-xs font-semibold text-foreground transition-colors hover:border-accent/40"
                        >
                          <FileDown size={14} /> {t('downloadPdf')}
                        </button>
                      </div>
                    </div>
                  )}
                  <button
                    onClick={handleCancel}
                    disabled={isSubmitting}
                    className="h-10 w-full rounded-sm border border-border bg-surface-2 px-4 text-xs font-semibold text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground disabled:opacity-40"
                  >
                    {t('cancelRegistration')}
                  </button>
                </div>
              )}

              {registration?.status === 'presente' && (
                <div className="flex items-center justify-center gap-2 rounded-sm border border-accent/20 bg-surface p-4 text-sm font-bold text-accent">
                  <CheckCircle2 size={18} /> {t('statusPresente')}
                </div>
              )}

              {/* Only once the event really is over. A no-show on an event that
                  has been pushed forward is handled by canRegister above, which
                  offers the participate flow again instead of this verdict. */}
              {registration?.status === 'nao_compareceu' && isPastEvent && (
                <div className="rounded-sm border border-border bg-surface p-4 text-center">
                  <p className="text-sm font-semibold text-muted-foreground">{t('statusNaoCompareceu')}</p>
                </div>
              )}

              {registration?.status === 'cancelou' && (
                isPastEvent ? (
                  <div className="rounded-sm border border-border bg-surface p-4 text-center">
                    <p className="text-sm font-semibold text-muted-foreground">{t('eventEnded')}</p>
                  </div>
                ) : (
                  <button
                    onClick={handleParticipate}
                    disabled={isSubmitting}
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-sm bg-cta px-4 text-sm font-bold text-cta-foreground transition-colors hover:bg-[#1a8cd8] disabled:opacity-40"
                  >
                    {isSubmitting && <Loader2 size={16} className="animate-spin" />}
                    {t('participate')}
                  </button>
                )
              )}
                </>
              )}

              {/* Only shown once isConfirmed above is true — calendarEvent is null
                  otherwise, and the button renders nothing for a null event.
                  Never marks anyone as attending; it is purely an export. */}
              <AddToCalendarButton event={calendarEvent} className="mt-3" />

              {canManage && (
                <button
                  onClick={() => navigate(`/eventos/${id}/gerir`)}
                  className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-border bg-surface px-4 text-sm font-semibold text-foreground transition-colors hover:border-accent/40"
                >
                  <Settings size={16} /> {t('manageEvent')}
                </button>
              )}
            </div>
          </aside>
        </div>
      </article>
    </div>
  );
}
