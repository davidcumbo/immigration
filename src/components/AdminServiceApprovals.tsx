import React, { useCallback, useEffect, useState } from 'react';
import { publicSiteUrl } from '../lib/publicSite';
import { safeExternalHref } from '../lib/safeUrl';
import { CheckCircle2, XCircle, Loader2, ExternalLink, Briefcase } from 'lucide-react';
import { cn } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { localeTag } from '../lib/i18n/language';
import {
  CONFIRMATION_LABEL_KEYS, VIDEO_MODE_LABEL_KEYS, formatServicePrice, formatSession,
  type ServiceConfirmation, type ServiceVideoMode,
} from '../lib/serviceCatalog';
import { rpcRefusal } from '../lib/rpcFallback';
import { Skeleton } from './ui/Skeleton';
import { AdminMentoringVideoSwitch } from './AdminMentoringVideoSwitch';

type QueueFilter = 'pending' | 'active' | 'rejected';

interface QueueService {
  id: string;
  business_id: string | null;
  title: string;
  description: string | null;
  price: number;
  currency: string | null;
  session_minutes: number;
  confirmation: ServiceConfirmation;
  video_mode: ServiceVideoMode;
  status: QueueFilter;
  admin_message: string | null;
  created_at: string;
  updated_at: string;
  business?: { business_name: string | null } | null;
}

const PILL_CLASS = 'text-xs font-bold text-muted-foreground bg-surface-2 border border-border px-2 py-0.5 rounded-sm';

/**
 * moderate_service refuses a service the moderator's own business owns (42501), one already archived
 * (P0002) and one its owner edited after the moderator read it (409 service_changed). Each is a
 * decision the moderator can understand and act on, so each gets its own sentence rather than the
 * database's message; anything else is a failure to retry.
 */
function isServiceChanged(error: unknown): boolean {
  return rpcRefusal(error)?.hint === 'service_changed';
}

function moderationErrorKey(error: unknown): string {
  if (isServiceChanged(error)) return 'adminServiceChanged';
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : null;
  if (code === '42501') return 'adminServiceOwnBusiness';
  if (code === 'P0002') return 'adminServiceArchived';
  return 'adminModerationError';
}

/**
 * Service approval queue.
 *
 * A new service is born 'pending' (the `enforce_service_moderation` trigger
 * forces it, whatever the client sends) and stays out of `services_select_public`
 * until an admin approves it here. Decision + owner notification + audit all
 * happen inside `moderate_service`. Archived services have left the queue.
 */
interface AdminServiceApprovalsProps {
  /** Notified whenever this queue's pending count changes, so a parent tab bar can badge itself. */
  onPendingCountChange?: (count: number) => void;
}

