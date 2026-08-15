import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';
import { Calendar, MapPin, Users, Clock, ArrowLeft, CheckCircle2, Settings, Loader2, User as UserIcon, Download, FileDown } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';

export function EventDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { t } = useLanguage();
  const { addToast } = useToast();

  const [event, setEvent] = useState<any>(null);
  const [registration, setRegistration] = useState<any>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fetchEvent = async () => {
    if (!id) return;
    setIsLoading(true);
    const { data } = await supabase
      .from('events')
      .select('*, countries(name), organizer:profiles!events_organizer_id_fkey(full_name)')
      .eq('id', id)
      .maybeSingle();
    setEvent(data);

    if (profile?.id) {
      const { data: reg } = await supabase
        .from('event_participants')
        .select('*')
        .eq('event_id', id)
        .eq('user_id', profile.id)
        .maybeSingle();
      setRegistration(reg);
      if (reg && reg.status === 'inscrito') {
        const payload = JSON.stringify({ event_id: id, user_id: profile.id, registration_id: reg.id, code: reg.qr_code });
        QRCode.toDataURL(payload, { margin: 1, width: 320, color: { dark: '#000000', light: '#ffffff' } })
          .then(setQrDataUrl)
          .catch(() => setQrDataUrl(''));
      }
    }
    setIsLoading(false);
  };

  useEffect(() => { fetchEvent(); }, [id, profile?.id]);

  const handleParticipate = async () => {
    if (!id) return;
    try {
      setIsSubmitting(true);
      const { error } = await supabase.rpc('register_for_event', { p_event_id: id });
      if (error) throw error;
      addToast(t('registrationConfirmed'), 'success');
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

  const handleDownloadPdf = () => {
    if (!qrDataUrl || !event) return;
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

  return (
    <div className="max-w-2xl mx-auto px-1 py-4 sm:px-4 md:p-6 pb-24">
      <button onClick={() => navigate('/eventos')} className="flex items-center gap-3 mb-8 mt-4 group">
        <span className="w-8 h-8 shrink-0 flex items-center justify-center rounded-sm hover:bg-foreground/5 transition-colors text-slate-400 group-hover:text-foreground">
          <ArrowLeft size={24} />
        </span>
        <span className="text-sm font-semibold text-muted-foreground group-hover:text-foreground transition-colors">{t('events')}</span>
      </button>

      <div className="bg-surface border border-border rounded-sm overflow-hidden">
        <div className="p-8 border-b border-border flex items-start justify-between gap-4">
          <div>
            <span className="inline-block px-2.5 py-1 bg-accent/10 text-accent border border-accent/20 rounded-sm text-xs font-semibold mb-4">
              {t(`eventCategory_${event.category}`)}
            </span>
            <h1 className="text-xl font-semibold text-foreground mb-2">{event.title}</h1>
            {event.description && <p className="text-sm text-muted-foreground leading-relaxed">{event.description}</p>}
          </div>
          <div className="w-14 h-14 shrink-0 bg-accent/10 rounded-sm flex items-center justify-center border border-accent/20">
            <Calendar size={26} className="text-accent" />
          </div>
        </div>

        <div className="p-8 grid grid-cols-1 sm:grid-cols-2 gap-4 border-b border-border">
          <div className="flex items-center gap-2 text-sm text-foreground"><MapPin size={16} className="text-accent" /> {event.city}{event.countries?.name ? `, ${event.countries.name}` : ''}</div>
          <div className="flex items-center gap-2 text-sm text-foreground"><Clock size={16} className="text-accent" /> {new Date(event.event_date).toLocaleDateString()} · {event.start_time?.slice(0, 5)}{event.end_time ? ` - ${event.end_time.slice(0, 5)}` : ''}</div>
          <div className="flex items-center gap-2 text-sm text-foreground"><UserIcon size={16} className="text-accent" /> {event.organizer?.full_name || t('organizer')}</div>
          <div className="flex items-center gap-2 text-sm text-foreground"><Users size={16} className="text-accent" /> {event.participant_count}{event.max_participants ? `/${event.max_participants}` : ` (${t('unlimited')})`}</div>
        </div>

        <div className="p-8">
          {!registration && (
            <button
              onClick={handleParticipate}
              disabled={isSubmitting || (event.max_participants && event.participant_count >= event.max_participants)}
              className="w-full py-4 bg-milk text-slate-900 font-semibold rounded-sm text-sm hover:opacity-90 transition-all disabled:opacity-40"
            >
              {event.max_participants && event.participant_count >= event.max_participants ? t('eventFull') : t('participate')}
            </button>
          )}

          {registration?.status === 'inscrito' && (
            <div className="text-center space-y-6">
              <div className="flex items-center justify-center gap-2 text-accent font-semibold text-sm">
                <CheckCircle2 size={18} /> {t('registrationConfirmed')}
              </div>
              {qrDataUrl && (
                <div>
                  <img src={qrDataUrl} alt="QR Code" className="mx-auto rounded-sm border border-border" />
                  <p className="text-xs text-muted-foreground mt-3">{t('oneTimeUseQr')}</p>
                  <div className="flex items-center justify-center gap-3 mt-4">
                    <button
                      onClick={handleDownloadImage}
                      className="flex items-center gap-2 px-4 py-2.5 bg-surface-2 border border-border rounded-sm text-xs font-semibold text-foreground hover:border-accent/30 transition-all"
                    >
                      <Download size={14} /> {t('downloadImage')}
                    </button>
                    <button
                      onClick={handleDownloadPdf}
                      className="flex items-center gap-2 px-4 py-2.5 bg-surface-2 border border-border rounded-sm text-xs font-semibold text-foreground hover:border-accent/30 transition-all"
                    >
                      <FileDown size={14} /> {t('downloadPdf')}
                    </button>
                  </div>
                </div>
              )}
              <button
                onClick={handleCancel}
                disabled={isSubmitting}
                className="text-sm text-danger font-semibold hover:underline"
              >
                {t('cancelRegistration')}
              </button>
            </div>
          )}

          {registration?.status === 'presente' && (
            <div className="flex items-center justify-center gap-2 text-accent font-semibold text-sm">
              <CheckCircle2 size={18} /> {t('statusPresente')}
            </div>
          )}

          {registration?.status === 'cancelou' && (
            <button
              onClick={handleParticipate}
              disabled={isSubmitting}
              className="w-full py-4 bg-milk text-slate-900 font-semibold rounded-sm text-sm hover:opacity-90 transition-all"
            >
              {t('participate')}
            </button>
          )}

          {canManage && (
            <button
              onClick={() => navigate(`/eventos/${id}/gerir`)}
              className="w-full mt-4 py-3 bg-surface-2 border border-border text-foreground font-semibold rounded-sm text-sm flex items-center justify-center gap-2 hover:border-accent/30 transition-all"
            >
              <Settings size={16} /> {t('manageEvent')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
