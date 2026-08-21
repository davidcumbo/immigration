import React, { useState } from 'react';
import { Loader2, MessageSquare, Send } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import {
  useCommunityCommunications,
  useCommunityEvents,
  useSendCommunication,
} from '../../hooks/queries/useCommunityManagement';
import { Skeleton } from '../ui/Skeleton';
import { CommunityModal } from './CommunityModal';
import type { CommunityTabProps } from './types';
import {
  Badge, EmptyState, SectionCard, errorMessage, fieldClass, formatDateTime, primaryButtonClass,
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
  if (!isOrganizer && !scope.countryId) return <EmptyState message={t('cmSelectCountry')} />;

  return (
    <div className="space-y-6">
      <button type="button" onClick={() => setComposing(true)} className={primaryButtonClass}>
        <Send size={14} /> {t('cmSendMessage')}
      </button>

      <SectionCard
        title={t('cmTabCommunications')}
        icon={<MessageSquare size={16} className="text-accent shrink-0" />}
      >
        {isLoading ? (
          <div className="p-4 space-y-3">
            {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
          </div>
        ) : error ? (
          <EmptyState message={t('cmForbidden')} />
        ) : rows.length === 0 ? (
          <EmptyState message={t('cmNoCommunications')} />
        ) : (
          <div className="divide-y divide-border">
            {rows.map((row) => (
              <div key={row.communication_id} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-semibold text-foreground min-w-0 break-words">{row.subject}</p>
                  {/* Only the count is ever shown — the recipient list stays server-side. */}
                  <Badge tone="muted">{t('cmRecipients')}: {row.recipient_count}</Badge>
                </div>
                <p className="text-sm font-semibold text-muted-foreground whitespace-pre-wrap break-words">
                  {row.body}
                </p>
                <p className="text-xs font-bold text-muted-foreground/70">
                  {row.actor_name || '—'} · {formatDateTime(row.created_at)}
                  {row.event_title ? ` · ${row.event_title}` : row.city ? ` · ${row.city}` : ''}
                </p>
              </div>
            ))}
          </div>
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
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 bg-surface-2 border border-border text-foreground rounded-sm text-xs font-semibold"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            onClick={handleSend}
            disabled={!ready || send.isPending}
            className={`flex-1 py-3 ${primaryButtonClass}`}
          >
            {send.isPending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
            {t('cmSendMessage')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="text-xs font-bold text-muted-foreground mb-1.5 block">{t('cmRecipients')}</label>
          <select
            value={selected}
            onChange={(e) => setSelected(e.target.value as Scope)}
            className={fieldClass}
          >
            {availableScopes.map((value) => (
              <option key={value} value={value}>
                {value === 'country' ? t('cmScopeCountry') : value === 'city' ? t('cmScopeCity') : t('cmScopeEvent')}
              </option>
            ))}
          </select>
        </div>

        {selected === 'city' && (
          <div>
            <label className="text-xs font-bold text-muted-foreground mb-1.5 block">{t('city')}</label>
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              disabled={context.role === 'city_leader'}
              className={fieldClass}
            />
          </div>
        )}

        {selected === 'event' && (
          <div>
            <label className="text-xs font-bold text-muted-foreground mb-1.5 block">{t('cmSelectEvent')}</label>
            <select value={eventId} onChange={(e) => setEventId(e.target.value)} className={fieldClass}>
              <option value="">—</option>
              {(events ?? []).map((event) => (
                <option key={event.event_id} value={event.event_id}>
                  {event.title} · {event.city}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label className="text-xs font-bold text-muted-foreground mb-1.5 block">{t('cmSubject')}</label>
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            maxLength={200}
            className={fieldClass}
          />
        </div>

        <div>
          <label className="text-xs font-bold text-muted-foreground mb-1.5 block">{t('cmMessage')}</label>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={4000}
            rows={6}
            className={fieldClass}
          />
        </div>
      </div>
    </CommunityModal>
  );
}
