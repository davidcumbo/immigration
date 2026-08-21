import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, ScanLine, CheckCircle2, Loader2, ShieldAlert, Users } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { QrScanner } from '../components/QrScanner';
import { cityKey } from '../lib/communityPermissions';

export function EventManagePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { t } = useLanguage();
  const { addToast } = useToast();

  const [event, setEvent] = useState<any>(null);
  const [participants, setParticipants] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showScanner, setShowScanner] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'inscrito' | 'presente' | 'cancelou' | 'nao_compareceu'>('all');
  const [isCoOrganizer, setIsCoOrganizer] = useState(false);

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
      .select('id, event_id, user_id, status, registered_at, checkin_at, checkin_by, profiles!event_participants_user_id_fkey(full_name, username)')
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
  const canManage = event && (
    profile?.id === event.organizer_id
    || profile?.role === 'admin'
    || isCoOrganizer
    || (profile?.platform_role === 'leader' && profile?.leadership_country_id === event.country_id)
    || (profile?.platform_role === 'coordinator'
        && profile?.leadership_country_id === event.country_id
        && cityKey(profile?.leadership_city) === cityKey(event.city))
  );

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

  const statusLabel = (status: string) => {
    if (status === 'inscrito') return t('statusInscrito');
    if (status === 'presente') return t('statusPresente');
    if (status === 'cancelou') return t('statusCancelou');
    return t('statusNaoCompareceu');
  };

  return (
    <div className="max-w-3xl mx-auto px-1 py-4 sm:px-4 md:p-6 pb-24">
      <button onClick={() => navigate(`/eventos/${id}`)} className="flex items-center gap-3 mb-8 mt-4 group">
        <span className="w-8 h-8 shrink-0 flex items-center justify-center rounded-sm hover:bg-foreground/5 transition-colors text-slate-400 group-hover:text-foreground">
          <ArrowLeft size={24} />
        </span>
        <span className="text-sm font-semibold text-muted-foreground group-hover:text-foreground transition-colors">{event.title}</span>
      </button>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <div className="bg-surface border border-border rounded-sm p-6 text-center">
          <div className="text-2xl font-semibold text-foreground">{registeredCount}</div>
          <div className="text-xs text-muted-foreground font-semibold mt-1">{t('statusInscrito')}</div>
        </div>
        <div className="bg-surface border border-border rounded-sm p-6 text-center">
          <div className="text-2xl font-semibold text-accent">{presentCount}</div>
          <div className="text-xs text-muted-foreground font-semibold mt-1">{t('statusPresente')}</div>
        </div>
        <div className="bg-surface border border-border rounded-sm p-6 text-center">
          <div className="text-2xl font-semibold text-foreground">{cancelledCount}</div>
          <div className="text-xs text-muted-foreground font-semibold mt-1">{t('statusCancelou')}</div>
        </div>
        <div className="bg-surface border border-border rounded-sm p-6 text-center">
          <div className="text-2xl font-semibold text-foreground">{noShowCount}</div>
          <div className="text-xs text-muted-foreground font-semibold mt-1">{t('statusNaoCompareceu')}</div>
        </div>
      </div>

      <button
        onClick={() => setShowScanner(true)}
        className="w-full mb-8 py-4 bg-milk text-slate-900 font-semibold rounded-sm text-sm flex items-center justify-center gap-2 hover:opacity-90 transition-all"
      >
        <ScanLine size={18} /> {t('scanQrCode')}
      </button>

      <div className="bg-surface border border-border rounded-sm overflow-hidden">
        <div className="p-6 border-b border-border flex flex-col sm:flex-row sm:items-center gap-4 sm:justify-between">
          <div className="flex items-center gap-2">
            <Users size={16} className="text-accent" />
            <h3 className="text-sm font-semibold text-foreground">{t('participantsList')}</h3>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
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
                className={`px-3 py-1.5 rounded-sm text-xs font-semibold transition-all border ${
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
            filteredParticipants.map((p) => (
              <div key={p.id} className="p-4 flex items-center justify-between gap-4">
                <div>
                  <Link to={`/profile/${p.user_id}`} className="text-sm font-semibold text-foreground hover:text-accent transition-colors">
                    {p.profiles?.full_name || p.profiles?.username}
                  </Link>
                  <p className="text-xs text-muted-foreground mt-0.5">{statusLabel(p.status)}</p>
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
            ))
          )}
        </div>
      </div>

      {showScanner && (
        <QrScanner onDecode={handleScanDecode} onClose={() => setShowScanner(false)} />
      )}
    </div>
  );
}
