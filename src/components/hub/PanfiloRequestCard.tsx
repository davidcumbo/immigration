import { useId, useState } from 'react';
import { useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { ChevronDown, Clock, FileText, ShieldAlert, Users } from 'lucide-react';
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
import { cn } from '../../lib/utils';
import { formatServicePrice, formatSession, formatTurnaround } from '../../lib/serviceCatalog';
import { DashAvatar } from '../../dashboard/DashKit';
import '../../dashboard/hub-panfilo.css';
import { CASE_TYPE_KEYS, requestFactRows } from '../panfilo/requestFacts';
import { formatDate } from '../relocation/format';
import { FormError } from './FormError';
import { PanfiloDeclineDialog } from './PanfiloDeclineDialog';
import { PanfiloReportDialog } from './PanfiloReportDialog';
import { QuoteComposer } from './QuoteComposer';

/**
 * One Panfilo.ai request in the specialist's inbox, as a row of the inbox's list: the member's
 * pseudonym, what the request is about, the deadline (or when it last moved) and the status — orange
 * while an answer is due, green once a proposal stands, grey once closed. The whole row is the
 * control that opens it in place (`aria-expanded`), and the opened row shows everything the request
 * holds. It says who wrote it (Panfilo.ai, an AI, for a member who approved the text), shows the
 * member only as a pseudonym, the case as structured facts and — once the specialist opens the
 * request, which marks it seen — the title and the brief as plain text: never HTML, never a link,
 * whatever the text holds. The deadline is the server's. What can be done depends on the status the
 * server sent: answer, decline or report a new request; revise, keep or decline after an adjustment;
 * read the quote once answered; nothing once closed. A refusal is red.
 *
 * Collapsing a row only hides it: everything the specialist did in it (the brief opened, the
 * translation toggle, a dialog, a refusal) lives in this component, which stays mounted, and the
 * opened part is drawn the first time the row opens and kept after.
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

/** The status chip's colour: what needs an answer, what stands, what is closed. */
const STATUS_CHIPS: Readonly<Record<PanfiloRecipientStatus, string>> = {
  sent: 'dash-chip--accent',
  seen: 'dash-chip--accent',
  adjustment_requested: 'dash-chip--accent',
  quoted: 'dash-chip--good',
  accepted: 'dash-chip--good',
  declined: '',
  expired: '',
  withdrawn: '',
  not_chosen: '',
};

type Dialog = 'quote' | 'decline' | 'report';

/** One labelled figure of the request, the quote or the adjustment; `wide` takes the row, `lead` is the main one. */
interface Fact {
  label: string;
  value: string;
  wide?: boolean;
  lead?: boolean;
}

/** The request's language in the reader's; the code itself when the runtime cannot name it. */
function languageName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/**
 * The member's mark on the row: DashAvatar draws the first letter of each word it is given, so the
 * pseudonym's first two characters go in as two words ("P-7KQ2AB" → "7 K" → "7K"). The member's
 * name is never sent, only this pseudonym.
 */
function pseudonymMark(ref: string): string {
  return ref.replace(/^P-/, '').slice(0, 2).split('').join(' ');
}

/** What is left until the deadline, in whole hours once an hour or more remains. */
function timeLeft(dueIso: string, now: number, locale: string): string {
  const minutes = Math.max(0, Math.round((Date.parse(dueIso) - now) / 60_000));
  return formatSession(minutes >= 60 ? minutes - (minutes % 60) : minutes, locale);
}

/** The quote's terms, line by line, as the composer named them. */
function quoteFacts(quote: PanfiloInboxQuote, t: (key: string) => string, locale: string, language: string): Fact[] {
  const turnaround = formatTurnaround(quote.turnaroundValue, quote.turnaroundUnit, t);
  return [
    { label: t('serviceValue'), value: formatServicePrice(quote.price, quote.currency, locale, t('serviceFree')), lead: true },
    ...(quote.price > 0 ? [{ label: t('panfiloQuoteIncludesTaxes'), value: t(quote.priceIncludesTaxes ? 'yes' : 'no') }] : []),
    { label: t('serviceSessionLength'), value: formatSession(quote.durationMinutes, locale) },
    { label: t('panfiloQuoteMode'), value: t(PANFILO_MODE_LABEL_KEYS[quote.mode]) },
    { label: t('panfiloQuoteTimes'), value: quote.proposedTimes.map((instant) => formatProposedTime(instant, quote.timeZone, locale)).join(' · '), wide: true },
    { label: t('panfiloQuoteValidity'), value: formatDate(quote.validUntil, language, true) },
    { label: t('panfiloQuoteMayBook'), value: t(quote.panfiloMayBook ? 'yes' : 'no') },
    ...(turnaround ? [{ label: t('serviceTurnaround'), value: turnaround }] : []),
  ];
}

/** Labelled figures as tiles that wrap with the room there is: two to a row on a phone, three in the panel's column. */
function Facts({ rows }: { rows: ReadonlyArray<Fact> }) {
  if (rows.length === 0) return null;
  return (
    <dl className="hubd-facts">
      {rows.map(({ label, value, wide, lead }) => (
        <div key={label} className={cn('hubd-fact', wide && 'hubd-fact--wide', lead && 'hubd-fact--lead')}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function PanfiloRequestCard({ item, view, index = 0 }: {
  item: PanfiloInboxItem;
  /** The inbox view the item was listed in: where the opened request is written back. */
  view: PanfiloInboxView;
  /** The row's place in the page's entrance. */
  index?: number;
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
  // Closed until the specialist taps the row; the opened part is drawn the first time and then only hidden.
  const [expanded, setExpanded] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const rowId = useId();
  const panelId = `${rowId}-panel`;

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
  const facts: Fact[] = requestFactRows(
    { caseType: item.caseType, helpKind: item.helpKind, country: item.countryCode, mode: item.modeWanted, window: item.timeWindow },
    t,
    language,
  ).map(([label, value]) => ({ label, value }));
  facts.splice(3, 0, { label: t('panfiloRequestLanguage'), value: languageName(item.language, locale) });
  const adjustment = item.adj;
  const adjustmentFacts: Fact[] = adjustment ? [
    ...(adjustment.targetPrice !== null
      ? [{ label: t('panfiloRequestAdjustPrice'), value: formatServicePrice(adjustment.targetPrice, item.quote?.currency ?? null, locale, t('serviceFree')) }]
      : []),
    ...(adjustment.targetMinutes !== null ? [{ label: t('panfiloRequestAdjustMinutes'), value: formatSession(adjustment.targetMinutes, locale) }] : []),
    ...(adjustment.otherTimes ? [{ label: t('panfiloRequestAdjustOtherTimes'), value: t('yes') }] : []),
  ] : [];
  // The row's lines: what it is about (the kind of case, then the member's subject) and, below it, the
  // deadline while an answer is due — a proposal already sent keeps no clock running — else the day it last moved.
  const answerDue = waiting || adjusting;
  const about = [t(CASE_TYPE_KEYS[item.caseType]), item.title].filter((part): part is string => part !== null).join(' · ');
  const toggle = () => {
    setDrawn(true);
    setExpanded((value) => !value);
  };

  return (
    <div className="hubd-request dash-enter" style={{ animationDelay: `${index * 60}ms` }}>
      <button type="button" id={rowId} className="dash-row hubd-request-head" aria-expanded={expanded} aria-controls={panelId} onClick={toggle}>
        <span className="hubd-request-mark"><DashAvatar name={pseudonymMark(item.requestRef)} /></span>
        <span className="dash-row-main">
          <span className="dash-row-title hubd-wrap">{fillCopy(t('panfiloRequestMemberRef'), { ref: item.requestRef })}</span>
          <span className="dash-row-desc hubd-wrap hubd-about">{about}</span>
          <span className={cn('dash-row-desc hubd-wrap hubd-when', answerDue && 'hubd-when--due')}>
            {answerDue && <Clock size={12} aria-hidden="true" />}
            <span>
              {answerDue
                ? <>
                  {fillCopy(t('panfiloRequestAnswerBy'), { date: formatDate(item.answerDueAt, language, true) })}
                  {' · '}
                  {fillCopy(t('panfiloRequestTimeLeft'), { time: timeLeft(item.answerDueAt, serverNow(), locale) })}
                </>
                : formatDate(item.closedAt ?? item.answeredAt ?? item.createdAt, language)}
            </span>
          </span>
        </span>
        <span className={cn('dash-chip hubd-request-chip', STATUS_CHIPS[item.status])}>{t(STATUS_KEYS[item.status])}</span>
        <ChevronDown className="hubd-chevron" size={16} aria-hidden="true" />
      </button>

      <div id={panelId} className="hubd-request-body" hidden={!expanded}>
        {drawn && (
          <>
            <p className="dash-card-desc">{t('panfiloRequestAiNotice')}</p>
            {item.title !== null && <p className="hubd-req-title">{showOriginal ? item.titleOriginal : item.title}</p>}
            {/* Panfilo.ai wrote it in the reader's language: says so, and shows the member's own words on demand. */}
            {item.translatedFrom !== null && item.title !== null && (
              <div className="hubd-translated">
                <p className="dash-card-desc">{fillCopy(t('panfiloRequestTranslated'), { language: languageName(item.translatedFrom, locale) })}</p>
                <button type="button" className="dash-btn" aria-pressed={showOriginal} onClick={() => setShowOriginal((value) => !value)}>
                  {t(showOriginal ? 'panfiloRequestShowTranslation' : 'panfiloRequestShowOriginal')}
                </button>
              </div>
            )}

            <Facts rows={facts} />
            {item.comparison && <p className="hubd-note"><Users size={14} aria-hidden="true" />{t('panfiloRequestComparison')}</p>}
            {item.sensitive && <p className="hubd-note hubd-note--attention"><ShieldAlert size={14} aria-hidden="true" />{t('panfiloRequestSensitive')}</p>}
            {item.caseType === 'document_review' && <p className="hubd-note"><FileText size={14} aria-hidden="true" />{t('panfiloRequestDocumentNotShared')}</p>}

            {/* The member's words, as text: whatever they hold is shown, never rendered or linked. */}
            {brief === undefined ? (
              item.title !== null && (
                <div className="dash-actions">
                  <button type="button" className="dash-btn" disabled={busy} onClick={() => open.mutate()}>{t('panfiloRequestShow')}</button>
                </div>
              )
            ) : (
              brief !== null && <p className="hubd-brief">{showOriginal && briefOriginal ? briefOriginal : brief}</p>
            )}

            {adjusting && adjustment && (
              <section className="hubd-adjust">
                <p className="hubd-label">{t('panfiloRequestAdjustAsked')}</p>
                <Facts rows={adjustmentFacts} />
                <p className="hubd-note">{fillCopy(t('panfiloRequestAdjustDeadline'), { date: formatDate(item.answerDueAt, language, true) })}</p>
              </section>
            )}

            {quoted && item.quote && (
              <section className="hubd-quote">
                <p className="hubd-label">{t('panfiloQuoteTitle')}</p>
                <Facts rows={quoteFacts(item.quote, t, locale, language)} />
                {item.quote.note !== null && (
                  <p className="hubd-label">{t('panfiloQuoteNote')}</p>
                )}
                {item.quote.note !== null && <p className="hubd-brief">{item.quote.note}</p>}
                {item.status === 'quoted' && <p className="hubd-note">{t('panfiloQuoteFrozen')}</p>}
              </section>
            )}

            {answerDue && (
              <div className="dash-actions">
                <button type="button" className="dash-btn dash-btn--ink" disabled={busy} onClick={() => setDialog('quote')}>
                  {t(adjusting ? 'panfiloQuoteSendRevised' : 'panfiloRequestAnswer')}
                </button>
                {adjusting && (
                  <button type="button" className="dash-btn" disabled={busy} onClick={() => keep.mutate()}>{t('panfiloQuoteKeep')}</button>
                )}
                <button type="button" className="dash-btn" disabled={busy} onClick={() => setDialog('decline')}>{t('panfiloRequestDecline')}</button>
                <button type="button" className="dash-btn" disabled={busy} onClick={() => setDialog('report')}>{t('panfiloRequestReport')}</button>
              </div>
            )}

            <FormError message={refusal ? t(refusal) : null} />
          </>
        )}
      </div>

      {dialog === 'quote' && <QuoteComposer item={item} onClose={() => setDialog(null)} />}
      {dialog === 'decline' && <PanfiloDeclineDialog recipientId={item.recipientId} onClose={() => setDialog(null)} />}
      {dialog === 'report' && <PanfiloReportDialog recipientId={item.recipientId} onClose={() => setDialog(null)} />}
    </div>
  );
}
