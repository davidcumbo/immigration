import React from 'react';
import { MessageSquare } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useLanguage } from '../../lib/LanguageContext';
import { supabase } from '../../lib/supabase';
import { queryKeys } from '../../lib/queryKeys';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { openMessages } from '../../lib/desktopMessages';

/** What the notice needs of the owner's page row (lib/specialistProfile.ts' summary carries all of it). */
export interface SpecialistNoticeSubject {
  id: string;
  status: string | null;
  /** The reviewer's note — why the page was refused. */
  admin_message?: string | null;
  deactivated_until?: string | null;
}

/**
 * The owner's one word on where their page stands, drawn only for them, and only while the
 * page is not listed: in review after registering, refused (with the reviewer's note),
 * deactivated — and, for a page that is not active, whether their reactivation request is
 * still being read or was refused. A refusal and a deactivation are warnings, so they are red
 * (`text-error`, AGENTS.md); "in review" is information.
 *
 * One component for all of it, where the specialist page and the profile each used to keep a
 * copy of the request read and a modal of their own. The request is read once per page under
 * its own key, however many places on the profile show the notice.
 */
export function SpecialistNotice({ specialist, ownerId }: { specialist: SpecialistNoticeSubject; ownerId: string }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const unlisted = specialist.status !== 'active';

  // Only a page that is not active can be in a reactivation request's hands: the newest pending
  // or refused request is read while the page is not — a newer pending one means not refused.
  const { data: request } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.business.activationRequest(specialist.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('activation_requests')
        .select('status')
        .eq('user_id', ownerId)
        .eq('business_id', specialist.id)
        .in('status', ['pending', 'rejected'])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: unlisted,
  });

  if (!unlisted) return null;

  const until = specialist.deactivated_until ? new Date(specialist.deactivated_until) : null;
  const untilLabel = until && !Number.isNaN(until.getTime())
    ? (t('specialistDeactivatedUntil') || 'Até {date}.').replace('{date}', until.toLocaleDateString())
    : null;

  return (
    <section className="ui-card ui-card--padded ui-liquid space-y-3 text-sm" role={specialist.status === 'pending' ? 'status' : 'alert'}>
      {specialist.status === 'pending' && (
        <p className="font-semibold text-muted-foreground">
          {t('specialistPendingNotice') || 'A tua página de especialista está em análise pela equipa HIMMIH. Avisamos-te quando for aprovada.'}
        </p>
      )}
      {specialist.status === 'rejected' && (
        <>
          <p className="font-semibold text-error">{t('specialistRejectedNotice') || 'A tua página de especialista foi recusada.'}</p>
          {specialist.admin_message && <p className="text-error whitespace-pre-line">{specialist.admin_message}</p>}
        </>
      )}
      {specialist.status === 'deactivated' && (
        <>
          <p className="font-semibold text-error">{t('specialistDeactivatedNotice') || 'A tua página de especialista está desativada.'}</p>
          {untilLabel && <p className="text-error">{untilLabel}</p>}
        </>
      )}
      {request?.status === 'pending' && (
        <p className="font-semibold text-muted-foreground">
          {t('activationPendingNotice') || 'O teu pedido de reativação está em análise.'}
        </p>
      )}
      {request?.status === 'rejected' && (
        <>
          <p className="font-semibold text-error">{t('activationRejected') || 'Ativação recusada'}</p>
          <p className="text-error">{t('activationRejectedDesc') || 'O teu pedido de ativação foi recusado. Fala com a nossa equipa de suporte.'}</p>
          <button type="button" onClick={() => openMessages(navigate)} className="ui-pill ui-pill--primary ui-pill--keep-label">
            <MessageSquare size={16} />
            {t('contactSupport') || 'Contactar suporte'}
          </button>
        </>
      )}
    </section>
  );
}
