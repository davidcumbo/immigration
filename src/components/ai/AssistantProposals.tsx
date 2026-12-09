import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import type { AssistantProposal } from '../../lib/aiAssistantClient';
import { invalidateScheduling } from '../../lib/bookings';
import { fillCopy, formatBookingWhen, viewerTimeZone } from '../../lib/bookingTime';
import { TALENT_PROFILE_PATH } from '../../lib/panfiloPlatform';
import { localeTag } from '../../lib/i18n/language';
import { makesNew, proposalRelation } from '../../lib/panfiloProposals';
import { cn } from '../../lib/utils';
import { RESERVATIONS_PATH } from '../../lib/panfiloPlatform';
import { isPanfiloToolsOff, runPanfiloTool, type BookingProposalPreview, type ToolOutcome } from '../../lib/relocationClient';
import { formatServicePrice } from '../../lib/serviceCatalog';
import { BookingReviewRows, ReviewRows } from '../booking/BookingReviewRows';
import { FormError } from '../hub/FormError';
import { QuoteAcceptDetails } from '../panfilo/QuoteAcceptDetails';
import { QuoteAdjustDetails } from '../panfilo/QuoteAdjustDetails';
import { QuoteRequestDetails } from '../panfilo/QuoteRequestDetails';
import { proposalFields, type Translate } from './proposalFields';

/**
 * The changes Panfilo.ai proposes in the Painel de Viagem chat. A write the model asks for (a task,
 * a milestone, a budget item, the relocation plan, a booking, a request for quotes, an accepted quote)
 * is never made on its say-so: the Worker mints a token for those exact arguments and the page shows a
 * card. Nothing changes until the member presses the card's button, which runs the same tool through
 * the same executor with that token (POST /api/ai/tools/run); Dismiss only forgets the card.
 *
 * A booking's card is the booking's own review (BookingReviewRows): the service, the specialist, the
 * time in the member's zone, the length, the price and how it is confirmed, plus where the member
 * will see it once it is made — the same page a booking from the specialist's page lands on. The cards
 * of Modo PANFILO.ai draw what the server read the same way (src/components/panfilo): the request's
 * exact text and recipients, a quote's terms, an adjustment's targets — and their button names the
 * action and the commitment ("Enviar pedido a 3 especialistas", "Aceitar e marcar · 120,00 EUR").
 */

/** Where the member follows the requests Panfilo.ai sent for them: the Propostas tab of their bookings. */
export const PROPOSALS_PATH = `${RESERVATIONS_PATH}?tab=proposals`;

/** The line under the cards: what happened, and — when there is somewhere to go — the link there. */
export interface ProposalNotice {
  text: string;
  link?: { to: string; label: string };
  /** The answer whose card it is about: the line shows where that card was. */
  messageId?: string;
  /** The change was not made: the line is an error, in red. */
  failed?: true;
}

/** A card on screen: the proposal, and the answer it sits under. */
export type ProposalCard = AssistantProposal & { messageId: string };

/** The booking a successful `book_service` or `accept_specialist_quote` answered with, when it is one. */
function bookedStatus(result: unknown): 'pending' | 'approved' | null {
  const booking = result && typeof result === 'object' ? (result as { booking?: unknown }).booking : null;
  const status = booking && typeof booking === 'object' ? (booking as { status?: unknown }).status : null;
  return status === 'pending' || status === 'approved' ? status : null;
}

/** What a failed tool call says: the tools switched off for this account in the member's words, else the message the call carried. */
export function toolFailureText(error: unknown, t: Translate): string {
  if (isPanfiloToolsOff(error)) return t('panfiloToolsOff');
  return error instanceof Error && error.message ? error.message : t('relocToolError');
}

/** What a refusal or an error outcome says; a tool that answered otherwise said nothing to show. */
export function outcomeFailureText(outcome: ToolOutcome, t: Translate): string {
  return 'message' in outcome ? outcome.message : t('relocToolError');
}

