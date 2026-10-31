import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Sparkles } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { invalidateScheduling } from '../../lib/bookings';
import { fillCopy } from '../../lib/bookingTime';
import { localeTag } from '../../lib/i18n/language';
import {
  activeQuotes, compareQuotes,
  type PanfiloQuote, type PanfiloRecipient, type PanfiloRecipientStatus, type PanfiloRequest, type PanfiloRequestStatus,
} from '../../lib/panfiloQuotes';
import { panfiloRequestsErrorKey, usePanfiloRequests } from '../../lib/panfiloRequests';
import { runConfirmedTool, runPanfiloTool, type ToolOutcome } from '../../lib/relocationClient';
import { formatServicePrice, formatSession } from '../../lib/serviceCatalog';
import { VerifiedBadge } from '../VerifiedBadge';
import { outcomeFailureText, toolFailureText } from '../ai/AssistantProposals';
import { FormError } from '../hub/FormError';
import { HubButton } from '../hub/HubPrimitives';
import { formatDate } from '../relocation/format';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { BookingCardSkeleton } from '../ui/Skeleton';
import { UiEmptyState } from '../ui/Surface';
import { PanfiloAdjustDialog } from './PanfiloAdjustDialog';
import { QuoteRow } from './QuoteRow';

/** The answer a card minted from the tracker sits under: there is no chat message for it, so it stays at the end of the list. */
export const TRACKER_MESSAGE_ID = 'tracker';

/** Statuses are information, in grey: a decline or an expiry is not an error of the member's. */
const REQUEST_STATUS_KEYS: Readonly<Record<PanfiloRequestStatus, string>> = {
  open: 'panfiloRequestOpen',
  booked: 'panfiloRequestBooked',
  closed: 'panfiloRequestClosed',
  withdrawn: 'panfiloRequestWithdrawn',
  expired: 'panfiloRequestExpired',
};

const RECIPIENT_STATUS_KEYS: Readonly<Record<PanfiloRecipientStatus, string>> = {
  sent: 'panfiloRecipientSent',
  seen: 'panfiloRecipientSeen',
  quoted: 'panfiloRecipientQuoted',
  adjustment_requested: 'panfiloRecipientAdjustmentRequested',
  declined: 'panfiloRecipientDeclined',
  expired: 'panfiloRecipientExpired',
  withdrawn: 'panfiloRecipientWithdrawn',
  accepted: 'panfiloRecipientAccepted',
  not_chosen: 'panfiloRecipientNotChosen',
};

/** A specialist who still owes an answer: the deadline is worth showing. */
const AWAITING: readonly PanfiloRecipientStatus[] = ['sent', 'seen', 'adjustment_requested'];

/**
 * The requests Panfilo.ai sent for the member (Modo PANFILO.ai), read from the database so they
 * survive a reload or another device: one row per specialist with its state and deadline, each quote
 * as the specialist wrote it, "mais acessível" and "mais qualificado" by code. The `chat` variant shows
 * only what is still open, pinned above the chat's messages; the `page` variant is the Propostas tab
 * and shows the whole history. Every action is a tool call: choosing a quote hands the server's signed
 * acceptance card to the chat's cards (onPropose), an adjustment is reviewed in its own dialog,
 * withdrawing is confirmed on the server's own summary. Nothing here writes to the database.
 */
export function PanfiloRequestTracker({ variant, onPropose, onExpandedChange }: {
  variant: 'chat' | 'page';
  /** A proposal the server minted for a choice made here: the cards draw and confirm it (useAssistantProposals.propose). */
  onPropose: (outcome: ToolOutcome, messageId: string) => void;
  /** The chat variant: whether a card is unfolded — the chat then gives it the messages' room, down to the input. */
  onExpandedChange?: (expanded: boolean) => void;
}) {
  const { t } = useLanguage();
  const requests = usePanfiloRequests();
  // Above the chat one card at a time is unfolded; the Propostas tab shows every card whole.
  const [unfoldedId, setUnfoldedId] = useState<string | null>(null);
  const shown = (requests.data?.requests ?? []).filter((request) => variant === 'page' || request.status === 'open');
  const unfolded = variant === 'chat' && shown.some((request) => request.id === unfoldedId);
  useEffect(() => {
    if (!onExpandedChange) return;
    onExpandedChange(unfolded);
    return () => onExpandedChange(false);
  }, [unfolded, onExpandedChange]);

  if (requests.isPending) return <BookingCardSkeleton />;
  if (requests.isError) {
    return <p role="alert" className="text-sm font-semibold text-error">{t(panfiloRequestsErrorKey(requests.error))}</p>;
  }
  if (shown.length === 0) {
    return variant === 'page'
      ? <UiEmptyState className="ui-card--flush" icon={<Sparkles size={26} />} title={t('reservationsEmptyProposals')} />
      : null;
  }
  return (
    <div className="space-y-4">
      {shown.map((request) => (
        <RequestCard
          key={request.id}
          request={request}
          onPropose={onPropose}
          {...(variant === 'chat'
            ? { expanded: request.id === unfoldedId, onExpand: (next: boolean) => setUnfoldedId(next ? request.id : null) }
            : { expanded: true })}
        />
      ))}
    </div>
  );
}

