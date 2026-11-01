import React, { useState } from 'react';
import { MessageSquare } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import {
  useCommunityCommunications,
  useCommunityEvents,
  useSendCommunication,
} from '../../hooks/queries/useCommunityManagement';
import { UiEmptyState, UiField } from '../ui/Surface';
import { CommunityModal } from './CommunityModal';
import type { CommunityTabProps } from './types';
import {
  Badge, EmptyState, ListRow, RowsSkeleton, SectionCard, errorMessage, formatDateTime, primaryButtonClass, secondaryButtonClass,
} from './CommunityShared';

type Scope = 'country' | 'city' | 'event';

export function CommunityCommunicationsTab({ context, scope }: CommunityTabProps) {
  const { t } = useLanguage();
  const [composing, setComposing] = useState(false);
  const { data, isLoading, error } = useCommunityCommunications(
    scope.countryId ? { countryId: scope.countryId, city: scope.city } : null,
  );
  const rows = data ?? [];

  const isOrganizer = context.role === 'organizer';
  if (!isOrganizer && !scope.countryId) return <UiEmptyState icon={<MessageSquare size={26} />} title={t('cmSelectCountry')} />;

  return (
    <div className="ui-list-page">
      <section className="ui-card">
        <ListRow title={t('cmSendMessage')} onClick={() => setComposing(true)} />
      </section>

      <SectionCard title={t('cmTabCommunications')}>
        {isLoading ? (
          <RowsSkeleton rows={3} />
        ) : error ? (
          <EmptyState message={t('cmForbidden')} />
        ) : rows.length === 0 ? (
          <EmptyState message={t('cmNoCommunications')} />
        ) : (
          rows.map((row) => (
            <ListRow
              key={row.communication_id}
              title={row.subject}
              hints={[
                <span key="body" className="line-clamp-3 whitespace-pre-wrap">{row.body}</span>,
                `${row.actor_name || '—'} · ${formatDateTime(row.created_at)}${row.event_title ? ` · ${row.event_title}` : row.city ? ` · ${row.city}` : ''}`,
              ]}
              // Only the count is ever shown — the recipient list stays server-side.
              badges={<Badge tone="muted">{t('cmRecipients')}: {row.recipient_count}</Badge>}
            />
          ))
        )}
      </SectionCard>

      {composing && (
        <ComposeModal context={context} scope={scope} onClose={() => setComposing(false)} />
      )}
    </div>
  );
}

function ComposeModal({ context, scope, onClose }: CommunityTabProps & { onClose: () => void }) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const send = useSendCommunication();

  // A City Leader can only address their own city; an Organizer only their own
  // events. The server enforces the same thing again on submit.
  const availableScopes: Scope[] =
    context.role === 'organizer' ? ['event'] :
    context.role === 'city_leader' ? ['city', 'event'] : ['country', 'city', 'event'];

  const [selected, setSelected] = useState<Scope>(availableScopes[0]);
  const [city, setCity] = useState(scope.city ?? '');
  const [eventId, setEventId] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');

  const { data: events } = useCommunityEvents(
    { countryId: context.role === 'organizer' ? null : scope.countryId, city: scope.city, timeframe: 'all', limit: 50 },
    selected === 'event',
  );

  const ready =
    subject.trim().length > 0 &&
    body.trim().length > 0 &&
    (selected !== 'city' || city.trim().length > 0) &&
    (selected !== 'event' || !!eventId);

  const handleSend = async () => {
    try {
      const result = await send.mutateAsync({
        scope: selected,
        subject: subject.trim(),
        body: body.trim(),
        countryId: selected === 'event' ? null : scope.countryId,
        city: selected === 'city' ? city.trim() : null,
        eventId: selected === 'event' ? eventId : null,
      });
      addToast(t('cmMessageSent').replace('{n}', String(result.recipients)), 'success');
      onClose();
    } catch (err) {
      addToast(errorMessage(err, t), 'error');
    }
  };

  return (
    <CommunityModal
      title={t('cmSendMessage')}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            {t('cancel')}
          </button>
          <button
            type="button"
            onClick={handleSend}
            disabled={!ready || send.isPending}
            className={primaryButtonClass}
          >
            {t('cmSendMessage')}
          </button>
        </>
      }
    >
      <section className="ui-card">
        <UiField label={t('cmRecipients')}>
          <select value={selected} onChange={(e) => setSelected(e.target.value as Scope)}>
            {availableScopes.map((value) => (
              <option key={value} value={value}>
                {value === 'country' ? t('cmScopeCountry') : value === 'city' ? t('cmScopeCity') : t('cmScopeEvent')}
              </option>
            ))}
          </select>
        </UiField>

        {selected === 'city' && (
          <UiField label={t('city')}>
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              disabled={context.role === 'city_leader'}
            />
          </UiField>
        )}

        {selected === 'event' && (
          <UiField label={t('cmSelectEvent')}>
            <select value={eventId} onChange={(e) => setEventId(e.target.value)}>
              <option value="">—</option>
              {(events ?? []).map((event) => (
                <option key={event.event_id} value={event.event_id}>
                  {event.title} · {event.city}
                </option>
              ))}
            </select>
          </UiField>
        )}

        <UiField label={t('cmSubject')}>
          <input type="text" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} />
        </UiField>

        <UiField label={t('cmMessage')}>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} rows={6} />
        </UiField>
      </section>
    </CommunityModal>
  );
}
