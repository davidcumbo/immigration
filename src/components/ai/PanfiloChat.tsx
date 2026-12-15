import { useMemo, type ComponentProps } from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import type { AiUsageStatus } from '../../lib/aiUsageClient';
import {
  PanfiloAnswerHeader,
  PanfiloChatHeader,
  PanfiloComposer as SharedComposer,
  PanfiloMessageActions as SharedMessageActions,
  PanfiloUsageLine as SharedUsageLine,
  RoundMenu,
  plainAnswerText,
  setBeforeDictation,
  type PanfiloChatText,
  type PanfiloMenuItem,
} from '../../panfiloChat/PanfiloChatParts';
import { PanfiloQuickAdd } from './PanfiloQuickAdd';
import { askBeforeDevice } from '../../lib/permissionAsk';

// On immitrip.com the dictation's microphone is asked for by HIMMIH TRIP first (lib/permissionAsk.ts).
setBeforeDictation(() => askBeforeDevice('microphone'));

/**
 * Panfilo.ai's chat on immitrip.com: the shared chat interface (src/panfiloChat/PanfiloChatParts.tsx —
 * the one every Panfilo.ai conversation draws, HIMMIH Business's included) with immitrip.com's words,
 * its credits page behind the usage line and its one-tap credits beside send.
 *
 * Both of the panel's chats use it: Panfilo.ai and the interview simulator. Only the look lives here:
 * what is sent, stored and proposed stays in MyJourneyPage.
 */

export { PanfiloAnswerHeader, PanfiloChatHeader, RoundMenu, plainAnswerText };
export type { PanfiloMenuItem };

/** immitrip.com's words for the shared chat. */
function useSocialChatText(): PanfiloChatText {
  const { t, language } = useLanguage();
  return useMemo(() => ({
    language,
    labels: {
      copy: t('panfiloCopy'),
      copied: t('panfiloCopied'),
      readAloud: t('panfiloReadAloud'),
      stopReading: t('panfiloStopReading'),
      star: t('starMessage'),
      unstar: t('unstarMessage'),
      dictate: t('panfiloDictate'),
      stopDictation: t('panfiloStopDictation'),
      send: t('send'),
      usageUsed: t('aiUsageUsedPrefix'),
      usageResetsIn: t('aiUsageResetsIn'),
    },
  }), [t, language]);
}

export function PanfiloMessageActions(props: Omit<ComponentProps<typeof SharedMessageActions>, 'chatText'>) {
  const chatText = useSocialChatText();
  return <SharedMessageActions {...props} chatText={chatText} />;
}

/** The session's usage line; a tap opens the credits page. */
export function PanfiloUsageLine({ usage }: { usage: AiUsageStatus | null | undefined }) {
  const chatText = useSocialChatText();
  return <SharedUsageLine usage={usage} to="/credits" chatText={chatText} />;
}

export function PanfiloComposer(props: Omit<ComponentProps<typeof SharedComposer>, 'chatText' | 'usageTo' | 'onUsageClick' | 'extra' | 'usage'> & {
  usage?: AiUsageStatus | null;
}) {
  const chatText = useSocialChatText();
  return <SharedComposer {...props} chatText={chatText} usageTo="/credits" extra={<PanfiloQuickAdd usage={props.usage} />} />;
}
