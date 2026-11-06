import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { openMessages } from '../../lib/desktopMessages';
import { queryKeys } from '../../lib/queryKeys';
import { cheapestCreditPackage, formatPrice } from '../../lib/creditsClient';
import { creditsRunningLow, type AiUsageStatus } from '../../lib/aiUsageClient';
import { useAiBuyOptions } from '../../hooks/useAiBuyOptions';
import { useAiPurchase } from '../../hooks/useAiPurchase';
import { useCardChoice } from '../payments/useCardChoice';
import { nativeBridge } from '../../lib/nativeBridge';

/**
 * The composer's one-click credits when the wallet is running out (the owner, 2026-11-01): a thick "+" — no outline, no
 * fill — with the cheapest credit pack in front of it ("+ 100 Panfilos · 1,00 US$"), in the free space under the session
 * line, so the box never grows and the line never moves up. One tap records the request for that pack and the member stays
 * in the conversation; once it is sent the same place says so and offers the support chat, where the payment is arranged
 * and the credits are fulfilled. Where the server says card is open for that pack the tap opens the method sheet first, so the
 * member picks card or bank transfer (the Credits page's own choice, `useCardChoice`); everywhere else it is the one tap above.
 * It renders nothing — and reads nothing — until the wallet really is low.
 */
export function PanfiloQuickAdd({ usage }: { usage: AiUsageStatus | null | undefined }) {
  // Credits are bought on the website only: the native app offers no pack (and reads none).
  return creditsRunningLow(usage) && nativeBridge() === null ? <QuickAddOffer /> : null;
}

function QuickAddOffer() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const options = useAiBuyOptions();
  const { busyId, requestPurchase } = useAiPurchase(() => queryClient.invalidateQueries({ queryKey: queryKeys.credits.all }));

  const waiting = options.isError ? null : options.data?.pendingPurchase ?? null;
  // Nothing to ask the server while a request is already waiting: that state shows no button.
  const choice = useCardChoice('credit_pack', waiting ? undefined : session?.user.id, 'z-[10001]');
  if (waiting) {
    return (
      <div className="pf-quickadd" data-testid="pf-quickadd-sent">
        <button type="button" className="pf-quickadd-button" onClick={() => openMessages(navigate, '/messages?type=admin')}>
          <span role="status" className="pf-quickadd-pack">{t('aiQuickAddPending')}</span>
          <span className="pf-quickadd-link">{t('aiGoToChat')}</span>
        </button>
      </div>
    );
  }

  const pack = options.isError ? null : cheapestCreditPackage(options.data?.packages ?? []);
  if (!pack) return null;
  const summary = `${pack.credits_amount} ${t('creditsUnit')} · ${formatPrice(pack.price_cents, pack.currency)}`;
  return (
    <>
      <div className="pf-quickadd" data-testid="pf-quickadd">
        <button
          type="button"
          className="pf-quickadd-button"
          onClick={() => void choice.choose({ itemId: pack.id, itemLabel: pack.name, onChooseManual: () => requestPurchase(pack, { stay: true }) })}
          disabled={busyId !== null || choice.choosing}
          aria-label={`${t('aiQuickAddButton')}: ${summary}`}
          title={`${t('aiQuickAddButton')}: ${summary}`}
        >
          <Plus size={18} strokeWidth={3.4} aria-hidden="true" />
          <span className="pf-quickadd-pack">{summary}</span>
        </button>
      </div>
      {choice.sheet}
    </>
  );
}

export default PanfiloQuickAdd;
