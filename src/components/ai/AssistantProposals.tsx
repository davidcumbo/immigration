import { useCallback, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import type { AssistantProposal } from '../../lib/aiAssistantClient';
import { invalidateScheduling } from '../../lib/bookings';
import { formatBookingWhen, viewerTimeZone } from '../../lib/bookingTime';
import { localeTag } from '../../lib/i18n/language';
import { makesNew, proposalRelation } from '../../lib/panfiloProposals';
import { cn } from '../../lib/utils';
import { RESERVATIONS_PATH } from '../../lib/panfiloPlatform';
import { runPanfiloTool, type BookingProposalPreview } from '../../lib/relocationClient';
import { BookingReviewRows, ReviewRows } from '../booking/BookingReviewRows';
import { proposalFields } from './proposalFields';

/**
 * The changes Panfilo.ai proposes in the Painel de Viagem chat. A write the model asks for (a task,
 * a milestone, a budget item, the relocation plan, a booking) is never made on its say-so: the
 * Worker mints a token for those exact arguments and the page shows a card. Nothing changes until the
 * member presses Confirm, which runs the same tool through the same executor with that token
 * (POST /api/ai/tools/run); Dismiss only forgets the card.
 *
 * A booking's card is the booking's own review (BookingReviewRows): the service, the specialist, the
 * time in the member's zone, the length, the price and how it is confirmed, plus where the member
 * will see it once it is made — the same page a booking from the specialist's page lands on.
 */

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

/** The booking a successful `book_service` answered with, when it is one. */
function bookedStatus(result: unknown): 'pending' | 'approved' | null {
  const booking = result && typeof result === 'object' ? (result as { booking?: unknown }).booking : null;
  const status = booking && typeof booking === 'object' ? (booking as { status?: unknown }).status : null;
  return status === 'pending' || status === 'approved' ? status : null;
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

  const apply = useCallback(async (proposal: ProposalCard) => {
    setApplying(proposal.token);
    applyingRef.current = proposal.token;
    setNotice(null);
    const { messageId } = proposal;
    let made = false;
    let expired = false;
    try {
      const outcome = await runPanfiloTool({ tool: proposal.tool, args: proposal.args, confirmToken: proposal.token, language }, userId);
      if (outcome.status === 'ok') {
        made = true;
        const booked = proposal.preview?.kind === 'booking' ? bookedStatus(outcome.result) : null;
        if (booked) {
          setNotice({
            text: booked === 'pending' ? `${t('bookingSentTitle')}. ${t('bookingNotifyLine')}` : `${t('bookingConfirmedTitle')}.`,
            link: { to: RESERVATIONS_PATH, label: t('bookingSeeMine') },
            messageId,
          });
          // The bookings page is up to date the moment the member opens it.
          if (userId) void invalidateScheduling(queryClient, userId);
        } else {
          setNotice({ text: t('relocProposalDone'), messageId });
        }
        remove(proposal.token);
        onApplied?.(proposal);
      } else if (outcome.status === 'refused' && outcome.code === 'confirmation_invalid') {
        expired = true;
        setNotice({ text: t('relocProposalExpired'), messageId, failed: true });
        remove(proposal.token);
      } else {
        setNotice({ text: 'message' in outcome ? outcome.message : t('relocToolError'), messageId, failed: true });
      }
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : t('relocToolError'), messageId, failed: true });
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

  return { proposals, applying, notice, add, apply, dismiss: remove, clear, clearNotice };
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

export function AssistantProposalCards({ proposals, applying, onApply, onDismiss }: {
  proposals: ProposalCard[];
  applying: string | null;
  onApply: (proposal: ProposalCard) => void;
  onDismiss: (token: string) => void;
}) {
  const { t, language } = useLanguage();
  if (proposals.length === 0) return null;
  return (
    <>
      {proposals.map((proposal) => {
        const title = proposal.preview?.kind === 'booking' ? t('panfiloBookingTitle') : t('relocProposalTitle');
        return (
          <div
            key={proposal.token}
            role="group"
            aria-label={title}
            className="mx-auto w-full max-w-3xl space-y-3 rounded-xl border border-accent bg-surface p-4"
          >
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{title}</p>
            {proposal.preview?.kind === 'booking'
              ? <BookingDetails preview={proposal.preview} />
              : (
                <>
                  <p className="text-sm font-bold leading-6 text-foreground">{proposal.summary}</p>
                  <ReviewRows rows={proposalFields(proposal.tool, proposal.args, t, language)} />
                </>
              )}
            <p className="text-xs font-medium leading-5 text-muted-foreground">{proposal.preview?.kind === 'booking' ? t('panfiloBookingDesc') : t('relocProposalDesc')}</p>
            <div className="flex gap-2">
              <button
                type="button"
                className="ui-pill ui-pill--primary ui-pill--keep-label flex-1"
                disabled={applying !== null}
                onClick={() => onApply(proposal)}
              >
                {applying === proposal.token ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}
                {t('confirm')}
              </button>
              <button
                type="button"
                className="ui-pill ui-pill--keep-label flex-1"
                disabled={applying !== null}
                onClick={() => onDismiss(proposal.token)}
              >
                {t('relocProposalDismiss')}
              </button>
            </div>
          </div>
        );
      })}
    </>
  );
}
