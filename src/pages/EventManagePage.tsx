import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, ScanLine, CheckCircle2, Loader2, ShieldAlert, Users, Coins, CalendarCheck, Pencil, Save, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cityKey } from '../lib/communityPermissions';
import { useCommunityContributions, useCommunityEventParticipants } from '../hooks/queries/useCommunityManagement';
import { formatMoney } from '../components/community/CommunityShared';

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

export function EventManagePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { t, language } = useLanguage();
  const { addToast } = useToast();

  const [event, setEvent] = useState<any>(() => readCachedEvent(id));
  const [isLoading, setIsLoading] = useState(() => !readCachedEvent(id));
  const [isAuthorizationLoading, setIsAuthorizationLoading] = useState(true);
  const [showScanner, setShowScanner] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'inscrito' | 'presente' | 'cancelou' | 'nao_compareceu'>('all');
  const [isCoOrganizer, setIsCoOrganizer] = useState(false);

  // Editing is deliberately limited to what an organizer can change without
  // moving the event out of the scope it belongs to: country is fixed, and a
  // DB trigger (20260822130000) refuses it even if this form were bypassed.
  // The same trigger closes the event to editing entirely once it has ended
  // (20260910230000) — mostly to stop a finished event being rescheduled
  // forward, which strands the no-show verdicts mark_event_no_shows() has
  // already written against the old date.
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [editForm, setEditForm] = useState({
    title: '',
    description: '',
    city: '',
    venue_name: '',
    address: '',
    event_date: '',
    start_time: '',
    end_time: '',
    max_participants: '',
    contribution_minimum: '',
  });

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
  const contributionsQuery = useCommunityContributions({
    countryId: event?.country_id ?? null,
    eventId: id ?? null,
    status: 'confirmed',
    limit: 200,
    offset: 0,
  }, canManage && Boolean(id));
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

  if (isLoading || (!canManage && isAuthorizationLoading)) {
    return <div className="flex justify-center py-24"><Loader2 className="animate-spin text-muted-foreground" size={28} /></div>;
  }

  if (!event) {
    return <div className="max-w-lg mx-auto p-8 pt-24 text-center text-sm text-muted-foreground">{t('eventNotFound')}</div>;
  }

  if (!canManage) {
    return (
      <div className="max-w-lg mx-auto p-8 pt-24 text-center">
        <ShieldAlert size={40} className="text-muted-foreground mx-auto mb-4" />
        <p className="text-sm text-muted-foreground">{t('createEventGate')}</p>
      </div>
    );
  }

  const registeredCount = participants.filter((p) => p.status === 'inscrito').length;
  const presentCount = participants.filter((p) => p.status === 'presente').length;
  const cancelledCount = participants.filter((p) => p.status === 'cancelou').length;
  const noShowCount = participants.filter((p) => p.status === 'nao_compareceu').length;
  const participantsLoading = participantsQuery.isLoading;

  const filteredParticipants = statusFilter === 'all' ? participants : participants.filter((p) => p.status === statusFilter);
  const contributionByUser = new Map(
    (contributionsQuery.data ?? []).map((contribution) => [contribution.user_id, contribution]),
  );

  const startEditing = () => {
    setEditForm({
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
    });
    setIsEditing(true);
  };

  const handleSaveEvent = async () => {
    if (!id) return;
    if (!editForm.title.trim() || !editForm.city.trim() || !editForm.event_date || !editForm.start_time) {
      addToast(t('fillAllRequiredFields'), 'error');
      return;
    }

    const minimumRaw = editForm.contribution_minimum.replace(',', '.').trim();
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
          title: editForm.title.trim(),
          description: editForm.description.trim() || null,
          city: editForm.city.trim(),
          venue_name: editForm.venue_name.trim() || null,
          address: editForm.address.trim() || null,
          event_date: editForm.event_date,
          start_time: editForm.start_time,
          end_time: editForm.end_time || null,
          max_participants: editForm.max_participants === '' ? null : Number(editForm.max_participants),
          // Only meaningful on a collecting event; a DB check keeps the two
          // consistent, so it is cleared rather than sent for the others.
          contribution_minimum: event.contributions_enabled ? minimum : null,
        })
        .eq('id', id);
      if (error) throw error;

      addToast(t('changesSaved'), 'success');
      setIsEditing(false);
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

  return (
    <div className="mx-auto max-w-4xl px-1 py-4 pb-24 sm:px-4 md:p-6">
      <button onClick={() => navigate(`/eventos/${id}`)} className="group mb-6 mt-2 flex items-center gap-3">
        <span className="w-8 h-8 shrink-0 flex items-center justify-center rounded-sm hover:bg-foreground/5 transition-colors text-slate-400 group-hover:text-foreground">
          <ArrowLeft size={24} />
        </span>
        <span className="text-sm font-semibold text-muted-foreground group-hover:text-foreground transition-colors">{event.title}</span>
      </button>

      <section className="mb-6 overflow-hidden rounded-sm border border-border bg-surface">
        <div className="flex items-center justify-between gap-3 border-b border-border p-4">
          <div className="flex items-center gap-2">
            <Pencil size={16} className="text-accent" />
            <h2 className="text-sm font-bold text-foreground">{t('editEvent')}</h2>
          </div>
          {isEditLocked ? (
            <span className="text-xs font-semibold text-muted-foreground">{t('eventEndedNoEdit')}</span>
          ) : !isEditing && (
            <button
              type="button"
              onClick={startEditing}
              className="flex h-9 items-center gap-2 rounded-sm border border-border bg-surface-2 px-3 text-xs font-bold text-foreground transition-colors hover:border-accent hover:text-accent"
            >
              <Pencil size={14} /> {t('editEvent')}
            </button>
          )}
        </div>

        {isEditing && !isEditLocked && (
          <div className="space-y-4 p-4">
            <div>
              <label className="mb-1.5 block text-xs font-bold text-muted-foreground">{t('title')} *</label>
              <input type="text" value={editForm.title} onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} className="w-full rounded-sm border border-border bg-background p-3 text-sm text-foreground outline-none transition-all focus:border-accent focus:ring-1 focus:ring-accent/30" />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-bold text-muted-foreground">{t('description')}</label>
              <textarea rows={3} value={editForm.description} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} className="w-full rounded-sm border border-border bg-background p-3 text-sm text-foreground outline-none transition-all focus:border-accent focus:ring-1 focus:ring-accent/30 resize-none" />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-bold text-muted-foreground">{t('eventDate')} *</label>
                <input type="date" value={editForm.event_date} onChange={(e) => setEditForm({ ...editForm, event_date: e.target.value })} className="w-full rounded-sm border border-border bg-background p-3 text-sm text-foreground outline-none transition-all focus:border-accent focus:ring-1 focus:ring-accent/30" />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-bold text-muted-foreground">{t('city')} *</label>
                <input type="text" value={editForm.city} onChange={(e) => setEditForm({ ...editForm, city: e.target.value })} className="w-full rounded-sm border border-border bg-background p-3 text-sm text-foreground outline-none transition-all focus:border-accent focus:ring-1 focus:ring-accent/30" />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-bold text-muted-foreground">{t('eventStartTime')} *</label>
                <input type="time" value={editForm.start_time} onChange={(e) => setEditForm({ ...editForm, start_time: e.target.value })} className="w-full rounded-sm border border-border bg-background p-3 text-sm text-foreground outline-none transition-all focus:border-accent focus:ring-1 focus:ring-accent/30" />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-bold text-muted-foreground">{t('eventEndTime')}</label>
                <input type="time" value={editForm.end_time} onChange={(e) => setEditForm({ ...editForm, end_time: e.target.value })} className="w-full rounded-sm border border-border bg-background p-3 text-sm text-foreground outline-none transition-all focus:border-accent focus:ring-1 focus:ring-accent/30" />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-bold text-muted-foreground">{t('eventVenue')}</label>
                <input type="text" value={editForm.venue_name} onChange={(e) => setEditForm({ ...editForm, venue_name: e.target.value })} className="w-full rounded-sm border border-border bg-background p-3 text-sm text-foreground outline-none transition-all focus:border-accent focus:ring-1 focus:ring-accent/30" />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-bold text-muted-foreground">{t('eventAddress')}</label>
                <input type="text" value={editForm.address} onChange={(e) => setEditForm({ ...editForm, address: e.target.value })} className="w-full rounded-sm border border-border bg-background p-3 text-sm text-foreground outline-none transition-all focus:border-accent focus:ring-1 focus:ring-accent/30" />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-bold text-muted-foreground">{t('maxParticipants')}</label>
                <input type="number" min={1} value={editForm.max_participants} onChange={(e) => setEditForm({ ...editForm, max_participants: e.target.value })} placeholder={t('noParticipantLimit')} className="w-full rounded-sm border border-border bg-background p-3 text-sm text-foreground outline-none transition-all focus:border-accent focus:ring-1 focus:ring-accent/30" />
              </div>
              {event.contributions_enabled && (
                <div>
                  <label className="mb-1.5 block text-xs font-bold text-muted-foreground">{t('evContributionMinimum')}</label>
                  <div className="flex items-center gap-2">
                    <input type="number" min="0.01" step="0.01" inputMode="decimal" value={editForm.contribution_minimum} onChange={(e) => setEditForm({ ...editForm, contribution_minimum: e.target.value })} placeholder={t('evContributionNoMinimum')} className="w-full rounded-sm border border-border bg-background p-3 text-sm text-foreground outline-none transition-all focus:border-accent focus:ring-1 focus:ring-accent/30" />
                    <span className="shrink-0 text-sm font-bold text-muted-foreground">{event.contribution_currency}</span>
                  </div>
                </div>
              )}
            </div>

            <p className="text-xs text-muted-foreground">{t('eventCountryLocked')}</p>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                disabled={isSaving}
                className="flex h-10 flex-1 items-center justify-center gap-2 rounded-sm border border-border bg-surface-2 px-4 text-sm font-semibold text-foreground transition-colors disabled:opacity-40"
              >
                <X size={16} /> {t('cancel')}
              </button>
              <button
                type="button"
                onClick={handleSaveEvent}
                disabled={isSaving}
                className="flex h-10 flex-[2] items-center justify-center gap-2 rounded-sm bg-cta px-4 text-sm font-bold text-cta-foreground transition-colors disabled:opacity-40"
              >
                {isSaving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                {t('saveChanges')}
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="mb-6 overflow-hidden rounded-sm border border-border bg-surface" aria-label={t('participantsList')}>
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <CalendarCheck size={18} className="text-accent" />
            <h2 className="text-sm font-bold text-foreground">{event.title}</h2>
          </div>
          <button
            onClick={() => setShowScanner(true)}
            className="flex h-9 items-center justify-center gap-2 rounded-sm bg-cta px-4 text-xs font-bold text-cta-foreground transition-colors hover:bg-[#1a8cd8]"
          >
            <ScanLine size={16} /> {t('scanQrCode')}
          </button>
        </div>
        <div className="grid grid-cols-2 divide-x divide-y divide-border sm:grid-cols-4 sm:divide-y-0">
          {[
            [registeredCount, t('statusInscrito'), false],
            [presentCount, t('statusPresente'), true],
            [cancelledCount, t('statusCancelou'), false],
            [noShowCount, t('statusNaoCompareceu'), false],
          ].map(([value, label, accent], index) => (
            <div key={String(label)} className={`p-4 text-center ${index === 2 ? 'sm:border-l-0' : ''}`}>
              <div className={`text-xl font-bold ${accent ? 'text-accent' : 'text-foreground'}`}>{participantsLoading ? '—' : value}</div>
              <div className="mt-1 text-[11px] font-semibold text-muted-foreground">{label}</div>
            </div>
          ))}
        </div>
      </section>

      <div className="overflow-hidden rounded-sm border border-border bg-surface">
        <div className="flex flex-col gap-4 border-b border-border p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <Users size={16} className="text-accent" />
            <h3 className="text-sm font-semibold text-foreground">{t('participantsList')}</h3>
            <span className="rounded-full border border-border bg-surface-2 px-2 py-0.5 text-[11px] font-bold text-muted-foreground">{participants.length}</span>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {([
              { id: 'all', label: t('all') || 'Todos' },
              { id: 'inscrito', label: t('statusInscrito') },
              { id: 'presente', label: t('statusPresente') },
              { id: 'cancelou', label: t('statusCancelou') },
              { id: 'nao_compareceu', label: t('statusNaoCompareceu') },
            ] as const).map((filter) => (
              <button
                key={filter.id}
                onClick={() => setStatusFilter(filter.id)}
                className={`shrink-0 rounded-sm border px-3 py-1.5 text-xs font-semibold transition-all ${
                  statusFilter === filter.id
                    ? 'bg-accent/10 border-accent text-accent'
                    : 'bg-surface-2 border-border text-muted-foreground hover:border-accent/40'
                }`}
              >
                {filter.label}
              </button>
            ))}
          </div>
        </div>
        <div className="divide-y divide-border">
          {participantsQuery.isLoading ? (
            <div className="flex items-center justify-center gap-2 p-10 text-sm font-semibold text-muted-foreground">
              <Loader2 size={18} className="animate-spin text-accent" />
              {t('loading')}
            </div>
          ) : participantsQuery.isError ? (
            <div className="p-8 text-center">
              <p className="text-sm font-semibold text-muted-foreground">{t('noResultsForFilter')}</p>
              <button onClick={() => participantsQuery.refetch()} className="mt-3 h-9 rounded-sm border border-border bg-surface-2 px-4 text-xs font-bold text-foreground hover:border-accent/40">
                {t('tryAgain')}
              </button>
            </div>
          ) : filteredParticipants.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground text-center">{t('noResultsForFilter')}</p>
          ) : (
            filteredParticipants.map((p) => {
              const contribution = contributionByUser.get(p.user_id);
              const contributedAmount = contribution
                ? formatMoney(contribution.amount, contribution.currency, language)
                : '—';
              return (
              <div key={p.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 p-4 sm:gap-4 sm:px-5">
                <Link to={`/profile/${p.user_id}`} className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-surface-2">
                  {p.profiles?.avatar_url ? (
                    <img src={p.profiles.avatar_url} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <Users size={17} className="text-muted-foreground" />
                  )}
                </Link>
                <div className="min-w-0">
                  <Link to={`/profile/${p.user_id}`} className="block truncate text-sm font-semibold text-foreground transition-colors hover:text-accent">
                    {p.profiles?.full_name || p.profiles?.username}
                  </Link>
                  <p className="mt-0.5 text-xs text-muted-foreground">{statusLabel(p.status)}</p>
                  <div className="mt-2 flex items-center gap-1.5 sm:hidden">
                    <Coins size={13} className="text-accent" />
                    <span className="text-xs font-bold text-foreground">{contributedAmount}</span>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="hidden min-w-[110px] text-right sm:block">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{t('cmContribAmount')}</p>
                    <p className="mt-1 text-sm font-bold text-foreground">{contributedAmount}</p>
                  </div>
                  {p.status === 'inscrito' && (
                  <button
                    onClick={() => handleCheckin(p.id)}
                    disabled={processingId === p.id}
                    className="px-3 py-2 bg-accent/10 hover:bg-accent/20 text-accent border border-accent/20 rounded-sm text-xs font-semibold transition-all flex items-center gap-1.5 shrink-0"
                  >
                    <CheckCircle2 size={14} /> {t('checkIn')}
                  </button>
                  )}
                </div>
              </div>
              );
            })
          )}
        </div>
      </div>

      {showScanner && (
        <React.Suspense fallback={<div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80"><Loader2 size={28} className="animate-spin text-accent" /></div>}>
          <QrScanner onDecode={handleScanDecode} onClose={() => setShowScanner(false)} />
        </React.Suspense>
      )}
    </div>
  );
}
