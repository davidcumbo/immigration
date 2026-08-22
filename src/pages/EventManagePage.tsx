import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, ScanLine, CheckCircle2, Loader2, ShieldAlert, Users, Coins, CalendarCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { QrScanner } from '../components/QrScanner';
import { cityKey } from '../lib/communityPermissions';
import { useCommunityContributions } from '../hooks/queries/useCommunityManagement';
import { formatMoney } from '../components/community/CommunityShared';

export function EventManagePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { t, language } = useLanguage();
  const { addToast } = useToast();

  const [event, setEvent] = useState<any>(null);
  const [participants, setParticipants] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showScanner, setShowScanner] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'inscrito' | 'presente' | 'cancelou' | 'nao_compareceu'>('all');
  const [isCoOrganizer, setIsCoOrganizer] = useState(false);

  const canManage = Boolean(event && (
    profile?.id === event.organizer_id
    || profile?.role === 'admin'
    || isCoOrganizer
    || (profile?.platform_role === 'leader' && profile?.leadership_country_id === event.country_id)
    || (profile?.platform_role === 'coordinator'
        && profile?.leadership_country_id === event.country_id
        && cityKey(profile?.leadership_city) === cityKey(event.city))
  ));
  const contributionsQuery = useCommunityContributions({
    countryId: event?.country_id ?? null,
    eventId: id ?? null,
    status: 'confirmed',
    limit: 200,
    offset: 0,
  }, canManage && Boolean(id));

  const fetchData = async () => {
    if (!id) return;
    setIsLoading(true);
    const { data: eventData } = await supabase.from('events').select('*').eq('id', id).maybeSingle();
    setEvent(eventData);

    // Co-organizers are assigned through Community Management rather than
    // events.organizer_id, so the flag has to come from the server.
    const { data: coOrganizer } = await supabase.rpc('community_is_organizer_of', { p_event_id: id });
    setIsCoOrganizer(coOrganizer === true);

    // event_participants has two FKs to profiles (user_id, checkin_by) — the
    // embed must name which one, or PostgREST rejects it as ambiguous.
    //
    // Columns are listed explicitly rather than `*`: qr_code is no longer
    // granted to authenticated sessions (it is the attendance credential), so a
    // star-select would fail outright. The profile embed asks for username
    // instead of email — an organizer has no operational need for the address.
    const { data: participantsData, error: participantsError } = await supabase
      .from('event_participants')
      .select('id, event_id, user_id, status, registered_at, checkin_at, checkin_by, contribution_declared, profiles!event_participants_user_id_fkey(full_name, username, avatar_url)')
      .eq('event_id', id)
      .order('registered_at', { ascending: true });
    if (participantsError) console.error('Error fetching participants:', participantsError);
    setParticipants(participantsData || []);
    setIsLoading(false);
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
      await fetchData();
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

  if (isLoading) {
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

  const filteredParticipants = statusFilter === 'all' ? participants : participants.filter((p) => p.status === statusFilter);
  const contributionByUser = new Map(
    (contributionsQuery.data ?? []).map((contribution) => [contribution.user_id, contribution]),
  );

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

      <section className="mb-6 overflow-hidden rounded-sm border border-border bg-surface" aria-label={t('participantsList')}>
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <CalendarCheck size={18} className="text-accent" />
            <h2 className="text-sm font-bold text-foreground">{event.title}</h2>
          </div>
          <button
            onClick={() => setShowScanner(true)}
            className="flex h-9 items-center justify-center gap-2 rounded-sm bg-accent px-4 text-xs font-bold text-black transition-colors hover:bg-[#1a8cd8]"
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
              <div className={`text-xl font-bold ${accent ? 'text-accent' : 'text-foreground'}`}>{value}</div>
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
          {filteredParticipants.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground text-center">{t('noResultsForFilter')}</p>
          ) : (
            filteredParticipants.map((p) => {
              const contribution = contributionByUser.get(p.user_id);
              const contributedAmount = contribution
                ? formatMoney(contribution.amount, contribution.currency, language)
                : p.contribution_declared != null && event.contributions_enabled
                  ? formatMoney(p.contribution_declared, event.contribution_currency, language)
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
                    {!contribution && p.contribution_declared != null && <span className="text-[10px] text-muted-foreground">({t('evRequestPending')})</span>}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="hidden min-w-[110px] text-right sm:block">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{t('cmContribAmount')}</p>
                    <p className="mt-1 text-sm font-bold text-foreground">{contributedAmount}</p>
                    {!contribution && p.contribution_declared != null && <p className="text-[10px] text-muted-foreground">{t('evRequestPending')}</p>}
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
        <QrScanner onDecode={handleScanDecode} onClose={() => setShowScanner(false)} />
      )}
    </div>
  );
}
