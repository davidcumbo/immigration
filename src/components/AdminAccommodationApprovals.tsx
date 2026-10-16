import React, { useCallback, useEffect, useState } from 'react';
import { publicSiteUrl } from '../lib/publicSite';
import { safeExternalHref } from '../lib/safeUrl';
import { CheckCircle2, XCircle, Loader2, ExternalLink, Home, MapPin } from 'lucide-react';
import { cn } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { Skeleton } from './ui/Skeleton';

type QueueFilter = 'pending' | 'active' | 'rejected';

interface QueueAccommodation {
  id: string;
  owner_id: string | null;
  title: string;
  description: string;
  price: number;
  currency: string | null;
  location_city: string;
  location_country: string;
  property_type: string;
  images: string[] | null;
  status: QueueFilter;
  admin_message: string | null;
  created_at: string;
  owner?: { full_name: string | null; email: string | null } | null;
}

/**
 * Accommodation listing approval queue.
 *
 * `accommodations` already had a correct pending/active RLS gate before this
 * feature — this only adds the admin message + owner notification (via
 * `moderate_accommodation`), replacing the previous "Alojamentos" tab, which was
 * dead code: nothing ever populated its list, so it always rendered empty.
 */
interface AdminAccommodationApprovalsProps {
  /** Notified whenever this queue's pending count changes, so a parent tab bar can badge itself. */
  onPendingCountChange?: (count: number) => void;
}

export const AdminAccommodationApprovals: React.FC<AdminAccommodationApprovalsProps> = ({ onPendingCountChange }) => {
  const { t } = useLanguage();
  const { addToast } = useToast();

  const [filter, setFilter] = useState<QueueFilter>('pending');
  const [items, setItems] = useState<QueueAccommodation[]>([]);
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
          .from('accommodations')
          .select('id, owner_id, title, description, price, currency, location_city, location_country, property_type, images, status, admin_message, created_at, owner:profiles_private!accommodations_owner_id_fkey(full_name, email)')
          .eq('status', filter)
          .order('created_at', { ascending: filter === 'pending' })
          .limit(100),
        supabase.from('accommodations').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      ]);
      if (error) throw error;
      setItems((data || []) as unknown as QueueAccommodation[]);
      setPendingCount(count || 0);
    } catch (err) {
      console.error('Error loading accommodation approval queue:', err);
      addToast(t('adminQueueLoadError') || 'Erro ao carregar a fila de aprovação.', 'error');
    } finally {
      setLoading(false);
    }
  }, [filter, addToast, t]);

  useEffect(() => { load(); }, [load]);

  const moderate = async (item: QueueAccommodation, status: 'active' | 'rejected') => {
    setBusyId(item.id);
    try {
      const { error } = await supabase.rpc('moderate_accommodation', {
        p_accommodation_id: item.id,
        p_status: status,
        p_note: notes[item.id]?.trim() || null,
      });
      if (error) throw error;
      addToast(
        status === 'active'
          ? (t('adminAccommodationApproved') || 'Alojamento aprovado e proprietário notificado.')
          : (t('adminAccommodationRejected') || 'Alojamento rejeitado e proprietário notificado.'),
        'success'
      );
      setNotes((prev) => { const next = { ...prev }; delete next[item.id]; return next; });
      setItems((prev) => prev.filter((i) => i.id !== item.id));
      setPendingCount((c) => Math.max(0, c - 1));
    } catch (err: any) {
      console.error('Error moderating accommodation:', err);
      addToast(err?.message || t('adminModerationError') || 'Erro ao moderar o alojamento.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="bg-background border border-border rounded-sm overflow-hidden">
      <div className="p-5 sm:p-6 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-foreground">
            {t('adminAccommodationQueueTitle') || 'Alojamentos para aprovação'}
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
      ) : items.length === 0 ? (
        <div className="py-16 text-center">
          <div className="w-12 h-12 rounded-sm bg-surface-2 border border-border flex items-center justify-center mx-auto mb-3">
            <CheckCircle2 size={22} className="text-muted-foreground" />
          </div>
          <p className="text-sm font-semibold text-muted-foreground">
            {filter === 'pending'
              ? (t('noAccommodationsAwaitingApproval') || 'Sem alojamentos à espera de aprovação.')
              : (t('adminNoPostsInFilter') || 'Nada para mostrar aqui.')}
          </p>
        </div>
      ) : (
        <div className="p-5 sm:p-6 space-y-4">
          {items.map((item) => {
            const isBusy = busyId === item.id;
            return (
              <div key={item.id} className="bg-surface border border-border rounded-sm p-4 sm:p-5">
                <div className="flex flex-wrap items-start gap-3 mb-3">
                  <div className="w-14 h-14 rounded-sm overflow-hidden border border-border bg-surface-2 shrink-0 flex items-center justify-center">
                    {item.images?.[0] ? (
                      <img src={item.images[0]} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                    ) : (
                      <Home size={18} className="text-muted-foreground" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-foreground">{item.title}</span>
                      <span className="text-xs font-semibold text-muted-foreground bg-surface-2 border border-border px-2 py-0.5 rounded-sm">
                        {t(item.property_type) || item.property_type}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 mt-1">
                      {item.owner_id && (
                        <a
                          href={safeExternalHref(publicSiteUrl(`/profile/${item.owner_id}`))}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1 text-xs font-bold text-accent hover:underline"
                        >
                          {item.owner?.full_name || t('anonymous') || 'Anónimo'}
                          <ExternalLink size={10} className="shrink-0" />
                        </a>
                      )}
                      <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                        <MapPin size={10} /> {item.location_city}, {item.location_country}
                      </span>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-muted-foreground">
                    {new Date(item.created_at).toLocaleString()}
                  </span>
                </div>

                {item.description && (
                  <p className="text-sm font-medium text-muted-foreground leading-relaxed mb-3 line-clamp-3">{item.description}</p>
                )}

                <div className="flex flex-wrap gap-2 mb-3">
                  <span className="text-xs font-bold text-accent bg-accent/10 border border-accent/20 px-2 py-0.5 rounded-sm">
                    {item.price} {item.currency || 'EUR'}
                  </span>
                </div>

                {item.admin_message && filter !== 'pending' && (
                  <p className="text-xs font-semibold text-muted-foreground mb-3 px-3 py-2 bg-surface-2 border border-border rounded-sm">
                    {t('adminModerationNote') || 'Mensagem enviada'}: {item.admin_message}
                  </p>
                )}

                <textarea
                  value={notes[item.id] || ''}
                  onChange={(e) => setNotes((prev) => ({ ...prev, [item.id]: e.target.value }))}
                  placeholder={t('adminNotePlaceholder') || 'Mensagem para o proprietário (opcional) — enviada com a decisão'}
                  rows={2}
                  maxLength={2000}
                  className="w-full bg-surface-2 border border-border rounded-sm px-3 py-2 text-sm text-foreground outline-none focus:border-accent transition-colors resize-y mb-3"
                />

                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    onClick={() => moderate(item, 'active')}
                    disabled={isBusy || item.status === 'active'}
                    className="flex-1 px-4 py-2.5 bg-cta text-cta-foreground border border-cta rounded-sm font-semibold text-xs hover:opacity-90 transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isBusy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                    {t('adminApprove') || 'Aprovar'}
                  </button>
                  <button
                    onClick={() => moderate(item, 'rejected')}
                    disabled={isBusy || item.status === 'rejected'}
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
