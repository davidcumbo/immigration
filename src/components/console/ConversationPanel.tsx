import React, { type ChangeEvent, type ReactNode } from 'react';
import { ImageIcon, Loader2, Send, X } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { DashAvatar } from '../../dashboard/DashKit';
import { ConversationMessages, type ConversationMessage } from './ConversationMessages';

export interface ConversationPerson {
  id: string;
  full_name: string | null;
  email?: string | null;
}

/**
 * One support conversation as a panel: who it is with, what was said, the composer. The Messages
 * tab shows it beside the inbox and the conversation dialog opened from a list shows it alone — the
 * two used to be written twice, each in its own look. The page keeps the state (messages, draft,
 * sending, upload); this only draws it.
 */
export function ConversationPanel({ person, messages, draft, onDraft, onSend, sending, onUpload, uploading, replyingTo, onReply, onCancelReply, actions }: {
  person: ConversationPerson;
  messages: ConversationMessage[];
  draft: string;
  onDraft: (value: string) => void;
  onSend: () => void;
  sending: boolean;
  onUpload: (event: ChangeEvent<HTMLInputElement>) => void;
  uploading: boolean;
  replyingTo?: ConversationMessage | null;
  onReply?: (message: ConversationMessage) => void;
  onCancelReply?: () => void;
  /** Buttons at the head's end (bank details, delete) — only where the person may use them. */
  actions?: ReactNode;
}) {
  const { t } = useLanguage();
  const name = person.full_name || '—';
  return (
    <>
      <div className="dash-chat-head">
        <DashAvatar name={name} />
        <div className="dash-row-main">
          <span className="dash-row-title">{name}</span>
          {person.email && <span className="dash-row-desc">{person.email}</span>}
        </div>
        {actions && <div className="dash-row-actions">{actions}</div>}
      </div>
      <div className="dash-chat-body">
        <ConversationMessages messages={messages} person={{ id: person.id, full_name: person.full_name }} onReply={onReply} />
      </div>
      <div className="dash-chat-foot">
        {replyingTo && (
          <div className="dash-chat-reply">
            <div className="dash-min0">
              <p className="text-xs font-semibold">{t('replyingTo')} {replyingTo.sender_id !== person.id ? t('teamLabel') : name}</p>
              <p className="dash-muted-text truncate text-xs">{replyingTo.message}</p>
            </div>
            {onCancelReply && (
              <button type="button" className="dash-icon-btn" onClick={onCancelReply} aria-label={t('cancel')}>
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        <div className="dash-chat-composer">
          <label className="dash-sr-only" htmlFor="console-chat-draft">{t('writeAMessagePlaceholder')}</label>
          <textarea
            id="console-chat-draft"
            className="dash-textarea"
            rows={1}
            value={draft}
            placeholder={t('writeAMessagePlaceholder')}
            onChange={(event) => onDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                onSend();
              }
            }}
          />
          <label className="dash-icon-btn" title={t('sentAlt')}>
            <input type="file" accept="image/*" className="dash-sr-only" onChange={onUpload} disabled={uploading} />
            {uploading ? <Loader2 className="animate-spin" size={16} aria-hidden="true" /> : <ImageIcon size={16} aria-hidden="true" />}
            <span className="dash-sr-only">{t('sentAlt')}</span>
          </label>
          <button type="button" className="dash-btn dash-btn--ink" onClick={onSend} disabled={sending || (!draft.trim() && !uploading)} aria-label={t('sendMessage')}>
            {sending ? <Loader2 className="animate-spin" size={16} aria-hidden="true" /> : <Send size={16} aria-hidden="true" />}
          </button>
        </div>
      </div>
    </>
  );
}
