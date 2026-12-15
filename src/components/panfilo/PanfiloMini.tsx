import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Maximize2, Minimize2, Send, Loader2 } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { usePanfiloChatState } from '../../lib/activePanfiloChat';
import { useJourneyPanfiloMessages } from '../../lib/journeyPanfiloMessages';
import { useJourneyPanfiloTurn } from '../../lib/journeyPanfiloTurnFacade';
import { persistJourneyDiscoveryMessage } from '../../lib/journeyPanfiloBridge';
import { PANFILO_START_MAX_LENGTH } from '../../lib/panfiloLaunch';
import { plainAnswerText } from '../../panfiloChat/PanfiloChatParts';
import type { ChatBubble } from '../../hooks/useAssistantTurn';
import { PanfiloAvatar } from '../PanfiloAvatar';
import { CallMini } from '../mentoring/call/CallMini';
import { STORY_DESKTOP_BREAKPOINT } from '../story/useStoryBox';
import './panfiloMini.css';

const NAVBAR_PX = 32;
const BOTTOM_NAV_PX = 72;
const MARGIN = 12;

function cardAnchor(): { right: number; bottom: number } {
  const vw = window.innerWidth;
  if (vw >= STORY_DESKTOP_BREAKPOINT) {
    return { right: 24, bottom: 24 };
  }
  return {
    right: MARGIN,
    bottom: BOTTOM_NAV_PX + MARGIN,
  };
}

/**
 * Panfilo.ai minimised — floating avatar over any page. A tap opens a reply card
 * (last answer + composer); Maximize opens full screen on /my-journey again.
 */
export function PanfiloMini({
  busy,
  onOpenFull,
}: {
  busy: boolean;
  /** Open the journey stage chat full screen. */
  onOpenFull: () => void;
}) {
  const { t } = useLanguage();
  const { chat } = usePanfiloChatState();
  const [messages] = useJourneyPanfiloMessages();
  const turn = useJourneyPanfiloTurn();
  const [cardOpen, setCardOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [anchor, setAnchor] = useState(() => ({ right: MARGIN, bottom: BOTTOM_NAV_PX + MARGIN }));

  useLayoutEffect(() => {
    const sync = () => setAnchor(cardAnchor());
    sync();
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, []);

  // Collapsing the mini host should close the card too.
  useEffect(() => {
    if (!chat) setCardOpen(false);
  }, [chat]);

  const lastAssistant = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i]?.role === 'assistant' && messages[i].content.trim()) return messages[i];
    }
    return null;
  }, [messages]);

  const lastReply = lastAssistant ? plainAnswerText(lastAssistant.content) : '';

  const sendReply = () => {
    const text = draft.trim().slice(0, PANFILO_START_MAX_LENGTH);
    if (!text || !chat || turn.sending || turn.awaitingFirstToken) return;
    const question: ChatBubble = { id: crypto.randomUUID(), role: 'user', content: text };
    if (!turn.send({ question, conversation: [...messages, question] })) return;
    setDraft('');
    void persistJourneyDiscoveryMessage(chat.userId, 'user', text);
  };

  if (cardOpen) {
    return (
      <div
        className="panfilo-mini-card"
        data-liquid="dark"
        role="dialog"
        aria-label="Panfilo.ai"
        style={{ right: anchor.right, bottom: Math.max(anchor.bottom, NAVBAR_PX) }}
      >
        <div className="panfilo-mini-card__head">
          <PanfiloAvatar className="h-8 w-8 shrink-0" />
          <p className="panfilo-mini-card__title">Panfilo.ai</p>
          <button
            type="button"
            className="panfilo-mini-card__icon"
            title={t('expand') || 'Expandir'}
            aria-label={t('expand') || 'Expandir'}
            onClick={onOpenFull}
          >
            <Maximize2 size={16} />
          </button>
          <button
            type="button"
            className="panfilo-mini-card__icon"
            title={t('minimize') || 'Minimizar'}
            aria-label={t('minimize') || 'Minimizar'}
            onClick={() => setCardOpen(false)}
          >
            <Minimize2 size={16} />
          </button>
        </div>
        <div
          className={
            lastReply || busy
              ? 'panfilo-mini-card__body'
              : 'panfilo-mini-card__body panfilo-mini-card__body--muted'
          }
          aria-live="polite"
        >
          {busy && !lastReply
            ? (t('panfiloMiniWriting') || 'Panfilo.ai…')
            : (lastReply || t('typeMessage') || 'Escreve uma mensagem…')}
          {busy && lastReply ? (
            <p className="panfilo-mini-card__body--muted mt-2 mb-0">
              {t('panfiloMiniWriting') || 'Panfilo.ai…'}
            </p>
          ) : null}
        </div>
        <form
          className="panfilo-mini-card__foot"
          onSubmit={(event) => {
            event.preventDefault();
            sendReply();
          }}
        >
          <textarea
            className="panfilo-mini-card__input"
            rows={1}
            value={draft}
            maxLength={PANFILO_START_MAX_LENGTH}
            placeholder={t('typeMessage') || 'Escreve uma mensagem…'}
            aria-label={t('typeMessage') || 'Escreve uma mensagem…'}
            disabled={turn.sending}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                sendReply();
              }
            }}
          />
          <button
            type="submit"
            className="panfilo-mini-card__send"
            disabled={!draft.trim() || turn.sending || turn.awaitingFirstToken}
            title={t('send') || 'Enviar'}
            aria-label={t('send') || 'Enviar'}
          >
            {turn.sending || turn.awaitingFirstToken
              ? <Loader2 size={18} className="animate-spin" />
              : <Send size={18} />}
          </button>
        </form>
      </div>
    );
  }

  return (
    <CallMini name="Panfilo.ai" muted={false} onExpand={() => setCardOpen(true)}>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#131315]">
        <PanfiloAvatar className="h-14 w-14" />
        {busy && (
          <span className="text-xs font-semibold text-white/80" aria-live="polite">
            {t('panfiloMiniWriting')}
          </span>
        )}
      </div>
    </CallMini>
  );
}
