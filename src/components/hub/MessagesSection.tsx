import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, MessageSquare, Inbox } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { QUERY_TIMING } from '../../lib/queryPolicy';
import { fetchHubClients, hubQueryKeys } from '../../lib/professionalHub';
import type { HubBusinessProfile } from '../../pages/ProfessionalHub';
import { cn } from '../../lib/utils';
import { openMessages } from '../../lib/desktopMessages';
import {
  SectionHeading, HubCard, EmptyState, RowSkeletons, HubButton, StatusBadge,
} from './HubPrimitives';
import { Avatar } from '../Avatar';

/**
 * Messages.
 *
 * A FILTER LAYER, not a second messaging system. It stores no messages and
 * reads none: it groups the people the professional already has a relationship
 * with, and every "open" hands off to the platform's existing conversation
 * route, which owns threads, history and delivery.
 *
 * The grouping reuses the same cached hub_clients() aggregate the Clients
 * section reads, so opening this section costs no extra round trip rather than
 * standing up a second inbox.
 */
type Filter = 'all' | 'leads' | 'clients';

export function MessagesSection({ business }: { business: HubBusinessProfile }) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<Filter>('all');

  const { data, isLoading, isError } = useQuery({
    queryKey: hubQueryKeys.clients(user?.id ?? '', null, ''),
    queryFn: () => fetchHubClients(null, ''),
    enabled: !!user?.id,
    staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
  });

  const rows = useMemo(() => {
    const all = data ?? [];
    if (filter === 'leads') return all.filter((r) => r.bookings_pending > 0);
    if (filter === 'clients') return all.filter((r) => r.bookings_pending === 0);
    return all;
  }, [data, filter]);

  const leadCount = (data ?? []).filter((r) => r.bookings_pending > 0).length;

  if (isError) {
    return (
      <EmptyState
        icon={<AlertCircle size={16} />}
        title={t('hubLoadError') || 'Não foi possível carregar os dados. Tente novamente.'}
      />
    );
  }

  const FILTERS: { id: Filter; label: string; count?: number }[] = [
    { id: 'all', label: t('hubAllStages') || 'Todos' },
    { id: 'leads', label: t('hubStageNewLead') || 'Novo contacto', count: leadCount },
    { id: 'clients', label: t('hubStageActive') || 'Cliente ativo' },
  ];

  const emptyLabel = filter === 'leads'
    ? (t('hubNoLeadsToAnswer') || 'Sem pedidos à espera de resposta.')
    : (t('hubNoClientsToMessage') || 'Sem clientes para contactar.');

  return (
    <div className="space-y-4">
      <SectionHeading
        title={t('hubNavMessages') || 'Mensagens'}
        description={
          t('hubMessagesDesc')
          || 'Uma camada profissional sobre as conversas HIMMIH. As mensagens continuam no mesmo sítio.'
        }
        right={
          <HubButton onClick={() => openMessages(navigate)}>
            <Inbox size={12} />
            {t('hubOpenInbox') || 'Abrir caixa de entrada'}
          </HubButton>
        }
      />

      <div className="flex flex-wrap gap-2" role="tablist" aria-label={t('hubNavMessages') || 'Mensagens'}>
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={cn(
              'px-3 py-1.5 rounded-sm border text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
              filter === f.id
                ? 'bg-accent/10 border-accent/30 text-accent'
                : 'bg-surface border-border text-muted-foreground hover:text-foreground',
            )}
          >
            {f.label}
            {f.count ? ` (${f.count})` : ''}
          </button>
        ))}
      </div>

      <HubCard>
        {isLoading ? (
          <RowSkeletons count={4} />
        ) : rows.length === 0 ? (
          <div className="p-3">
            <EmptyState icon={<MessageSquare size={16} />} title={emptyLabel} />
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((row) => (
              <li key={row.client_id} className="flex items-center gap-3 p-3">
                <div className="w-8 h-8 rounded-full overflow-hidden border border-border shrink-0">
                  <Avatar src={row.avatar_url || ''} className="w-full h-full" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-foreground truncate">
                    {row.full_name || t('hubUnknownClient') || 'Cliente'}
                  </p>
                  <p className="text-xs font-bold text-muted-foreground truncate mt-0.5">
                    {row.bookings_total} {t('hubBookingsShort') || 'marcações'}
                  </p>
                </div>
                {row.bookings_pending > 0 && (
                  <StatusBadge label={t('hubStageNewLead') || 'Novo contacto'} tone="accent" />
                )}
                <HubButton
                  onClick={() =>
                    openMessages(navigate, `/messages?type=user&id=${row.client_id}&businessId=${business.id}`)
                  }
                  title={t('hubOpenConversation') || 'Abrir conversa'}
                >
                  <MessageSquare size={12} />
                  <span className="hidden sm:inline">
                    {t('hubOpenConversation') || 'Abrir conversa'}
                  </span>
                </HubButton>
              </li>
            ))}
          </ul>
        )}
      </HubCard>
    </div>
  );
}

export default MessagesSection;
