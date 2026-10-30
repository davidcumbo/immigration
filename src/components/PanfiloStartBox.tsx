import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUp, Route } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useLanguage } from '../lib/LanguageContext';
import { motionSprings } from '../lib/motion';
import { panfiloStartState, PANFILO_START_MAX_LENGTH } from '../lib/panfiloLaunch';
import { PanfiloAvatar } from './PanfiloAvatar';
import { usePlatformReducedMotion } from './ui/PlatformMotion';

/**
 * "Organizar o meu processo de viagem", under the Home's create menu. A tap opens Panfilo.ai's own
 * input in place; sending takes the member straight to the Painel de Viagem's chat, which starts
 * with what they wrote (lib/panfiloLaunch.ts).
 */
export function PanfiloStartBox({ onLaunch }: { onLaunch?: () => void }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const reduceMotion = usePlatformReducedMotion();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { if (open) field.current?.focus(); }, [open]);

  const send = () => {
    const message = text.trim();
    if (!message) return;
    onLaunch?.();
    navigate('/my-journey', { state: panfiloStartState(message) });
  };

  return (
    <div className="p-2 pt-0">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="ui-pill ui-pill--keep-label w-full"
      >
        <Route size={14} className="text-accent shrink-0" aria-hidden="true" />
        {t('feedOrganizeJourney')}
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={reduceMotion ? { duration: 0 } : motionSprings.panel}
            className="overflow-hidden"
          >
            <div className="pf-start mt-2 flex items-end gap-2 rounded-[20px] border border-border bg-surface px-3 py-2">
              <PanfiloAvatar className="mb-0.5 h-8 w-8" />
              <textarea
                ref={field}
                rows={1}
                value={text}
                maxLength={PANFILO_START_MAX_LENGTH}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    send();
                  }
                }}
                placeholder={t('feedOrganizeJourneyPlaceholder')}
                aria-label={t('feedOrganizeJourneyPlaceholder')}
                className="pf-start-field min-w-0 flex-1 resize-none bg-transparent py-1.5 text-[15px] font-medium leading-snug text-foreground outline-none placeholder:text-muted-foreground"
              />
              <button
                type="button"
                onClick={send}
                disabled={!text.trim()}
                aria-label={t('send')}
                title={t('send')}
                className="pf-start-send"
              >
                <ArrowUp size={20} strokeWidth={2.5} aria-hidden="true" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
