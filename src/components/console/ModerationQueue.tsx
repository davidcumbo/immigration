import React, { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ExternalLink, Loader2, XCircle } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { queryKeys } from '../../lib/queryKeys';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { safeExternalHref, safeMediaSrc } from '../../lib/safeUrl';
import { DashCard, DashTabs } from '../../dashboard/DashKit';
import { mediaSrc } from '../../lib/platform';

export const QUEUE_STATUSES = ['pending', 'active', 'rejected'] as const;
export type QueueStatus = typeof QUEUE_STATUSES[number];

/** What every queue item has; the rest is the queue's own. */
export interface QueueItem {
  id: string;
  status: string;
  adminMessage: string | null;
  at: string;
}

/** How one queue's item is drawn: a title (a link to the live page when there is one), facts, words. */
export interface QueueCard {
  title: string;
  href?: string | null;
  meta: string[];
  chips?: string[];
  body?: string | null;
  image?: string | null;
}

type Text = [key: string, fallback: string];

export interface QueueDefinition<T extends QueueItem> {
  key: 'business' | 'services' | 'menus' | 'accommodations';
  title: Text;
  empty: Text;
  approved: Text;
  rejected: Text;
  load: (status: QueueStatus) => Promise<T[]>;
  /** The queue's moderate_* function: the decision, the owner's notification and the audit are its own. */
  decide: (item: T, status: 'active' | 'rejected', note: string | null) => Promise<{ error: unknown }>;
  /** The sentence for a refusal, and whether the queue must be read again first (an item changed since). */
  refusal: (error: unknown) => { key: string; reload: boolean };
  card: (item: T, words: { t: (key: string) => string; language: string; translateValue: (value: string) => string }) => QueueCard;
}

const FILTER_TEXT: Record<QueueStatus, Text> = {
  pending: ['filterPending', 'Pendentes'],
  active: ['filterApproved', 'Aprovadas'],
  rejected: ['filterRejected', 'Rejeitadas'],
};

/**
 * One moderation queue (pages, services, menus, accommodations — the four were the same component
 * written four times). Up to 100 items of one status, oldest pending first; a note for the owner
 * goes with the decision; the decision is the queue's own moderate_* function. After a decision the
 * item leaves the list and the parent's counts are read again.
 */
export function ModerationQueue<T extends QueueItem>({ definition, onDecided, header }: {
  definition: QueueDefinition<T>;
  onDecided: () => void;
  header?: ReactNode;
}) {
  const { t, language, translateValue } = useLanguage();
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<QueueStatus>('pending');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const key = queryKeys.admin.moderation(user?.id, definition.key, status);
  const query = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: key,
    queryFn: () => definition.load(status),
    enabled: Boolean(user),
  });
  const say = ([textKey, fallback]: Text) => t(textKey) || fallback;

  const decide = async (item: T, decision: 'active' | 'rejected') => {
    setBusyId(item.id);
    try {
      const { error } = await definition.decide(item, decision, notes[item.id]?.trim() || null);
      if (error) {
        const refusal = definition.refusal(error);
        addToast(t(refusal.key), 'error');
        if (refusal.reload) await queryClient.invalidateQueries({ queryKey: key });
        return;
      }
      addToast(say(decision === 'active' ? definition.approved : definition.rejected), 'success');
      setNotes((previous) => {
        const next = { ...previous };
        delete next[item.id];
        return next;
      });
      queryClient.setQueryData<T[]>(key, (items) => items?.filter((other) => other.id !== item.id));
      onDecided();
    } finally {
      setBusyId(null);
    }
  };

  const items = query.data;
  return (
    <DashCard span={12} title={say(definition.title)}>
      {header}
      <DashTabs label={t('status')} role="tablist">
        {QUEUE_STATUSES.map((value) => (
          <button key={value} type="button" role="tab" className="dash-tab" aria-selected={status === value} onClick={() => setStatus(value)}>
            {say(FILTER_TEXT[value])}
          </button>
        ))}
      </DashTabs>

      {query.isError && !items ? (
        <p className="flex flex-wrap items-center gap-3 text-sm font-semibold text-error" role="alert">
          {t('adminQueueLoadError') || 'Erro ao carregar a fila de aprovação.'}
          <button type="button" className="dash-btn" onClick={() => void query.refetch()}>{t('tryAgain')}</button>
        </p>
      ) : !items ? (
        <div className="dash-skeleton" style={{ height: 240 }} />
      ) : items.length === 0 ? (
        <p className="dash-empty">{status === 'pending' ? say(definition.empty) : (t('adminNoPostsInFilter') || 'Nada para mostrar aqui.')}</p>
      ) : (
        <ul className="dash-rows">
          {items.map((item) => {
            const card = definition.card(item, { t, language, translateValue });
            const busy = busyId === item.id;
            const noteId = `queue-note-${definition.key}-${item.id}`;
            const image = safeMediaSrc(card.image);
            return (
              <li key={item.id} className="dash-row dash-row--wrap" style={{ alignItems: 'flex-start' }}>
                {image && <img className="dash-thumb" src={mediaSrc(image)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />}
                <span className="dash-row-main" style={{ gap: 6 }}>
                  {safeExternalHref(card.href) ? (
                    <a className="dash-row-title inline-flex items-center gap-1.5 underline-offset-4 hover:underline" href={safeExternalHref(card.href)} target="_blank" rel="noopener noreferrer">
                      {card.title}<ExternalLink size={12} aria-hidden="true" />
                    </a>
                  ) : <span className="dash-row-title">{card.title}</span>}
                  {card.meta.length > 0 && <span className="dash-row-desc" style={{ whiteSpace: 'normal' }}>{card.meta.join(' · ')}</span>}
                  {card.chips && card.chips.length > 0 && (
                    <span className="flex flex-wrap gap-1.5">{card.chips.map((chip) => <span key={chip} className="dash-chip">{chip}</span>)}</span>
                  )}
                  {card.body && <span className="dash-row-desc line-clamp-3" style={{ whiteSpace: 'normal' }}>{card.body}</span>}
                  {item.adminMessage && status !== 'pending' && (
                    <span className="dash-row-desc" style={{ whiteSpace: 'normal' }}>{t('adminModerationNote') || 'Mensagem enviada'}: {item.adminMessage}</span>
                  )}
                  <label className="dash-sr-only" htmlFor={noteId}>{t('adminNotePlaceholder') || 'Mensagem para o proprietário (opcional)'}</label>
                  <textarea id={noteId} className="dash-textarea" rows={2} maxLength={2000}
                    placeholder={t('adminNotePlaceholder') || 'Mensagem para o proprietário (opcional) — enviada com a decisão'}
                    value={notes[item.id] ?? ''} onChange={(event) => setNotes((previous) => ({ ...previous, [item.id]: event.target.value }))} />
                </span>
                <span className="dash-row-actions">
                  <button type="button" className="dash-btn dash-btn--ink" disabled={busy || item.status === 'active'} onClick={() => void decide(item, 'active')}>
                    {busy ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <CheckCircle2 size={15} aria-hidden="true" />} {t('adminApprove') || 'Aprovar'}
                  </button>
                  <button type="button" className="dash-btn" disabled={busy || item.status === 'rejected'} onClick={() => void decide(item, 'rejected')}>
                    <XCircle size={15} aria-hidden="true" /> {t('adminReject') || 'Rejeitar'}
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </DashCard>
  );
}