/** A proposal as the chat draws it, from the outcome a tool call answered with. */
function proposalOf(outcome: Extract<ToolOutcome, { status: 'confirmation_required' }>): AssistantProposal {
  const { name, summary, args, token, expiresAt, target, preview } = outcome;
  return { tool: name, summary, args, token, expiresAt, ...(target ? { target } : {}), ...(preview ? { preview } : {}) };
}

export function useAssistantProposals({ userId, onApplied }: { userId?: string; onApplied?: (proposal: AssistantProposal) => void }) {
  const { t, language } = useLanguage();
  const queryClient = useQueryClient();
  const [proposals, setProposals] = useState<ProposalCard[]>([]);
  const [applying, setApplying] = useState<string | null>(null);
  // The card being confirmed right now, read by add() (a functional update cannot see the state).
  const applyingRef = useRef<string | null>(null);
  // What came for that card while it was being confirmed, by token (a functional update may run twice).
  const heldRef = useRef(new Map<string, ProposalCard>());
  const [notice, setNotice] = useState<ProposalNotice | null>(null);

  // One card per change, and no change lost (src/lib/panfiloProposals.ts). Across answers the newest
  // proposal is the member's latest word: it takes the place of every card for the same target that it
  // repeats, narrows or corrects — with its fresh token (a token lives 10 minutes), under its answer. A
  // different change to the same task keeps its own card. What a card writes is on it, field by field
  // (proposalFields), and the model reads each card's arguments in its notes. The card being confirmed
  // right now is never swapped — confirming it would leave its twin on screen, and a second tap would
  // make the change twice: what came for it waits until that confirmation ends (apply).
  const add = useCallback((items: AssistantProposal[], messageId: string) => {
    setProposals((previous) => items.reduce<ProposalCard[]>((cards, item) => {
      const superseded = (entry: ProposalCard) => entry.token === item.token
        || (!!item.target && entry.tool === item.tool && entry.target === item.target && proposalRelation(item.tool, entry.args, item.args) !== 'separate');
      // A newer word for a held card takes its place there too: the replay never brings back what it replaced.
      for (const held of [...heldRef.current.values()]) if (held.token !== item.token && superseded(held)) heldRef.current.delete(held.token);
      if (cards.some((entry) => superseded(entry) && entry.token === applyingRef.current)) {
        heldRef.current.set(item.token, { ...item, messageId });
        return cards;
      }
      return [...cards.filter((entry) => !superseded(entry)), { ...item, messageId }];
    }, previous));
  }, []);

  const remove = useCallback((token: string) => {
    setProposals((previous) => previous.filter((entry) => entry.token !== token));
  }, []);

  const clear = useCallback(() => {
    // Held cards belong to the conversation that just ended: a confirmation still running never brings them back.
    heldRef.current.clear();
    setProposals([]);
    setNotice(null);
  }, []);

  /** The line under the cards ("Alteração aplicada.") belongs to the moment it was said: the next message of the member ends it. */
  const clearNotice = useCallback(() => setNotice(null), []);

  /**
   * A proposal minted outside a chat turn — the tracker's "Escolher", a 1-or-3 choice on the request
   * card — drawn under `messageId` exactly like one the chat streamed, and confirmed the same way.
   */
  const propose = useCallback((outcome: ToolOutcome, messageId: string) => {
    if (outcome.status !== 'confirmation_required') return;
    add([proposalOf(outcome)], messageId);
  }, [add]);

  const apply = useCallback(async (proposal: ProposalCard) => {
    setApplying(proposal.token);
    applyingRef.current = proposal.token;
    setNotice(null);
    const { messageId } = proposal;
    let made = false;
    let expired = false;
    try {
      const outcome = await runPanfiloTool({ tool: proposal.tool, args: proposal.args, confirmToken: proposal.token, preview: proposal.preview, language }, userId);
      if (outcome.status === 'ok') {
        made = true;
        // What was made is the tool's to say, never the preview's: the line and the refresh follow the tool
        // and its answer. A booking (from a service or from an accepted quote) says what the specialist does
        // next, and where it is.
        const booked = proposal.tool === 'book_service' || proposal.tool === 'accept_specialist_quote' ? bookedStatus(outcome.result) : null;
        if (booked) {
          setNotice({
            text: booked === 'pending' ? `${t('bookingSentTitle')}. ${t('bookingNotifyLine')}` : `${t('bookingConfirmedTitle')}.`,
            link: { to: RESERVATIONS_PATH, label: t('bookingSeeMine') },
            messageId,
          });
        } else if (proposal.tool === 'request_specialist_quotes') {
          setNotice({ text: t('panfiloQuoteRequestSent'), link: { to: PROPOSALS_PATH, label: t('panfiloTrackerSee') }, messageId });
        } else if (proposal.tool === 'withdraw_quote_request') {
          setNotice({ text: t('panfiloWithdrawn'), messageId });
        } else if (proposal.tool === 'ask_quote_adjustment') {
          setNotice({ text: t('panfiloQuoteAdjustSent'), messageId });
        } else if (proposal.tool === 'save_talent_profile') {
          setNotice({
            text: t('panfiloTalentCvDone'),
            link: { to: TALENT_PROFILE_PATH, label: t('panfiloTalentCvSee') },
            messageId,
          });
        } else {
          setNotice({ text: t('relocProposalDone'), messageId });
        }
        // The bookings page and the tracker are up to date the moment the member opens them.
        if (userId && (booked || proposal.tool === 'request_specialist_quotes' || proposal.tool === 'withdraw_quote_request' || proposal.tool === 'ask_quote_adjustment')) {
          void invalidateScheduling(queryClient, userId);
        }
        remove(proposal.token);
        onApplied?.(proposal);
      } else if (outcome.status === 'refused' && outcome.code === 'confirmation_invalid') {
        expired = true;
        setNotice({ text: t('relocProposalExpired'), messageId, failed: true });
        remove(proposal.token);
      } else {
        setNotice({ text: outcomeFailureText(outcome, t), messageId, failed: true });
      }
    } catch (err) {
      setNotice({ text: toolFailureText(err, t), messageId, failed: true });
    } finally {
      setApplying(null);
      applyingRef.current = null;
      // What came for this card meanwhile: shown when the change was not made — an expired or failed card
      // never leaves the member without the newer one — and after it was made whenever it still changes
      // something (a correction, or more for the same row). Dropped only when it would be made twice: a new
      // row or a booking, or what the confirmed card already made.
      const held = [...heldRef.current.values()]
        .filter((item) => !made || (!makesNew(item.tool, item.args) && proposalRelation(item.tool, proposal.args, item.args) !== 'covered'));
      heldRef.current.clear();
      // The newer card stands in for the expired one: "ask again" would be wrong with it on screen.
      if (expired && held.length > 0) setNotice(null);
      for (const { messageId: heldFor, ...item } of held) add([item], heldFor);
    }
  }, [language, userId, t, remove, onApplied, queryClient, add]);

  /**
   * Asks the server for the same proposal again, with these arguments (the card's own when none are
   * given): a card past its token's ten minutes, or the request card with another set of specialists.
   * No model turn: the tool prepares and signs a fresh card, which takes the old one's place under the
   * same answer. A refusal keeps the old card and says why. Only `applying` is set, never the ref that
   * holds twins: a re-preparation has no twin, its answer is what replaces the card.
   */
  const reprepare = useCallback(async (proposal: ProposalCard, args: Record<string, unknown> = proposal.args) => {
    setApplying(proposal.token);
    setNotice(null);
    try {
      const outcome = await runPanfiloTool({ tool: proposal.tool, args, language }, userId);
      if (outcome.status === 'confirmation_required') {
        remove(proposal.token);
        add([proposalOf(outcome)], proposal.messageId);
      } else {
        setNotice({ text: outcomeFailureText(outcome, t), messageId: proposal.messageId, failed: true });
      }
    } catch (err) {
      setNotice({ text: toolFailureText(err, t), messageId: proposal.messageId, failed: true });
    } finally {
      setApplying(null);
    }
  }, [language, userId, t, remove, add]);

  return { proposals, applying, notice, add, apply, propose, reprepare, dismiss: remove, clear, clearNotice };
}

