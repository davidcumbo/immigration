import { useLanguage } from '../../lib/LanguageContext';
import { fillCopy } from '../../lib/bookingTime';
import type { QuoteRequestProposalPreview, QuoteRequestRecipientPreview } from '../../lib/relocationClient';
import { VerifiedBadge } from '../VerifiedBadge';
import { ReviewRows } from '../booking/BookingReviewRows';
import { UiSegmented } from '../ui/Surface';
import { REASON_KEYS, requestFactRows } from './requestFacts';

/** How many specialists the request goes to: the most qualified one alone, or up to three to compare. */
type Reach = 'one' | 'three';

/**
 * The specialists the request would go to for each reach, each once: the one the server ranks first of
 * all, or the recipients the card holds and then the ranked alternatives, three at most.
 */
export function recipientsFor(preview: QuoteRequestProposalPreview, reach: Reach): QuoteRequestRecipientPreview[] {
  const candidates = [...preview.recipients, ...preview.alternatives].filter((entry, index, all) => all.findIndex((other) => other.id === entry.id) === index);
  return reach === 'one' ? candidates.filter((entry) => entry.id === preview.mostQualifiedId) : candidates.slice(0, 3);
}

/**
 * The request for quotes Panfilo.ai asks the member to send (Modo PANFILO.ai): who receives it, with
 * the reasons each was ranked, the exact text — as plain text, never markup — the facts, and what the
 * specialists are asked for. Nothing leaves before the member presses Send on the card; the 1-or-3
 * choice re-prepares the card on the server (POST /api/ai/tools/run) without a model turn, and the new
 * card takes this one's place because a chat holds one request card at a time.
 */
export function QuoteRequestDetails({ preview, busy, onChooseRecipients }: {
  preview: QuoteRequestProposalPreview;
  busy: boolean;
  onChooseRecipients: (ids: string[]) => void;
}) {
  const { t, language } = useLanguage();
  const widest = recipientsFor(preview, 'three');
  // The option checked is the card's real state: the most qualified alone, or all N. Someone else alone,
  // or two of three, is neither.
  const reach: Reach | null = preview.recipients.length === 1 && preview.recipients[0].id === preview.mostQualifiedId ? 'one'
    : preview.recipients.length >= widest.length ? 'three' : null;
  const choose = (next: Reach) => {
    const current = new Set(preview.recipients.map((recipient) => recipient.id));
    const ids = recipientsFor(preview, next).map((recipient) => recipient.id);
    // Prepared again for another set of specialists only: the set the card holds asks the server for nothing.
    if (ids.length === current.size && ids.every((id) => current.has(id))) return;
    onChooseRecipients(ids);
  };

  return (
    <div className="space-y-3">
      <div>
        <p className="ui-row-desc">{t('panfiloQuoteRequestRecipients')}</p>
        <ul className="mt-1 space-y-2">
          {preview.recipients.map((recipient) => (
            <li key={recipient.id} className="flex flex-wrap items-center gap-2 text-sm">
              {/* A page whose name held only a way to reach it arrives unnamed: it is "a specialist". */}
              <span className="font-semibold text-foreground">{recipient.name ?? t('specialist')}</span>
              {recipient.verified && <VerifiedBadge label={t('verified')} />}
              {recipient.reasons.map((reason) => (
                <span key={reason} className="ui-chip ui-chip--sm">{t(REASON_KEYS[reason])}</span>
              ))}
            </li>
          ))}
        </ul>
      </div>

      {widest.length >= 2 && (
        <UiSegmented
          semantics="radiogroup"
          label={t('panfiloQuoteRequestRecipients')}
          options={['one', 'three'] as const}
          value={reach}
          onChange={choose}
          renderLabel={(option) => (option === 'one'
            ? t('panfiloQuoteRequestOne')
            : fillCopy(t('panfiloQuoteRequestThree'), { n: String(widest.length) }))}
          className={busy ? 'pointer-events-none opacity-50' : undefined}
        />
      )}

      <div>
        <p className="ui-row-desc">{t('panfiloQuoteRequestBrief')}</p>
        <p className="mt-1 text-sm font-bold leading-6 text-foreground">{preview.title}</p>
        {/* The member's words exactly as they will be sent: text, never HTML, never a link. */}
        <blockquote className="mt-1 whitespace-pre-line break-words border-l-2 border-border pl-3 text-sm leading-6 text-foreground">{preview.brief}</blockquote>
      </div>

      <ReviewRows rows={requestFactRows(preview, t, language)} />

      <ul className="ui-row-desc list-disc space-y-1 pl-5">
        <li>{t('panfiloQuoteRequestAsks')}</li>
        <li>{t('panfiloQuoteRequestAnonymous')}</li>
        <li>{fillCopy(t('panfiloQuoteRequestAnswerHours'), { hours: String(preview.answerHours) })}</li>
        <li>{t('panfiloQuoteRequestNoCommitment')}</li>
      </ul>

      {preview.sensitive && (
        <p role="note" className="text-xs font-semibold leading-5 text-foreground">{t('panfiloQuoteRequestSensitive')}</p>
      )}
    </div>
  );
}
