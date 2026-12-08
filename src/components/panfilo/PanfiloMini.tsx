import React from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import { PanfiloAvatar } from '../PanfiloAvatar';
import { CallMini } from '../mentoring/call/CallMini';

/**
 * Panfilo.ai minimised — the floating window over whatever page the member went to; tapped,
 * it opens the chat full screen on /my-journey again (lib/activePanfiloChat.ts).
 */
export function PanfiloMini({ busy, onExpand }: { busy: boolean; onExpand: () => void }) {
  const { t } = useLanguage();
  return (
    <CallMini name="Panfilo.ai" muted={false} onExpand={onExpand}>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#131315]">
        <PanfiloAvatar className="h-14 w-14" />
        {busy && (
          <span className="text-[11px] font-semibold text-white/80" aria-live="polite">
            {t('panfiloMiniWriting')}
          </span>
        )}
      </div>
    </CallMini>
  );
}