/** The line under the cards, with its link when it has one. */
export function ProposalNoticeLine({ notice }: { notice: ProposalNotice | null }) {
  if (!notice) return null;
  return (
    <p className={cn('mx-auto w-full max-w-3xl text-xs font-semibold', notice.failed ? 'text-error' : 'text-muted-foreground')} role="status">
      {notice.text}
      {notice.link && (
        <>
          {' '}
          <Link to={notice.link.to} className="font-bold text-accent no-underline">{notice.link.label}</Link>
        </>
      )}
    </p>
  );
}

/** A booking's details, read in the member's own zone — the same lines as the review step of a booking. */
function BookingDetails({ preview }: { preview: BookingProposalPreview }) {
  const { t, language } = useLanguage();
  const zone = viewerTimeZone();
  const when = formatBookingWhen(
    { startsAt: preview.startsAt, endsAt: preview.endsAt, timeZone: preview.timeZone, customerTimeZone: zone, zoneAssumed: false },
    'customer',
    zone,
    localeTag(language),
    t,
  );
  return (
    <div className="space-y-3">
      <BookingReviewRows
        title={preview.serviceTitle}
        specialist={preview.businessName}
        mode={preview.mode}
        when={when}
        minutes={preview.minutes}
        price={preview.price}
        currency={preview.currency}
        confirmation={preview.confirmation}
        customerZone={zone}
      />
      {preview.note && <p className="ui-row-desc break-words">{`“${preview.note}”`}</p>}
      <p className="text-xs font-semibold leading-5 text-muted-foreground">
        {t('panfiloBookingWhere')}{' '}
        <Link to={RESERVATIONS_PATH} className="font-bold text-accent no-underline">{t('myReservations')}</Link>
      </p>
    </div>
  );
}

