import React, { useCallback, useEffect, useState } from 'react';
import { publicSiteUrl } from '../lib/publicSite';
import { safeExternalHref } from '../lib/safeUrl';
import {
  CheckCircle2,
  XCircle,
  Loader2,
  ExternalLink,
  Building2,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { Skeleton } from './ui/Skeleton';

type QueueFilter = 'pending' | 'active' | 'rejected';

interface QueueBusiness {
  id: string;
  owner_id: string | null;
  business_name: string | null;
  category: string | null;
  categories: string[] | null;
  bio: string | null;
  address: string | null;
  logo_url: string | null;
  status: QueueFilter;
  admin_message: string | null;
  created_at: string;
  owner?: { full_name: string | null; email: string | null } | null;
}

/**
 * Business page approval queue.
 *
 * A new business is born 'pending' (enforced by the `enforce_business_moderation`
 * trigger) and stays invisible to the public until an admin approves it here —
 * `business_select_public` only shows `status='active'` rows to anyone but the
 * owner and admins. The decision, the owner notification and the audit trail all
 * happen inside the `moderate_business` RPC.
 */
interface AdminBusinessApprovalsProps {
  /** Notified whenever this queue's pending count changes, so a parent tab bar can badge itself. */
  onPendingCountChange?: (count: number) => void;
}

export const AdminBusinessApprovals: React.FC<AdminBusinessApprovalsProps> = ({ onPendingCountChange }) => {
  const { t, translateValue } = useLanguage();
  const { addToast } = useToast();

  const [filter, setFilter] = useState<QueueFilter>('pending');
  const [businesses, setBusinesses] = useState<QueueBusiness[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);

  useEffect(() => { onPendingCountChange?.(pendingCount); }, [pendingCount, onPendingCountChange]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadBusinesses = useCallback(async () => {
    try {
      setLoading(true);
      const [{ data, error }, { count }] = await Promise.all([
        supabase
          .from('business_profiles')
          .select('id, owner_id, business_name, category, categories, bio, address, logo_url, status, admin_message, created_at, owner:profiles_private!business_profiles_owner_id_fkey(full_name, email)')
          .eq('status', filter)
          .order('created_at', { ascending: filter === 'pending' })
          .limit(100),
        supabase.from('business_profiles').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      ]);
      if (error) throw error;
      setBusinesses((data || []) as unknown as QueueBusiness[]);
      setPendingCount(count || 0);
    } catch (err) {
      console.error('Error loading business approval queue:', err);
      addToast(t('adminQueueLoadError') || 'Erro ao carregar a fila de aprovação.', 'error');
    } finally {
      setLoading(false);
    }
  }, [filter, addToast, t]);

  useEffect(() => { loadBusinesses(); }, [loadBusinesses]);

  const moderate = async (business: QueueBusiness, status: 'active' | 'rejected') => {
    setBusyId(business.id);
    try {
      const { error } = await supabase.rpc('moderate_business', {
        p_business_id: business.id,
        p_status: status,
        p_note: notes[business.id]?.trim() || null,
      });
      if (error) throw error;
      addToast(
        status === 'active'
          ? (t('adminBusinessApproved') || 'Página de negócio aprovada e proprietário notificado.')
          : (t('adminBusinessRejected') || 'Página de negócio rejeitada e proprietário notificado.'),
        'success'
      );
      setNotes((prev) => { const next = { ...prev }; delete next[business.id]; return next; });
      setBusinesses((prev) => prev.filter((b) => b.id !== business.id));
      setPendingCount((c) => Math.max(0, c - 1));
    } catch (err: any) {
      console.error('Error moderating business:', err);
      addToast(err?.message || t('adminModerationError') || 'Erro ao moderar a página de negócio.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const ownerName = (business: QueueBusiness) => business.owner?.full_name || t('anonymous') || 'Anónimo';

  return (
    <div className="bg-background border border-border rounded-sm overflow-hidden">
      <div className="p-5 sm:p-6 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-foreground">
            {t('adminBusinessQueueTitle') || 'Páginas de negócio para aprovação'}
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
              <Skeleton className="h-3 w-2/3" />
            </div>
          ))}
        </div>
      ) : businesses.length === 0 ? (
        <div className="py-16 text-center">
          <div className="w-12 h-12 rounded-sm bg-surface-2 border border-border flex items-center justify-center mx-auto mb-3">
            <CheckCircle2 size={22} className="text-muted-foreground" />
          </div>
          <p className="text-sm font-semibold text-muted-foreground">
            {filter === 'pending'
              ? (t('adminNoPendingBusinesses') || 'Sem páginas de negócio à espera de aprovação.')
              : (t('adminNoPostsInFilter') || 'Nada para mostrar aqui.')}
          </p>
        </div>
      ) : (
        <div className="p-5 sm:p-6 space-y-4">
          {businesses.map((business) => {
            const isBusy = busyId === business.id;
            const categories = business.categories?.length
              ? business.categories
              : (business.category ? [business.category] : []);
            return (
              <div key={business.id} className="bg-surface border border-border rounded-sm p-4 sm:p-5">
                <div className="flex flex-wrap items-center gap-2 mb-3">
                  <div className="w-8 h-8 rounded-full overflow-hidden border border-border bg-surface-2 shrink-0 flex items-center justify-center">
                    {business.logo_url ? (
                      <img src={business.logo_url} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                    ) : (
                      <Building2 size={14} className="text-muted-foreground" />
                    )}
                  </div>

                  {/* Business page, clickable through to the live page */}
                  <a
                    href={safeExternalHref(publicSiteUrl(`/specialists/${business.id}`))}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1.5 text-sm font-bold text-accent hover:underline"
                  >
                    {business.business_name || t('anonymous') || 'Anónimo'}
                    <ExternalLink size={12} className="shrink-0" />
                  </a>

                  <span className="text-xs font-semibold text-muted-foreground truncate">
                    {ownerName(business)}
                    {business.owner?.email ? ` · ${business.owner.email}` : ''}
                  </span>

                  <span className="text-xs font-bold text-muted-foreground ml-auto">
                    {new Date(business.created_at).toLocaleString()}
                  </span>
                </div>

                {categories.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {categories.map((catKey) => (
                      <span key={catKey} className="text-xs font-semibold text-muted-foreground bg-surface-2 border border-border px-2 py-0.5 rounded-sm">
                        {translateValue(catKey)}
                      </span>
                    ))}
                  </div>
                )}

                {business.bio && (
                  <p className="text-sm font-medium text-muted-foreground leading-relaxed mb-3 line-clamp-3">{business.bio}</p>
                )}
                {business.address && (
                  <p className="text-xs font-semibold text-muted-foreground mb-3">{business.address}</p>
                )}

                {business.admin_message && filter !== 'pending' && (
                  <p className="text-xs font-semibold text-muted-foreground mb-3 px-3 py-2 bg-surface-2 border border-border rounded-sm">
                    {t('adminModerationNote') || 'Mensagem enviada'}: {business.admin_message}
                  </p>
                )}

                <textarea
                  value={notes[business.id] || ''}
                  onChange={(e) => setNotes((prev) => ({ ...prev, [business.id]: e.target.value }))}
                  placeholder={t('adminNotePlaceholder') || 'Mensagem para o proprietário (opcional) — enviada com a decisão'}
                  rows={2}
                  maxLength={2000}
                  className="w-full bg-surface-2 border border-border rounded-sm px-3 py-2 text-sm text-foreground outline-none focus:border-accent transition-colors resize-y mb-3"
                />

                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    onClick={() => moderate(business, 'active')}
                    disabled={isBusy || business.status === 'active'}
                    className="flex-1 px-4 py-2.5 bg-cta text-cta-foreground border border-cta rounded-sm font-semibold text-xs hover:opacity-90 transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isBusy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                    {t('adminApprove') || 'Aprovar'}
                  </button>
                  <button
                    onClick={() => moderate(business, 'rejected')}
                    disabled={isBusy || business.status === 'rejected'}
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