export const AdminServiceApprovals: React.FC<AdminServiceApprovalsProps> = ({ onPendingCountChange }) => {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const locale = localeTag(language);

  const [filter, setFilter] = useState<QueueFilter>('pending');
  const [services, setServices] = useState<QueueService[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);

  useEffect(() => { onPendingCountChange?.(pendingCount); }, [pendingCount, onPendingCountChange]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [{ data, error }, { count }] = await Promise.all([
        supabase
          .from('services')
          .select('id, business_id, title, description, price, currency, session_minutes, confirmation, video_mode, status, admin_message, created_at, updated_at, business:business_profiles(business_name)')
          .eq('status', filter)
          .is('archived_at', null)
          .order('created_at', { ascending: filter === 'pending' })
          .limit(100),
        supabase.from('services').select('id', { count: 'exact', head: true }).eq('status', 'pending').is('archived_at', null),
      ]);
      if (error) throw error;
      setServices((data || []) as unknown as QueueService[]);
      setPendingCount(count || 0);
    } catch (err) {
      console.error('Error loading service approval queue:', err);
      addToast(t('adminQueueLoadError') || 'Erro ao carregar a fila de aprovação.', 'error');
    } finally {
      setLoading(false);
    }
  }, [filter, addToast, t]);

  useEffect(() => { load(); }, [load]);

  const moderate = async (service: QueueService, status: 'active' | 'rejected') => {
    setBusyId(service.id);
    try {
      const { error } = await supabase.rpc('moderate_service', {
        p_service_id: service.id,
        p_status: status,
        p_note: notes[service.id]?.trim() || null,
        // The version the moderator reviewed: an edit made since is refused, never approved unseen.
        p_seen_updated_at: service.updated_at,
      });
      if (error) throw error;
      addToast(
        status === 'active'
          ? (t('adminServiceApproved') || 'Serviço aprovado e proprietário notificado.')
          : (t('adminServiceRejected') || 'Serviço rejeitado e proprietário notificado.'),
        'success'
      );
      setNotes((prev) => { const next = { ...prev }; delete next[service.id]; return next; });
      setServices((prev) => prev.filter((s) => s.id !== service.id));
      setPendingCount((c) => Math.max(0, c - 1));
    } catch (err) {
      console.error('Error moderating service:', err);
      addToast(t(moderationErrorKey(err)), 'error');
      // The queue shows the owner's new text, to be reviewed again before any decision.
      if (isServiceChanged(err)) void load();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="bg-background border border-border rounded-sm overflow-hidden">
      {/* Face-to-face is a mode of the services: its switch lives on top of their queue. */}
      <AdminMentoringVideoSwitch />
      <div className="p-5 sm:p-6 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-foreground">
            {t('adminServiceQueueTitle') || 'Serviços para aprovação'}
          </h3>
          <p className="text-xs font-semibold text-muted-foreground mt-1">
            {pendingCount} {t('adminPendingCount') || 'à espera de revisão'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-0.5 bg-surface-2 border border-border rounded-sm w-fit">
          {(['pending', 'active', 'rejected'] as QueueFilter[]).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={cn(
                "px-3 py-1.5 rounded-sm text-xs font-semibold transition-all whitespace-nowrap",
                filter === f ? "bg-cta text-cta-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {f === 'pending' && (t('filterPending') || 'Pendentes')}
              {f === 'active' && (t('filterApproved') || 'Aprovadas')}
              {f === 'rejected' && (t('filterRejected') || 'Rejeitadas')}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="p-5 sm:p-6 space-y-4">
          {[1, 2].map((i) => (
            <div key={i} className="bg-surface border border-border rounded-sm p-5 space-y-3">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-full" />
            </div>
          ))}
        </div>
      ) : services.length === 0 ? (
        <div className="py-16 text-center">
          <div className="w-12 h-12 rounded-sm bg-surface-2 border border-border flex items-center justify-center mx-auto mb-3">
            <CheckCircle2 size={22} className="text-muted-foreground" />
          </div>
          <p className="text-sm font-semibold text-muted-foreground">
            {filter === 'pending'
              ? (t('adminNoPendingServices') || 'Sem serviços à espera de aprovação.')
              : (t('adminNoPostsInFilter') || 'Nada para mostrar aqui.')}
          </p>
        </div>
      ) : (
        <div className="p-5 sm:p-6 space-y-4">
          {services.map((service) => {
            const isBusy = busyId === service.id;
            return (
              <div key={service.id} className="bg-surface border border-border rounded-sm p-4 sm:p-5">
                <div className="flex flex-wrap items-center gap-2 mb-3">
                  <div className="w-8 h-8 rounded-sm bg-surface-2 border border-border shrink-0 flex items-center justify-center">
                    <Briefcase size={14} className="text-muted-foreground" />
                  </div>
                  <span className="text-sm font-bold text-foreground">
                    {service.title}
                  </span>
                  {service.business_id && (
                    <a
                      href={safeExternalHref(publicSiteUrl(`/specialists/${service.business_id}`))}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1.5 text-xs font-bold text-accent hover:underline"
                    >
                      {service.business?.business_name || t('viewFullPost') || 'Ver página'}
                      <ExternalLink size={11} className="shrink-0" />
                    </a>
                  )}
                  <span className="text-xs font-bold text-muted-foreground ml-auto">
                    {new Date(service.created_at).toLocaleString()}
                  </span>
                </div>

                {service.description && (
                  <p className="text-sm font-medium text-muted-foreground leading-relaxed mb-3 line-clamp-3">{service.description}</p>
                )}

                <div className="flex flex-wrap gap-2 mb-3">
                  <span className={PILL_CLASS}>{formatSession(service.session_minutes, locale)}</span>
                  <span className={PILL_CLASS}>{formatServicePrice(service.price, service.currency, locale, t('serviceFree'))}</span>
                  <span className={PILL_CLASS}>{t(CONFIRMATION_LABEL_KEYS[service.confirmation])}</span>
                  {service.video_mode !== 'off' && (
                    <span className={PILL_CLASS}>{`${t('adminServiceFaceToFace')} · ${t(VIDEO_MODE_LABEL_KEYS[service.video_mode])}`}</span>
                  )}
                </div>

                {service.admin_message && filter !== 'pending' && (
                  <p className="text-xs font-semibold text-muted-foreground mb-3 px-3 py-2 bg-surface-2 border border-border rounded-sm">
                    {t('adminModerationNote') || 'Mensagem enviada'}: {service.admin_message}
                  </p>
                )}

                <textarea
                  value={notes[service.id] || ''}
                  onChange={(e) => setNotes((prev) => ({ ...prev, [service.id]: e.target.value }))}
                  placeholder={t('adminNotePlaceholder') || 'Mensagem para o proprietário (opcional) — enviada com a decisão'}
                  rows={2}
                  maxLength={2000}
                  className="w-full bg-surface-2 border border-border rounded-sm px-3 py-2 text-sm text-foreground outline-none focus:border-accent transition-colors resize-y mb-3"
                />

                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    onClick={() => moderate(service, 'active')}
                    disabled={isBusy || service.status === 'active'}
                    className="flex-1 px-4 py-2.5 bg-cta text-cta-foreground border border-cta rounded-sm font-semibold text-xs hover:opacity-90 transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isBusy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                    {t('adminApprove') || 'Aprovar'}
                  </button>
                  <button
                    onClick={() => moderate(service, 'rejected')}
                    disabled={isBusy || service.status === 'rejected'}
                    className="flex-1 px-4 py-2.5 bg-surface-2 text-foreground border border-border rounded-sm font-semibold text-xs hover:bg-border transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isBusy ? <Loader2 size={14} className="animate-spin" /> : <XCircle size={14} />}
                    {t('adminReject') || 'Rejeitar'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