/**
 * The tools whose card is what the server read — a booking, a request for quotes, a quote's terms, an
 * adjustment — and always comes with it. Without it the member would agree to a price, a time or a list
 * of specialists they never saw: such a card is refreshed, never confirmed.
 */
const READ_BY_THE_SERVER: ReadonlySet<string> = new Set(['book_service', 'request_specialist_quotes', 'accept_specialist_quote', 'ask_quote_adjustment']);

/** The words of a card by what it proposes: its heading, what its button does, and the line that says nothing happens before that button. */
function cardCopy(proposal: ProposalCard, t: Translate, locale: string): { title: string; desc: string; confirm: string; dismiss: string } {
  const preview = proposal.preview;
  switch (preview?.kind) {
    case 'booking':
      return { title: t('panfiloBookingTitle'), desc: t('panfiloBookingDesc'), confirm: t('confirm'), dismiss: t('relocProposalDismiss') };
    case 'quote_request': {
      const n = preview.recipients.length;
      return {
        title: t('panfiloQuoteRequestTitle'),
        desc: t('panfiloQuoteRequestDesc'),
        confirm: fillCopy(t(n === 1 ? 'panfiloQuoteRequestSendOne' : 'panfiloQuoteRequestSend'), { n: String(n) }),
        dismiss: t('panfiloQuoteRequestNotNow'),
      };
    }
    case 'quote_accept':
      return {
        title: t('panfiloQuoteAcceptTitle'),
        desc: t('panfiloQuoteAcceptDesc'),
        confirm: fillCopy(t('panfiloQuoteAcceptButton'), { price: formatServicePrice(preview.price, preview.currency, locale, t('serviceFree')) }),
        dismiss: t('relocProposalDismiss'),
      };
    case 'quote_adjust':
      return { title: t('panfiloQuoteAdjustTitle'), desc: t('panfiloQuoteAdjustDesc'), confirm: t('panfiloQuoteAdjustButton'), dismiss: t('relocProposalDismiss') };
    default:
      if (proposal.tool === 'withdraw_quote_request') {
        return { title: t('panfiloWithdrawTitle'), desc: t('panfiloWithdrawDesc'), confirm: t('panfiloWithdrawButton'), dismiss: t('relocProposalDismiss') };
      }
      return { title: t('relocProposalTitle'), desc: t('relocProposalDesc'), confirm: t('confirm'), dismiss: t('relocProposalDismiss') };
  }
}

