import { useLanguage } from '../../lib/LanguageContext';
import { PanfiloChatHeader, PanfiloComposer } from './PanfiloChat';

/**
 * Panfilo.ai's chat, full screen, drawn the moment the Home hands the member over — before the Painel de
 * Viagem has read its data and the conversation (owner, 2026-11-01: "abrir directamente no chat, sem
 * navegação intermédia"). It is the real chat's own frame — header, message area, input — so when the
 * real one takes its place nothing moves; what the member has just written is already on it. It reads
 * and sends nothing: the page's own chat does that once it is ready.
 */
export function PanfiloOpeningShell({ message, placeholder, onBack }: { message: string | null; placeholder: string; onBack: () => void }) {
  const { t } = useLanguage();
  return (
    <div className="pf-fullscreen" role="status" aria-busy="true" aria-label="Panfilo.ai" data-testid="panfilo-opening">
      <PanfiloChatHeader
        title="Panfilo.ai"
        subtitle={t('myJourney')}
        busy={message !== null}
        floating
        onBack={onBack}
        backLabel={t('close')}
        menuLabel={t('moreOptions')}
        menuItems={[]}
      />
      <div className="panfilo-chat px-4 py-6 sm:px-6 bg-background overflow-y-auto flex flex-col gap-6 no-scrollbar flex-grow flex-1 min-h-0">
        {message !== null && (
          <div className="w-full flex justify-end mx-auto max-w-3xl">
            <div className="max-w-[88%] sm:max-w-[76%] rounded-2xl rounded-br-md bg-surface-2 px-4 py-3 text-foreground">
              <p className="pf-question text-foreground whitespace-pre-wrap break-words">{message}</p>
            </div>
          </div>
        )}
      </div>
      <PanfiloComposer
        value=""
        onChange={() => {}}
        onSend={() => {}}
        // Writing is waiting for the real chat; the spinner is only for a message that is on its way.
        sending={message !== null}
        disabled
        sendDisabled
        placeholder={placeholder}
        status={null}
        safeAreaBottom
      />
    </div>
  );
}
