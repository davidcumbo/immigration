import React from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import { openSafeExternalUrl } from '../../lib/openSafeExternalUrl';
import { mediaSrc } from '../../lib/platform';

export interface ConversationMessage {
  id: string;
  sender_id: string;
  message: string | null;
  image_url?: string | null;
  reply_to_id?: string | null;
  created_at: string;
}

/**
 * One support conversation's messages, drawn the same way wherever the console shows it — the
 * Messages tab and the conversation dialog opened from a list used to draw them twice, each with
 * its own unreadable variant (white on white, black on blue). The team's messages are in ink, the
 * person's on a tile; a reply quotes what it answers; the reply button is offered where a composer
 * can take it.
 */
export const ConversationMessages: React.FC<{
  messages: ConversationMessage[];
  person: { id: string; full_name: string | null };
  onReply?: (message: ConversationMessage) => void;
}> = ({ messages, person, onReply }) => {
  const { t, language } = useLanguage();
  const byId = new Map(messages.map((message) => [message.id, message]));
  const author = (message: ConversationMessage) => (message.sender_id !== person.id ? t('teamLabel') : person.full_name || '—');

  if (messages.length === 0) return <p className="dash-empty">{t('noMessagesYet')}</p>;

  return (
    <ol className="space-y-4">
      {messages.map((message) => {
        const mine = message.sender_id !== person.id;
        const answered = message.reply_to_id ? byId.get(message.reply_to_id) : undefined;
        return (
          <li key={message.id} className={mine ? 'flex justify-end' : 'flex justify-start'}>
            <div className={`dash-bubble ${mine ? 'dash-bubble--mine' : 'dash-bubble--theirs'}`}>
              <p className="text-xs font-semibold opacity-70">{author(message)}</p>
              {answered && (
                <blockquote className="dash-bubble-quote">
                  <p className="text-xs font-semibold opacity-70">{author(answered)}</p>
                  <p className="truncate text-xs">{answered.message}</p>
                </blockquote>
              )}
              {message.image_url && (
                <button type="button" className="block overflow-hidden rounded-xl" onClick={() => openSafeExternalUrl(message.image_url)} aria-label={t('sentAlt')}>
                  <img src={mediaSrc(message.image_url)} alt={t('sentAlt')} className="max-w-full rounded-xl" loading="lazy" />
                </button>
              )}
              {message.message && <p className="whitespace-pre-wrap text-sm leading-relaxed">{message.message}</p>}
              <p className="flex items-center justify-between gap-6 text-xs opacity-60">
                <time dateTime={message.created_at}>{new Date(message.created_at).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' })}</time>
                {onReply && (
                  <button type="button" className="font-semibold underline underline-offset-4" onClick={() => onReply(message)}>{t('reply')}</button>
                )}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
};