/** The card's body: what the server read, drawn by its kind, or the summary and the fields the arguments write. */
function CardDetails({ proposal, busy, onReprepare }: {
  proposal: ProposalCard;
  busy: boolean;
  onReprepare: (proposal: ProposalCard, args?: Record<string, unknown>) => void;
}) {
  const { t, language } = useLanguage();
  const preview = proposal.preview;
  switch (preview?.kind) {
    case 'booking':
      return <BookingDetails preview={preview} />;
    case 'quote_request':
      return (
        <QuoteRequestDetails
          preview={preview}
          busy={busy}
          onChooseRecipients={(ids) => onReprepare(proposal, { ...proposal.args, specialist_ids: ids })}
        />
      );
    case 'quote_accept':
      return <QuoteAcceptDetails preview={preview} />;
    case 'quote_adjust':
      return <QuoteAdjustDetails preview={preview} />;
    default:
      return (
        <>
          <p className="text-sm font-bold leading-6 text-foreground">{proposal.summary}</p>
          <ReviewRows rows={proposalFields(proposal.tool, proposal.args, t, language)} />
        </>
      );
  }
}

/** How often the cards check their tokens against the clock: a token lives ten minutes, so half a minute is plenty. */
const STALE_CHECK_MS = 30_000;

export function AssistantProposalCards({ proposals, applying, onApply, onDismiss, onReprepare }: {
  proposals: ProposalCard[];
  applying: string | null;
  onApply: (proposal: ProposalCard) => void;
  onDismiss: (token: string) => void;
  /** Asks the server for the card again: past its token's life, or (the request card) for another set of specialists. */
  onReprepare: (proposal: ProposalCard, args?: Record<string, unknown>) => void;
}) {
  const { t, language } = useLanguage();
  // A card the member comes back to after the token expired offers "Atualizar" instead of a button
  // that can only fail: the clock is read every half minute, once at mount, and again when the
  // proposal list changes (an already-expired card must not wait for the next tick).
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), STALE_CHECK_MS);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    setNow(Date.now());
  }, [proposals]);
  if (proposals.length === 0) return null;
  const locale = localeTag(language);
  return (
    <>
      {proposals.map((proposal) => {
        const copy = cardCopy(proposal, t, locale);
        const stale = proposal.expiresAt > 0 && proposal.expiresAt <= now;
        // Details that did not arrive whole (an older page, a damaged answer) are never confirmed blind.
        const unreadable = READ_BY_THE_SERVER.has(proposal.tool) && !proposal.preview;
        const refresh = stale || unreadable;
        return (
          <div
            key={proposal.token}
            role="group"
            aria-label={copy.title}
            className="mx-auto w-full max-w-3xl space-y-3 rounded-xl border border-accent bg-surface p-4"
          >
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{copy.title}</p>
            <CardDetails proposal={proposal} busy={applying !== null} onReprepare={onReprepare} />
            {unreadable
              ? <FormError message={t('panfiloCardUnreadable')} />
              : <p className="text-xs font-medium leading-5 text-muted-foreground">{stale ? t('relocProposalExpired') : copy.desc}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                className="ui-pill ui-pill--primary ui-pill--keep-label flex-1"
                disabled={applying !== null}
                onClick={() => (refresh ? onReprepare(proposal) : onApply(proposal))}
              >
                {applying === proposal.token ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}
                {refresh ? t('refresh') : copy.confirm}
              </button>
              <button
                type="button"
                className="ui-pill ui-pill--keep-label flex-1"
                disabled={applying !== null}
                onClick={() => onDismiss(proposal.token)}
              >
                {copy.dismiss}
              </button>
            </div>
          </div>
        );
      })}
    </>
  );
}
