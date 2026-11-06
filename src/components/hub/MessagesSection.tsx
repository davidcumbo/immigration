import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Inbox, MessageSquare } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { QUERY_TIMING } from '../../lib/queryPolicy';
import { fetchHubClients, hubQueryKeys } from '../../lib/professionalHub';
import { openMessages } from '../../lib/desktopMessages';
import { DashAvatar, DashCard, DashGrid, DashPage, DashTabs } from '../../dashboard/DashKit';
import '../../dashboard/hub-agenda.css';
import { HubLoadError } from './HubLoadError';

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

export function MessagesSection() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<Filter>('all');

  const { data, isLoading, isError, refetch } = useQuery({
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

  const FILTERS: { id: Filter; label: string; count?: number }[] = [
    { id: 'all', label: t('hubAllStages') || 'Todos' },
    { id: 'leads', label: t('hubStageNewLead') || 'Novo contacto', count: leadCount },
    { id: 'clients', label: t('hubStageActive') || 'Cliente ativo' },
  ];

  const emptyLabel = filter === 'leads'
    ? (t('hubNoLeadsToAnswer') || 'Sem pedidos à espera de resposta.')
    : (t('hubNoClientsToMessage') || 'Sem clientes para contactar.');

  return (
    <DashPage className="hubd-agenda">
      <DashGrid>
        <DashCard
          span={12}
          title={t('hubNavMessages') || 'Mensagens'}
          description={
            t('hubMessagesDesc')
            || 'Uma camada profissional sobre as conversas HIMMIH TRIP. As mensagens continuam no mesmo sítio.'
          }
          action={(
            <button type="button" className="dash-btn dash-btn--ink" onClick={() => openMessages(navigate)}>
              <Inbox size={14} aria-hidden="true" />
              {t('hubOpenInbox') || 'Abrir caixa de entrada'}
            </button>
          )}
        >
          <div className="hubd-tabs">
            <DashTabs label={t('hubNavMessages') || 'Mensagens'} role="tablist">
              {FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={filter === f.id}
                  className="dash-tab"
                  onClick={() => setFilter(f.id)}
                >
                  {f.label}
                  {f.count ? <span className="dash-chip dash-chip--accent">{f.count}</span> : null}
                </button>
              ))}
            </DashTabs>
          </div>

          {isLoading ? (
            <div className="dash-skeleton" style={{ height: 240 }} />
          ) : isError ? (
            <HubLoadError onRetry={() => void refetch()} />
          ) : rows.length === 0 ? (
            <p className="dash-empty">
              <MessageSquare className="mr-2 inline h-4 w-4" aria-hidden="true" />
              {emptyLabel}
            </p>
          ) : (
            <ul className="dash-rows">
              {rows.map((row) => {
                const name = row.full_name || t('hubUnknownClient') || 'Cliente';
                return (
                  <li key={row.client_id} className="dash-row">
                    <DashAvatar name={name} />
                    <span className="dash-row-main">
                      <span className="dash-row-title">{name}</span>
                      <span className="dash-row-desc">{row.bookings_total} {t('hubBookingsShort') || 'marcações'}</span>
                    </span>
                    {row.bookings_pending > 0 && (
                      <span className="dash-chip dash-chip--accent">{t('hubStageNewLead') || 'Novo contacto'}</span>
                    )}
                    <button
                      type="button"
                      className="dash-btn"
                      onClick={() => openMessages(navigate, `/messages?type=user&id=${row.client_id}`)}
                      title={t('hubOpenConversation') || 'Abrir conversa'}
                      aria-label={t('hubOpenConversation') || 'Abrir conversa'}
                    >
                      <MessageSquare size={14} aria-hidden="true" />
                      <span className="hidden sm:inline">
                        {t('hubOpenConversation') || 'Abrir conversa'}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </DashCard>
      </DashGrid>
    </DashPage>
  );
}

export default MessagesSection;
