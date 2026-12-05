import React, { useEffect, useMemo, useState } from 'react';
import { PageHeader } from '../components/ui/PageHeader';
import { UiEmptyState, UiField } from '../components/ui/Surface';
import { Skeleton } from '../components/ui/Skeleton';
import '../components/ui/listRows.css';
import { useParams, useNavigate } from 'react-router-dom';
import { useEntityView } from '../lib/recommendations/useEntityView';
import { Calendar, MapPin, Users, Clock, CheckCircle2, ChevronRight, Settings, Loader2, User as UserIcon, Download, FileDown } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { fetchPublicEvent } from '../lib/publicSeoDetail';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { formatCount } from '../lib/formatCount';
import { useToast } from '../lib/ToastContext';
import { AddToCalendarButton } from '../components/AddToCalendarButton';
import { toCalendarEvent, CalendarError, type CalendarEvent } from '../lib/calendar';
import { mediaSrc } from '../lib/platform';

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
    return (
      <div className="ui-shell settings-shell pb-28">
        <PageHeader showOnMobile backTo="/eventos" title={t('events')} />
        <div className="ui-list-page" aria-busy="true">
          <section className="ui-card">
            <div className="ui-list-row">
              <Skeleton className="h-11 w-11 shrink-0" />
              <span className="ui-list-main"><Skeleton className="h-4 w-56 max-w-full" /><Skeleton className="h-3 w-24" /></span>
            </div>
          </section>
          <section>
            <h2 className="ui-list-heading">{t('detailsLabel')}</h2>
            <div className="ui-card">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="ui-list-row">
                  <Skeleton className="h-6 w-6 shrink-0" />
                  <span className="ui-list-main"><Skeleton className="h-3 w-16" /><Skeleton className="h-4 w-44 max-w-full" /></span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    );
  }

  if (!event) {
    return (
      <div className="ui-shell settings-shell pb-28">
        <PageHeader showOnMobile backTo="/eventos" title={t('events')} />
        <UiEmptyState icon={<Calendar size={26} />} title={t('eventNotFound')} />
      </div>
    );
  }

  const isOrganizer = profile?.id === event.organizer_id;
  const canManage = isOrganizer || profile?.role === 'admin' || (['leader', 'coordinator'].includes(profile?.platform_role) && profile?.leadership_country_id === event.country_id);
  const locale = { en: 'en-GB', pt: 'pt-PT', fr: 'fr-FR', es: 'es-ES', sw: 'sw' }[language] || 'en-GB';
  const rawEventDate = event.event_date ? new Date(`${event.event_date}T00:00:00`) : null;
  const validEventDate = rawEventDate && !Number.isNaN(rawEventDate.getTime()) ? rawEventDate : null;
  const longDate = validEventDate
    ? new Intl.DateTimeFormat(locale, { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }).format(validEventDate)
    : '';
  // Only the first letter is raised: the CSS `capitalize` it replaces made every word a title ("De Novembro De 2026").
  const eventDateLabel = longDate.charAt(0).toLocaleUpperCase(locale) + longDate.slice(1);
  const locationLabel = [event.city, event.countries?.name].filter(Boolean).join(', ');
  const participantCount = Number(event.participant_count) || 0;
  const maxParticipants = Number(event.max_participants) || 0;
  const hasCapacityLimit = maxParticipants > 0;
  const isFull = hasCapacityLimit && participantCount >= maxParticipants;
  const eventEnd = event.event_date ? new Date(`${event.event_date}T${event.end_time || event.start_time || '23:59:59'}`) : null;
  const isPastEvent = !!eventEnd && !Number.isNaN(eventEnd.getTime()) && eventEnd < new Date();
  const timeLabel = [event.start_time?.slice(0, 5), event.end_time?.slice(0, 5)].filter(Boolean).join(' – ');

  // The one way into an event from this page. Pulled out of the JSX below
  // because a second, cut-down copy of it used to live in the 'cancelou' branch:
  // a bare "Participar" button with no amount field, which on an event that
  // collects could never succeed — handleParticipate refuses an empty
  // contribution and there was nowhere to type one. Keeping the flow in exactly
  // one place is what stops a variant like that reappearing; the cancelled state
  // now reports the cancellation instead of offering a broken button.
  const participateBlock = (
    <>
      {event.contributions_enabled && (
        <section>
          <h2 className="ui-section-label">{t('evContributionRequired')}</h2>
          <div className="ui-card">
            <UiField label={`${t('evContributionAmount')}${event.contribution_currency ? ` (${event.contribution_currency})` : ''}`}>
              <input
                type="number"
                min={event.contribution_minimum ?? 0.01}
                step="0.01"
                inputMode="decimal"
                value={contributionInput}
                onChange={(e) => setContributionInput(e.target.value)}
                placeholder="0.00"
              />
            </UiField>
            {event.contribution_minimum != null && (
              <p className="px-4 pb-3 text-xs font-semibold text-accent">
                {t('evContributionMinimumIs')} {Number(event.contribution_minimum).toFixed(2)} {event.contribution_currency}
              </p>
            )}
            <p className="ui-row-desc px-4 pb-3">{t('evContributionExplain')}</p>
          </div>
        </section>
      )}
      <button
        onClick={handleParticipate}
        disabled={isSubmitting || isFull}
        className="ui-pill ui-pill--primary w-full disabled:opacity-50"
      >
        {isSubmitting && <Loader2 size={16} className="animate-spin" />}
        {isFull ? t('eventFull')
          : event.contributions_enabled ? t('evRequestParticipation')
          : t('participate')}
      </button>
    </>
  );

  return (
    <div className="ui-shell settings-shell pb-28">
      <PageHeader showOnMobile backTo="/eventos" title={t('events')} />

      <div className="ui-list-page">
        <section className="ui-card">
          <div className="ui-list-row">
            <span className="ui-row-thumb shrink-0"><Calendar size={20} aria-hidden="true" /></span>
            <span className="ui-list-main">
              <span className="ui-list-title settings-name">{event.title}</span>
              <span className="ui-list-desc">{t(`eventCategory_${event.category}`)}</span>
            </span>
          </div>
        </section>

        <section>
          <h2 className="ui-list-heading">{t('detailsLabel')}</h2>
          <div className="ui-card">
            <DetailRow icon={Calendar} label={t('eventDate')} value={eventDateLabel || '—'} />
            <DetailRow icon={Clock} label={t('time')} value={timeLabel || '—'} />
            <DetailRow icon={MapPin} label={t('location')} value={locationLabel || '—'} />
            <DetailRow icon={UserIcon} label={t('organizer')} value={event.organizer?.full_name || t('organizer')} />
          </div>
        </section>

        {event.description && (
          <section>
            <h2 className="ui-list-heading">{t('about')}</h2>
            <div className="ui-card ui-card--padded">
              <p className="ui-row-title whitespace-pre-line">{event.description}</p>
            </div>
          </section>
        )}

        <section>
          <h2 className="ui-list-heading">{t('participantsList')}</h2>
          <div className="ui-card">
            <div className="ui-list-row">
              <Users className="ui-list-icon" aria-hidden="true" />
              <span className="ui-list-main ui-list-title">{t('eventParticipantsStep')}</span>
              <span className="ui-list-value">{formatCount(participantCount, language)}</span>
            </div>
            <div className="ui-list-row">
              <span className="ui-list-icon" aria-hidden="true" />
              <span className="ui-list-main ui-list-title">{t('maxParticipants')}</span>
              <span className="ui-list-value ui-list-value--quiet">{hasCapacityLimit ? maxParticipants : t('unlimited')}</span>
            </div>
            {canManage && (
              <button type="button" className="ui-list-row" onClick={() => navigate(`/eventos/${id}/gerir`)}>
                <Settings className="ui-list-icon" aria-hidden="true" />
                <span className="ui-list-main ui-list-title">{t('manageEvent')}</span>
                <ChevronRight className="ui-list-chevron" aria-hidden="true" />
              </button>
            )}
          </div>
        </section>

        {isRegistrationLoading ? (
          <section className="ui-card" aria-busy="true">
            <div className="ui-list-row">
              <Loader2 size={20} className="animate-spin text-muted-foreground" />
              <span className="ui-list-main ui-list-desc">{t('loading')}</span>
            </div>
          </section>
        ) : (
          <>
            {!registration && isPastEvent && (
              <section className="ui-card">
                <div className="ui-list-row"><span className="ui-list-main ui-list-desc">{t('eventEnded')}</span></div>
              </section>
            )}

            {!registration && !isPastEvent && participateBlock}

            {registration?.status === 'pendente' && (
              <section className="ui-card">
                <div className="ui-list-row">
                  <Clock className="ui-list-icon" aria-hidden="true" />
                  <span className="ui-list-main">
                    <span className="ui-list-title">{t('evRequestPending')}</span>
                    <span className="ui-list-desc">{t('evRequestPendingHint')}</span>
                  </span>
                </div>
                {registration.contribution_declared !== null && (
                  <div className="ui-list-row">
                    <span className="ui-list-icon" aria-hidden="true" />
                    <span className="ui-list-main ui-list-title">{t('evYourContribution')}</span>
                    <span className="ui-list-value">{registration.contribution_declared} {event?.contribution_currency}</span>
                  </div>
                )}
              </section>
            )}

            {registration?.status === 'rejeitado' && (
              <section className="ui-card">
                <div className="ui-list-row"><span className="ui-list-main ui-list-desc">{t('evRequestRejected')}</span></div>
              </section>
            )}

            {registration?.status === 'inscrito' && (
              <section className="ui-card">
                <div className="ui-list-row">
                  <CheckCircle2 className="ui-list-icon ui-list-icon--accent" aria-hidden="true" />
                  <span className="ui-list-main ui-list-title">{t('evAlreadyParticipant')}</span>
                </div>
                {qrDataUrl && (
                  <div className="ui-row ui-row--actions">
                    <img src={mediaSrc(qrDataUrl)} alt="QR Code" className="mx-auto w-full max-w-[220px] bg-white" />
                    <p className="ui-row-desc text-center">{t('oneTimeUseQr')}</p>
                    <div className="grid grid-cols-2 gap-2">
                      <button onClick={handleDownloadImage} className="ui-pill ui-pill--keep-label">
                        <Download size={14} /> {t('downloadImage')}
                      </button>
                      <button onClick={handleDownloadPdf} className="ui-pill ui-pill--keep-label">
                        <FileDown size={14} /> {t('downloadPdf')}
                      </button>
                    </div>
                  </div>
                )}
                <div className="ui-row ui-row--actions">
                  <button onClick={handleCancel} disabled={isSubmitting} className="ui-pill disabled:opacity-50">
                    {t('cancelRegistration')}
                  </button>
                </div>
              </section>
            )}

            {registration?.status === 'presente' && (
              <section className="ui-card">
                <div className="ui-list-row">
                  <CheckCircle2 className="ui-list-icon ui-list-icon--accent" aria-hidden="true" />
                  <span className="ui-list-main ui-list-title">{t('statusPresente')}</span>
                </div>
              </section>
            )}

            {/* Someone who cancelled is told so, rather than being offered the
                place again — a cancellation is a decision the page reports
                back, not a state it invites you straight out of. */}
            {registration?.status === 'cancelou' && (
              <section className="ui-card">
                <div className="ui-list-row">
                  <span className="ui-list-main ui-list-desc">{isPastEvent ? t('eventEnded') : t('evYouCancelled')}</span>
                </div>
              </section>
            )}
          </>
        )}

        {/* Only shown once isConfirmed above is true — calendarEvent is null
            otherwise, and the button renders nothing for a null event.
            Never marks anyone as attending; it is purely an export. */}
        <AddToCalendarButton event={calendarEvent} />
      </div>
    </div>
  );
}

/** A fact about the event, as a row: its icon, what it is, then the value in full — wrapping, never cut. */
function DetailRow({ icon: Icon, label, value }: {
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  label: string;
  value: string;
}) {
  return (
    <div className="ui-list-row">
      <Icon className="ui-list-icon" aria-hidden />
      <span className="ui-list-main">
        <span className="ui-list-desc">{label}</span>
        <span className="ui-list-title">{value}</span>
      </span>
    </div>
  );
}
