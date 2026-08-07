import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, ScanLine, CheckCircle2, XCircle, Loader2, ShieldAlert, Users } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { QrScanner } from '../components/QrScanner';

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

  const fetchData = async () => {
    if (!id) return;
    setIsLoading(true);
    const { data: eventData } = await supabase.from('events').select('*').eq('id', id).maybeSingle();
    setEvent(eventData);

    const { data: participantsData } = await supabase
      .from('event_participants')
      .select('*, profiles(full_name, email)')
      .eq('event_id', id)
      .order('registered_at', { ascending: true });
    setParticipants(participantsData || []);
    setIsLoading(false);
  };

  useEffect(() => { fetchData(); }, [id]);

  const canManage = event && (
    profile?.id === event.organizer_id
    || profile?.role === 'admin'
    || (['leader', 'coordinator'].includes(profile?.platform_role) && profile?.leadership_country_id === event.country_id)
  );

  const handleCheckin = async (registrationId: string, code?: string) => {
    try {
      setProcessingId(registrationId);
      const { error } = await supabase.rpc('checkin_participant', { p_registration_id: registrationId, p_code: code || null });
      if (error) throw error;
      addToast(t('statusPresente'), 'success');
      await fetchData();
    } catch (err: any) {
      console.error('Error checking in participant:', err);
      addToast(err?.message || t('errorSavingProfile'), 'error');
    } finally {
      setProcessingId(null);
    }
  };

  const handleNoShow = async (registrationId: string) => {
    try {
      setProcessingId(registrationId);
      const { error } = await supabase.rpc('mark_no_show', { p_registration_id: registrationId });
      if (error) throw error;
      addToast(t('markNoShow'), 'success');
      await fetchData();
    } catch (err: any) {
      console.error('Error marking no-show:', err);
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

  const presentCount = participants.filter((p) => p.status === 'presente').length;
  const cancelledCount = participants.filter((p) => p.status === 'cancelou').length;
  const noShowCount = participants.filter((p) => p.status === 'nao_compareceu').length;

  const statusLabel = (status: string) => {
    if (status === 'inscrito') return t('statusInscrito');
    if (status === 'presente') return t('statusPresente');
    if (status === 'cancelou') return t('statusCancelou');
    return t('statusNaoCompareceu');
  };

  return (
    <div className="max-w-3xl mx-auto p-4 md:p-6 pb-24">
      <button onClick={() => navigate(`/eventos/${id}`)} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground mb-8 mt-4">
        <ArrowLeft size={16} /> {event.title}
      </button>

      <div className="grid grid-cols-3 gap-4 mb-8">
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
        <div className="p-6 border-b border-border flex items-center gap-2">
          <Users size={16} className="text-accent" />
          <h3 className="text-sm font-semibold text-foreground">{t('participantsList')}</h3>
        </div>
        <div className="divide-y divide-border">
          {participants.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground text-center">{t('noResultsForFilter')}</p>
          ) : (
            participants.map((p) => (
              <div key={p.id} className="p-4 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-foreground">{p.profiles?.full_name || p.profiles?.email}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{statusLabel(p.status)}</p>
                </div>
                {p.status === 'inscrito' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => handleCheckin(p.id)}
                      disabled={processingId === p.id}
                      className="px-3 py-2 bg-accent/10 hover:bg-accent/20 text-accent border border-accent/20 rounded-sm text-xs font-semibold transition-all flex items-center gap-1.5"
                    >
                      <CheckCircle2 size={14} /> {t('checkIn')}
                    </button>
                    <button
                      onClick={() => handleNoShow(p.id)}
                      disabled={processingId === p.id}
                      className="px-3 py-2 bg-surface-2 hover:bg-danger/10 text-muted-foreground hover:text-danger border border-border rounded-sm text-xs font-semibold transition-all flex items-center gap-1.5"
                    >
                      <XCircle size={14} /> {t('markNoShow')}
                    </button>
                  </div>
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