/** The targets of an adjustment, in words: "80,00 € · 45 min · outros horários". */
function adjustmentAsked(recipient: PanfiloRecipient, currency: string | null, t: (key: string) => string, locale: string): string {
  return [
    recipient.adjTargetPrice !== null ? formatServicePrice(recipient.adjTargetPrice, currency, locale, t('serviceFree')) : null,
    recipient.adjTargetMinutes !== null ? formatSession(recipient.adjTargetMinutes, locale) : null,
    recipient.adjOtherTimes ? t('panfiloQuoteAdjustOtherTimes') : null,
  ].filter((part): part is string => part !== null).join(' · ');
}

function RequestCard({ request, onPropose, expanded, onExpand }: {
  request: PanfiloRequest;
  onPropose: (outcome: ToolOutcome, messageId: string) => void;
  /** Folded: one line per specialist (above the chat, so the messages stay in view). */
  expanded: boolean;
  /** Above the chat only: unfolds or folds the card. */
  onExpand?: (expanded: boolean) => void;
}) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const locale = localeTag(language);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [adjusting, setAdjusting] = useState<PanfiloQuote | null>(null);
  // The server's own summary of the withdrawal, waiting for the member's yes or no.
  const [withdrawal, setWithdrawal] = useState<{ summary: string; answer: (agreed: boolean) => void } | null>(null);
  const open = request.status === 'open';
  const comparison = compareQuotes(activeQuotes(request.recipients));
  const offers = activeQuotes(request.recipients).length;

  const choose = async (quote: PanfiloQuote, startsAt: string) => {
    setBusy(true);
    setFailure(null);
    try {
      // No token: the server prepares the acceptance from the quote as it stands now and signs the card the member confirms.
      const outcome = await runPanfiloTool({ tool: 'accept_specialist_quote', args: { quote_id: quote.id, starts_at: startsAt }, language }, user?.id);
      if (outcome.status === 'confirmation_required') {
        onPropose(outcome, TRACKER_MESSAGE_ID);
        // The card to confirm lands at the end of the chat's messages: folded, the card gives them back their room.
        onExpand?.(false);
      } else {
        setFailure(outcomeFailureText(outcome, t));
      }
    } catch (err) {
      setFailure(toolFailureText(err, t));
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async () => {
    setBusy(true);
    setFailure(null);
    try {
      const outcome = await runConfirmedTool(
        { tool: 'withdraw_quote_request', args: { request_id: request.id }, language },
        (proposal) => new Promise<boolean>((resolve) => {
          setWithdrawal({ summary: proposal.summary, answer: (agreed) => { setWithdrawal(null); resolve(agreed); } });
        }),
        user?.id,
      );
      if (outcome === null) return;
      if (outcome.status === 'ok') {
        if (user?.id) void invalidateScheduling(queryClient, user.id);
      } else {
        setFailure(outcomeFailureText(outcome, t));
      }
    } catch (err) {
      setFailure(toolFailureText(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="ui-card flex min-w-0 flex-col gap-3 p-3 sm:p-4">
      <div className="flex min-w-0 items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{t('panfiloTrackerTitle')}</p>
          <p className="break-words text-sm font-semibold text-foreground">{request.title ?? t('bookingPanfiloTitleFallback')}</p>
          <p className="break-words text-xs font-semibold text-muted-foreground">
            {fillCopy(t('panfiloTrackerRef'), { ref: request.ref })}
            {open && ` · ${fillCopy(t('panfiloTrackerOpenUntil'), { date: formatDate(request.expiresAt, locale, true) })}`}
          </p>
        </div>
        <span className="ui-chip ui-chip--sm shrink-0">{t(REQUEST_STATUS_KEYS[request.status])}</span>
        {onExpand && (
          <button type="button" className="ui-chip ui-chip--sm shrink-0" aria-expanded={expanded} onClick={() => onExpand(!expanded)}>
            <ChevronDown size={14} aria-hidden="true" className={expanded ? 'rotate-180' : undefined} />
            {t(expanded ? 'collapse' : 'expand')}
          </button>
        )}
      </div>

      {!expanded ? (
        <ul className="space-y-1">
          {request.recipients.map((recipient) => {
            const active = recipient.quotes.find((quote) => quote.status === 'active');
            return (
              <li key={recipient.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-semibold text-foreground">{recipient.businessName ?? t('specialist')}</span>
                {recipient.verified && <VerifiedBadge label={t('verified')} />}
                <span className="ui-chip ui-chip--sm">{t(RECIPIENT_STATUS_KEYS[recipient.status])}</span>
                {active && <span className="ui-row-desc">{`${formatServicePrice(active.price, active.currency, locale, t('serviceFree'))} · ${formatSession(active.durationMinutes, locale)}`}</span>}
              </li>
            );
          })}
        </ul>
      ) : (
        <>
          {offers >= 2 && !comparison.sameBasis && <p className="ui-row-desc">{t('panfiloNotComparable')}</p>}

          <ul className="space-y-3">
            {request.recipients.map((recipient) => {
              const awaiting = AWAITING.includes(recipient.status);
              const mayChoose = open && (recipient.status === 'quoted' || recipient.status === 'adjustment_requested');
              const mayAdjust = open && recipient.status === 'quoted' && recipient.adjRequestedAt === null;
              return (
                <li key={recipient.id} className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold text-foreground">{recipient.businessName ?? t('specialist')}</span>
                    {recipient.verified && <VerifiedBadge label={t('verified')} />}
                    {request.recipients.length > 1 && recipient.rank === 1 && <span className="ui-chip ui-chip--sm">{t('panfiloMostQualified')}</span>}
                    <span className="ui-chip ui-chip--sm">{t(RECIPIENT_STATUS_KEYS[recipient.status])}</span>
                    {awaiting && <span className="ui-row-desc">{fillCopy(t('panfiloRecipientAnswerBy'), { date: formatDate(recipient.answerDueAt, locale, true) })}</span>}
                  </div>
                  {recipient.adjRequestedAt !== null && (
                    <p className="ui-row-desc">
                      {`${t('panfiloRecipientAdjustAsked')} ${adjustmentAsked(recipient, recipient.quotes.find((quote) => quote.status === 'active')?.currency ?? recipient.quotes[0]?.currency ?? null, t, locale)}`}
                      {recipient.adjAnswer === 'kept' && ` · ${t('panfiloRecipientAdjustKept')}`}
                      {recipient.adjAnswer === 'expired' && ` · ${t('panfiloRecipientAdjustExpired')}`}
                    </p>
                  )}
                  {[...recipient.quotes].sort((a, b) => b.version - a.version).map((quote) => (
                    <QuoteRow
                      key={quote.id}
                      quote={quote}
                      cheapest={comparison.cheapestQuoteId === quote.id}
                      busy={busy}
                      onChoose={mayChoose && quote.status === 'active' ? choose : undefined}
                      // A revised proposal already used the specialist's one change: accepted, never adjusted.
                      onAskAdjust={mayAdjust && quote.status === 'active' && quote.version === 1 ? setAdjusting : undefined}
                    />
                  ))}
                </li>
              );
            })}
          </ul>

          {open && (
            <div className="flex flex-wrap items-center gap-2">
              <HubButton disabled={busy} onClick={() => void withdraw()}>{t('panfiloRequestWithdraw')}</HubButton>
            </div>
          )}
        </>
      )}

      <FormError message={failure} />

      {adjusting && <PanfiloAdjustDialog quote={adjusting} onClose={() => setAdjusting(null)} />}

      <ConfirmDialog
        open={withdrawal !== null}
        title={t('panfiloWithdrawTitle')}
        message={withdrawal?.summary ?? ''}
        confirmLabel={t('panfiloWithdrawButton')}
        onConfirm={() => withdrawal?.answer(true)}
        onCancel={() => withdrawal?.answer(false)}
      />
    </article>
  );
}
