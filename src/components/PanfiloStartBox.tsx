import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Route } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useLanguage } from '../lib/LanguageContext';
import { motionSprings } from '../lib/motion';
import { panfiloOpenState, panfiloStartState, PANFILO_START_MAX_LENGTH } from '../lib/panfiloLaunch';
import { usePanfiloConversationStarted } from '../hooks/usePanfiloConversationStarted';
import { prefetchJourneyChat } from '../lib/routePrefetch';
import { PanfiloComposer } from './ai/PanfiloChat';
import { usePlatformReducedMotion } from './ui/PlatformMotion';
import { guideSignal } from '../guide/core';

/**
 * Panfilo.ai's entry in the Home's create menu, under the bar. The button says "Organizar o meu
 * processo de viagem" — "Continuar a organizar o processo" once a conversation has begun — and a
 * tap opens, right there, the same input the chat has, flush with the bar so it follows the bar's
 * side curves. Sending takes the member straight to the Painel de Viagem's chat, which carries on
 * with what they wrote (lib/panfiloLaunch.ts); Panfilo.ai's avatar and name, in that input, take
 * them to the same chat full screen with nothing typed. The open state belongs to the menu, which closes
 * the buttons above while the input is open.
 */
export function PanfiloStartBox({ open, onOpenChange, onLaunch }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLaunch?: () => void;
}) {
  const { t } = useLanguage();
  const reduceMotion = usePlatformReducedMotion();
  const started = usePanfiloConversationStarted(true);

  const transition = reduceMotion ? { duration: 0 } : motionSprings.panel;
  const label = started ? t('feedContinueJourney') : t('feedOrganizeJourney');

  return (
    <div>
      <div className="p-2 pt-0">
        <button
          type="button"
          onClick={() => onOpenChange(!open)}
          // The member is about to write to Panfilo.ai or open its chat: the Painel de Viagem's code is fetched now, while they
          // read and type, so the tap that goes there finds it already on the device.
          onPointerDown={() => prefetchJourneyChat()}
          onFocus={() => prefetchJourneyChat()}
          aria-expanded={open}
          data-guide="feed-journey"
          className="ui-pill ui-pill--keep-label w-full"
        >
          <Route size={14} className="text-accent shrink-0" aria-hidden="true" />
          {/* The label changes once the check answers: a soft cross-fade, never a jump. */}
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={label}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={reduceMotion ? { duration: 0 } : { duration: 0.14 }}
            >
              {label}
            </motion.span>
          </AnimatePresence>
        </button>
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={transition}
            className="overflow-hidden"
            data-guide="feed-panfilo"
          >
            <PanfiloStartInput flush onLaunch={(go) => { onLaunch?.(); go(); }} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * The input itself — the same one the chat has — and what sending does: the Painel de Viagem's chat,
 * carrying on with what was written. The Feed's box above and the platform menu's "+" (ControlCenter,
 * the owner, 2026-11-07: "o Panfilo do feed deve abrir aí mesmo no menu, com as mesmas funções") both
 * draw THIS, so the two can never drift. `onLaunch` is handed the navigation and decides when it runs:
 * the Feed folds its menu and goes at once; the platform menu closes first and goes once its history
 * step is gone.
 */
export function PanfiloStartInput({ flush = false, onLaunch }: { flush?: boolean; onLaunch: (go: () => void) => void }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [text, setText] = useState('');

  const send = () => {
    const message = text.trim();
    if (!message) return;
    guideSignal('journey-sent');
    onLaunch(() => navigate('/my-journey', { state: panfiloStartState(message) }));
  };

  // Panfilo.ai's avatar and name: the chat itself, full screen, without typing a word first.
  const openChat = () => onLaunch(() => navigate('/my-journey', { state: panfiloOpenState() }));

  return (
    <PanfiloComposer
      flush={flush}
      autoFocus
      identity
      onIdentityClick={openChat}
      value={text}
      onChange={(value) => setText(value.slice(0, PANFILO_START_MAX_LENGTH))}
      onSend={send}
      sending={false}
      sendDisabled={!text.trim()}
      placeholder={t('feedOrganizeJourneyPlaceholder')}
      status={null}
      safeAreaBottom={false}
    />
  );
}
