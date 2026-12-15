import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { ArrowUp, Loader2, Minimize2 } from 'lucide-react';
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
 * Panfilo.ai minimised — floating avatar over any page. A tap opens a glass
 * reply card (last answer + composer); identity opens full screen on /my-journey.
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

  useEffect(() => {
    if (!chat) setCardOpen(false);
  }, [chat]);

  useEffect(() => {
    if (!cardOpen) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setCardOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cardOpen]);

  const lastAssistant = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i]?.role === 'assistant' && messages[i].content.trim()) return messages[i];
    }
    return null;
  }, [messages]);

  const lastReply = lastAssistant ? plainAnswerText(lastAssistant.content) : '';
  const placeholder = t('feedOrganizeJourneyPlaceholder') || t('typeMessage') || 'Tell Panfilo.ai…';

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
      <>
        <button
          type="button"
          className="panfilo-mini-card__scrim"
          aria-label={t('minimize') || 'Minimizar'}
          onClick={() => setCardOpen(false)}
        />
        <form
          className="panfilo-mini-card"
          data-liquid="dark"
          role="dialog"
          aria-label="Panfilo.ai"
          style={{ right: anchor.right, bottom: Math.max(anchor.bottom, NAVBAR_PX) }}
          onSubmit={(event) => {
            event.preventDefault();
            sendReply();
          }}
        >
          {(lastReply || busy) && (
            <div
              className={
                lastReply
                  ? 'panfilo-mini-card__reply'
                  : 'panfilo-mini-card__reply panfilo-mini-card__reply--muted'
              }
              aria-live="polite"
            >
              {busy && !lastReply
                ? (t('panfiloMiniWriting') || 'Panfilo.ai…')
                : lastReply}
              {busy && lastReply ? (
                <span className="panfilo-mini-card__reply--muted block mt-2">
                  {t('panfiloMiniWriting') || 'Panfilo.ai…'}
                </span>
              ) : null}
            </div>
          )}
          <textarea
            className="panfilo-mini-card__field"
            rows={2}
            value={draft}
            maxLength={PANFILO_START_MAX_LENGTH}
            placeholder={placeholder}
            aria-label={placeholder}
            disabled={turn.sending}
            autoFocus
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                sendReply();
              }
            }}
          />
          <div className="panfilo-mini-card__bar">
            <button
              type="button"
              className="panfilo-mini-card__identity"
              title={t('expand') || 'Expandir'}
              aria-label={t('expand') || 'Expandir'}
              onClick={onOpenFull}
            >
              <PanfiloAvatar className="h-9 w-9 shrink-0" />
              <span className="panfilo-mini-card__name">Panfilo.ai</span>
            </button>
            <div className="panfilo-mini-card__actions">
              <button
                type="button"
                className="panfilo-mini-card__chip"
                title={t('minimize') || 'Minimizar'}
                aria-label={t('minimize') || 'Minimizar'}
                onClick={() => setCardOpen(false)}
              >
                <Minimize2 size={18} />
              </button>
              <button
                type="submit"
                className="panfilo-mini-card__chip panfilo-mini-card__chip--send"
                disabled={!draft.trim() || turn.sending || turn.awaitingFirstToken}
                title={t('send') || 'Enviar'}
                aria-label={t('send') || 'Enviar'}
              >
                {turn.sending || turn.awaitingFirstToken
                  ? <Loader2 size={18} className="animate-spin" />
                  : <ArrowUp size={20} strokeWidth={2.5} />}
              </button>
            </div>
          </div>
        </form>
      </>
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
