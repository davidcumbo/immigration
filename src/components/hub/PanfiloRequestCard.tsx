import React, { useState } from 'react';
import { useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { invalidateScheduling } from '../../lib/bookings';
import { fillCopy } from '../../lib/bookingTime';
import { localeTag } from '../../lib/i18n/language';
import { serverNow } from '../../lib/mentoring';
import { panfiloErrorKey, panfiloStateMoved } from '../../lib/panfiloHints';
import { rpcRefusal } from '../../lib/rpcFallback';
import {
  PANFILO_MODE_LABEL_KEYS, formatProposedTime, keepPanfiloQuote, openPanfiloRequest,
  type PanfiloInboxItem, type PanfiloInboxPage, type PanfiloInboxQuote, type PanfiloInboxView, type PanfiloOpenedRequest,
  type PanfiloRecipientStatus,
} from '../../lib/panfiloHub';
import { queryKeys } from '../../lib/queryKeys';
import { formatServicePrice, formatSession, formatTurnaround } from '../../lib/serviceCatalog';
import { ReviewRows } from '../booking/BookingReviewRows';
import { requestFactRows } from '../panfilo/requestFacts';
import { formatDate } from '../relocation/format';
import { FormError } from './FormError';
import { HubButton, StatusBadge } from './HubPrimitives';
import { PanfiloDeclineDialog } from './PanfiloDeclineDialog';
import { PanfiloReportDialog } from './PanfiloReportDialog';
import { QuoteComposer } from './QuoteComposer';

/**
 * One Panfilo.ai request in the specialist's inbox. It says who wrote it (Panfilo.ai, an AI, for a
 * member who approved the text), shows the member only as a pseudonym, the case as structured facts
 * and — once the specialist opens it, which marks it seen — the title and the brief as plain text:
 * never HTML, never a link, whatever the text holds. The deadline is the server's. What can be done
 * depends on the status the server sent: answer, decline or report a new request; revise, keep or
 * decline after an adjustment; read the quote once answered; nothing once closed. A refusal is red;
 * a status is grey information.
 */

/**
 * What "Manter" was refused for, said for this card: the composer's sentences for the same hints point
 * at a time or a validity to pick, and the card has neither — the way out is "Enviar nova proposta".
 */
const KEEP_REFUSAL_KEYS: Readonly<Record<string, string>> = {
  panfilo_times_invalid: 'panfiloKeepNoTime',
  panfilo_validity_invalid: 'panfiloKeepExpiring',
  booking_mode_invalid: 'panfiloKeepVideoClosed',
};

/** A request for video only, with video closed, takes no new proposal either: the way out is "Recusar". */
function keepRefusalKey(error: unknown, modeWanted: PanfiloInboxItem['modeWanted']): string {
  const hint = rpcRefusal(error)?.hint ?? '';
  if (hint === 'booking_mode_invalid' && modeWanted === 'video') return 'panfiloKeepVideoOnly';
  return KEEP_REFUSAL_KEYS[hint] ?? panfiloErrorKey(error);
}

const STATUS_KEYS: Readonly<Record<PanfiloRecipientStatus, string>> = {
  sent: 'panfiloRequestStatusSent',
  seen: 'panfiloRequestStatusSeen',
  quoted: 'panfiloRequestStatusQuoted',
  adjustment_requested: 'panfiloRequestStatusAdjustment',
  declined: 'panfiloRequestStatusDeclined',
  expired: 'panfiloRequestStatusExpired',
  withdrawn: 'panfiloRequestStatusWithdrawn',
  accepted: 'panfiloRequestStatusAccepted',
  not_chosen: 'panfiloRequestStatusNotChosen',
};

type Dialog = 'quote' | 'decline' | 'report';

/** The request's language in the reader's; the code itself when the runtime cannot name it. */
function languageName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** What is left until the deadline, in whole hours once an hour or more remains. */
function timeLeft(dueIso: string, now: number, locale: string): string {
  const minutes = Math.max(0, Math.round((Date.parse(dueIso) - now) / 60_000));
  return formatSession(minutes >= 60 ? minutes - (minutes % 60) : minutes, locale);
}

/** The quote's terms, line by line, as the composer named them. */
function quoteRows(quote: PanfiloInboxQuote, t: (key: string) => string, locale: string, language: string): Array<[string, string]> {
  const turnaround = formatTurnaround(quote.turnaroundValue, quote.turnaroundUnit, t);
  return [
    [t('serviceValue'), formatServicePrice(quote.price, quote.currency, locale, t('serviceFree'))],
    ...(quote.price > 0 ? [[t('panfiloQuoteIncludesTaxes'), t(quote.priceIncludesTaxes ? 'yes' : 'no')] as [string, string]] : []),
    [t('serviceSessionLength'), formatSession(quote.durationMinutes, locale)],
    [t('panfiloQuoteMode'), t(PANFILO_MODE_LABEL_KEYS[quote.mode])],
    [t('panfiloQuoteTimes'), quote.proposedTimes.map((instant) => formatProposedTime(instant, quote.timeZone, locale)).join(' · ')],
    [t('panfiloQuoteValidity'), formatDate(quote.validUntil, language, true)],
    [t('panfiloQuoteMayBook'), t(quote.panfiloMayBook ? 'yes' : 'no')],
    ...(turnaround ? [[t('serviceTurnaround'), turnaround] as [string, string]] : []),
  ];
}

export function PanfiloRequestCard({ item, view }: {
  item: PanfiloInboxItem;
  /** The inbox view the item was listed in: where the opened request is written back. */
  view: PanfiloInboxView;
}) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const viewerId = user?.id ?? '';
  const locale = localeTag(language);
  // The brief, once the request was opened here or before (an opened item carries it); undefined until then.
  const [brief, setBrief] = useState<string | null | undefined>(item.brief);
  // Beside a translation into the reader's language, the member's own words, on demand.
  const [briefOriginal, setBriefOriginal] = useState<string | null | undefined>(item.briefOriginal);
  const [showOriginal, setShowOriginal] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);

  const open = useMutation({
    mutationFn: () => openPanfiloRequest(item.recipientId),
    onMutate: () => setRefusal(null),
    onSuccess: (opened: PanfiloOpenedRequest) => {
      setBrief(opened.brief);
      setBriefOriginal(opened.briefOriginal);
      // The list now holds what the server answered (seen, and the brief), without a refetch.
      queryClient.setQueryData<InfiniteData<PanfiloInboxPage, string | null>>(
        queryKeys.bookings.panfiloInbox(viewerId, view),
        (current) => current && {
          ...current,
          pages: current.pages.map((page) => ({
            ...page,
            items: page.items.map((entry) => (entry.recipientId === opened.recipientId ? opened : entry)),
          })),
        },
      );
    },
    onError: (error) => setRefusal(panfiloErrorKey(error)),
  });

  const keep = useMutation({
    mutationFn: () => keepPanfiloQuote(item.recipientId),
    onMutate: () => setRefusal(null),
    onSuccess: () => {
      void invalidateScheduling(queryClient, viewerId);
      addToast(t('panfiloQuoteKept'), 'success');
    },
    onError: (error) => {
      // The request moved (the round lapsed, the request closed): re-read, the card leaves this list, so
      // the reason goes where it outlives the card.
      if (panfiloStateMoved(error)) {
        addToast(t(panfiloErrorKey(error)), 'error');
        void invalidateScheduling(queryClient, viewerId);
        return;
      }
      // Kept, the round would close on what the member cannot accept: the way out is a new proposal.
      setRefusal(keepRefusalKey(error, item.modeWanted));
    },
  });

  const waiting = item.status === 'sent' || item.status === 'seen';
  const adjusting = item.status === 'adjustment_requested';
  const quoted = item.quote !== null && (item.status === 'quoted' || adjusting || item.status === 'accepted');
  const busy = open.isPending || keep.isPending;
  // The same words the member read on the card, plus the language the member wrote in.
  const facts = requestFactRows(
    { caseType: item.caseType, helpKind: item.helpKind, country: item.countryCode, mode: item.modeWanted, window: item.timeWindow },
    t,
    language,
  );
  facts.splice(3, 0, [t('panfiloRequestLanguage'), languageName(item.language, locale)]);
  const adjustment = item.adj;
  const adjustmentRows: Array<[string, string]> = adjustment ? [
    ...(adjustment.targetPrice !== null
      ? [[t('panfiloRequestAdjustPrice'), formatServicePrice(adjustment.targetPrice, item.quote?.currency ?? null, locale, t('serviceFree'))] as [string, string]]
      : []),
    ...(adjustment.targetMinutes !== null ? [[t('panfiloRequestAdjustMinutes'), formatSession(adjustment.targetMinutes, locale)] as [string, string]] : []),
    ...(adjustment.otherTimes ? [[t('panfiloRequestAdjustOtherTimes'), t('yes')] as [string, string]] : []),
  ] : [];

  return (
    <article className="ui-card ui-card--padded space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="ui-row-title">{fillCopy(t('panfiloRequestMemberRef'), { ref: item.requestRef })}</p>
        <StatusBadge label={t(STATUS_KEYS[item.status])} />
      </div>
      <p className="ui-card-hint">{t('panfiloRequestAiNotice')}</p>
      {item.title !== null && <p className="break-words text-sm font-semibold">{showOriginal ? item.titleOriginal : item.title}</p>}
      {/* Panfilo.ai wrote it in the reader's language: says so, and shows the member's own words on demand. */}
      {item.translatedFrom !== null && item.title !== null && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="ui-row-desc">{fillCopy(t('panfiloRequestTranslated'), { language: languageName(item.translatedFrom, locale) })}</p>
          <button type="button" className="ui-chip ui-chip--sm" aria-pressed={showOriginal} onClick={() => setShowOriginal((value) => !value)}>
            {t(showOriginal ? 'panfiloRequestShowTranslation' : 'panfiloRequestShowOriginal')}
          </button>
        </div>
      )}

      <ReviewRows rows={facts} />
      {item.comparison && <p className="ui-row-desc">{t('panfiloRequestComparison')}</p>}
      {item.sensitive && <p className="ui-row-desc">{t('panfiloRequestSensitive')}</p>}
      {item.caseType === 'document_review' && <p className="ui-row-desc">{t('panfiloRequestDocumentNotShared')}</p>}

      {/* The member's words, as text: whatever they hold is shown, never rendered or linked. */}
      {brief === undefined ? (
        item.title !== null && (
          <HubButton disabled={busy} onClick={() => open.mutate()}>{t('panfiloRequestShow')}</HubButton>
        )
      ) : (
        brief !== null && <p className="whitespace-pre-line break-words text-sm">{showOriginal && briefOriginal ? briefOriginal : brief}</p>
      )}

      {/* The deadline only while an answer is due: a proposal already sent keeps no clock running. */}
      {(waiting || adjusting) && (
        <p className="ui-row-desc">
          {fillCopy(t('panfiloRequestAnswerBy'), { date: formatDate(item.answerDueAt, language, true) })}
          {' · '}
          {fillCopy(t('panfiloRequestTimeLeft'), { time: timeLeft(item.answerDueAt, serverNow(), locale) })}
        </p>
      )}

      {adjusting && adjustment && (
        <section className="ui-card ui-card--padded space-y-2">
          <p className="ui-row-title">{t('panfiloRequestAdjustAsked')}</p>
          <ReviewRows rows={adjustmentRows} />
          <p className="ui-row-desc">{fillCopy(t('panfiloRequestAdjustDeadline'), { date: formatDate(item.answerDueAt, language, true) })}</p>
        </section>
      )}

      {quoted && item.quote && (
        <section className="space-y-2">
          <ReviewRows rows={quoteRows(item.quote, t, locale, language)} />
          {item.quote.note !== null && (
            <p className="ui-row-desc">{t('panfiloQuoteNote')}</p>
          )}
          {item.quote.note !== null && <p className="whitespace-pre-line break-words text-sm">{item.quote.note}</p>}
          {item.status === 'quoted' && <p className="ui-card-hint">{t('panfiloQuoteFrozen')}</p>}
        </section>
      )}

      {(waiting || adjusting) && (
        <div className="flex flex-wrap gap-2">
          <HubButton variant="primary" disabled={busy} onClick={() => setDialog('quote')}>
            {t(adjusting ? 'panfiloQuoteSendRevised' : 'panfiloRequestAnswer')}
          </HubButton>
          {adjusting && (
            <HubButton disabled={busy} onClick={() => keep.mutate()}>{t('panfiloQuoteKeep')}</HubButton>
          )}
          <HubButton disabled={busy} onClick={() => setDialog('decline')}>{t('panfiloRequestDecline')}</HubButton>
          <HubButton disabled={busy} onClick={() => setDialog('report')}>{t('panfiloRequestReport')}</HubButton>
        </div>
      )}

      <FormError message={refusal ? t(refusal) : null} />

      {dialog === 'quote' && <QuoteComposer item={item} onClose={() => setDialog(null)} />}
      {dialog === 'decline' && <PanfiloDeclineDialog recipientId={item.recipientId} onClose={() => setDialog(null)} />}
      {dialog === 'report' && <PanfiloReportDialog recipientId={item.recipientId} onClose={() => setDialog(null)} />}
    </article>
  );
}
