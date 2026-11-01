import React from 'react';
import { AlertCircle, Info, Loader2, MessageSquare } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';
import type { CheckoutState } from '../../lib/paymentContract';

/** What the member is looking at: the server's checkout state, or the browser's own "still waiting". */
export type PaymentReturnCardState = CheckoutState | 'stillConfirming';

interface Words {
  title?: string;
  body: string;
}

/**
 * The words of each state. Each says only what the system knows at that moment: nothing is promised
 * beyond "the account updates once the payment is confirmed", and a payment that has not arrived is
 * never called lost.
 */
function wordsFor(state: PaymentReturnCardState, purpose: 'credit_pack' | 'ai_plan'): Words {
  switch (state) {
    case 'creating':
    case 'processing': return { title: 'payProcessingTitle', body: 'payProcessingBody' };
    case 'stillConfirming': return { body: 'payProcessingStill' };
    case 'completed': return { body: purpose === 'ai_plan' ? 'aiSubscriptionCheckoutSuccess' : 'paySuccessPack' };
    case 'expired': return { body: 'payExpiredState' };
    case 'failed': return { body: 'payFailedState' };
    case 'review': return { body: 'payReviewBody' };
    case 'closed': return { body: 'payClosedState' };
  }
}

/** The two states a member may want to talk to someone about. */
const OFFERS_SUPPORT: ReadonlySet<PaymentReturnCardState> = new Set<PaymentReturnCardState>(['review', 'closed']);

const ACTION_CLASS = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-sm border px-3 py-2 text-xs font-semibold transition-all hover:opacity-90';

/**
 * Where a card payment stands, on the page the hosted checkout sent the member back to. Information,
 * not alarm: processing, still confirming, expired, review and closed use the neutral card of the
 * pending-request notes (never the warning tone, which the platform draws in red). Only a failed
 * payment is red, and then as text and border with no fill.
 *
 * It states a state and nothing else: the page owns the confirm loop, the toast, the reload and the
 * address clean-up (src/lib/paymentSettle.ts), and decides when to show or dismiss the card.
 */
export function PaymentReturnCard({ state, purpose, supersededRequest = false, onOpenSupport, onDismiss }: {
  state: PaymentReturnCardState;
  purpose: 'credit_pack' | 'ai_plan';
  /** A pending bank-transfer request for the same item was cancelled by this payment. */
  supersededRequest?: boolean;
  onOpenSupport?: () => void;
  onDismiss?: () => void;
}) {
  const { t } = useLanguage();
  const words = wordsFor(state, purpose);
  const failed = state === 'failed';
  const waiting = state === 'creating' || state === 'processing';
  const Icon = waiting ? Loader2 : failed ? AlertCircle : Info;
  const showSupport = onOpenSupport !== undefined && OFFERS_SUPPORT.has(state);
  // A card that is still working has nothing to close yet.
  const showDismiss = onDismiss !== undefined && !waiting;

  return (
    <div
      data-state={state}
      // Errors are announced at once; progress and outcomes wait their turn.
      role={failed ? 'alert' : 'status'}
      className={cn('flex flex-col gap-3 rounded-sm border bg-surface-2 p-4', failed ? 'border-error' : 'border-border')}
    >
      <div className="flex items-start gap-3">
        <Icon aria-hidden="true" size={18} className={cn('mt-0.5 shrink-0', failed ? 'text-error' : 'text-accent', waiting && 'motion-safe:animate-spin')} />
        <div className="flex min-w-0 flex-col gap-1">
          {words.title && <p className="m-0 text-sm font-bold text-foreground">{t(words.title)}</p>}
          <p className={cn('m-0 text-sm font-semibold', failed ? 'text-error' : 'text-muted-foreground')}>{t(words.body)}</p>
          {state === 'completed' && supersededRequest && <p className="m-0 text-xs font-semibold text-muted-foreground">{t('paySupersededNote')}</p>}
        </div>
      </div>
      {(showSupport || showDismiss) && (
        <div className="flex flex-wrap items-center gap-2">
          {showSupport && (
            <button type="button" onClick={onOpenSupport} className={cn(ACTION_CLASS, 'border-cta bg-cta text-cta-foreground')}>
              <MessageSquare aria-hidden="true" size={13} />
              {t('contactSupport')}
            </button>
          )}
          {showDismiss && (
            <button type="button" onClick={onDismiss} className={cn(ACTION_CLASS, 'border-border bg-background text-muted-foreground hover:text-foreground')}>
              {t('close')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
