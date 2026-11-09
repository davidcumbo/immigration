import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Briefcase, Check, Megaphone, Package, X } from 'lucide-react';
import { safeExternalHref } from '../../lib/safeUrl';
import { adsCampaignEditUrl } from '../adsProduct/adsLink';
import { panfiloPost } from '../api';
import { useBusinessT } from '../i18n';
import type { PanfiloProposal } from './types';

/** What a confirmed card became (or why it did not). */
export type ProposalOutcome =
  | { state: 'saved'; link: string; external?: boolean }
  | { state: 'dismissed' }
  | { state: 'error'; message: string };

interface ToolOutcome {
  status: 'ok' | 'confirmation_required' | 'refused' | 'error';
  code?: string;
  message?: string;
  result?: { link?: unknown; id?: unknown; account_id?: unknown; surface?: unknown };
}

const DESCRIPTION_PREVIEW = 420;

type CardKind = 'save_job_draft' | 'save_product_draft' | 'save_campaign_draft';

function isCardKind(tool: string): tool is CardKind {
  return tool === 'save_job_draft' || tool === 'save_product_draft' || tool === 'save_campaign_draft';
}

/**
 * A change Panfilo.ai proposed — a job, a product or an Ads campaign kept as a DRAFT. Nothing
 * happened yet: the member reads what would be saved and decides. Confirm sends the card back with
 * its token; the Worker runs it only for this member, this organization and exactly these arguments.
 */
export function ProposalCard({ proposal, orgId, language, outcome, onOutcome }: {
  proposal: PanfiloProposal;
  orgId: string;
  language: string;
  outcome: ProposalOutcome | undefined;
  onOutcome(outcome: ProposalOutcome): void;
}) {
  const { t } = useBusinessT();
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  if (!isCardKind(proposal.tool)) return null;
  const args = proposal.args;
  const text = (key: string) => (typeof args[key] === 'string' ? args[key] as string : '');
  const expired = proposal.expiresAt > 0 && proposal.expiresAt < Date.now();

  async function confirm() {
    setBusy(true);
    try {
      const result = await panfiloPost<ToolOutcome>('tool', {
        org_id: orgId, tool: proposal.tool, args, confirmToken: proposal.token, language,
      });
      if (result?.status !== 'ok') {
        onOutcome({ state: 'error', message: t('panfilo.card.failed') });
        return;
      }
      if (proposal.tool === 'save_campaign_draft') {
        const id = typeof result.result?.id === 'string' ? result.result.id : null;
        const accountId = typeof result.result?.account_id === 'string' ? result.result.account_id : null;
        onOutcome(id && accountId
          ? { state: 'saved', link: adsCampaignEditUrl(accountId, id), external: true }
          : { state: 'error', message: t('panfilo.card.failed') });
        return;
      }
      const link = typeof result.result?.link === 'string' ? result.result.link : null;
      const ok = proposal.tool === 'save_job_draft'
        ? link?.startsWith('/jobs/')
        : link?.startsWith('/market/');
      onOutcome(ok && link ? { state: 'saved', link } : { state: 'error', message: t('panfilo.card.failed') });
    } catch (err) {
      onOutcome({ state: 'error', message: err instanceof Error ? err.message : t('panfilo.card.failed') });
    } finally {
      setBusy(false);
    }
  }

  const kindLabel = proposal.tool === 'save_job_draft'
    ? t('panfilo.card.jobDraft')
    : proposal.tool === 'save_product_draft'
      ? t('panfilo.card.productDraft')
      : t('panfilo.card.campaignDraft');
  const Icon = proposal.tool === 'save_job_draft' ? Briefcase : proposal.tool === 'save_product_draft' ? Package : Megaphone;
  const title = proposal.tool === 'save_product_draft' ? text('name') : text('name') || text('title');
  const note = proposal.tool === 'save_job_draft'
    ? t('panfilo.card.note')
    : proposal.tool === 'save_product_draft'
      ? t('panfilo.card.productNote')
      : t('panfilo.card.campaignNote');

  const description = text('description');
  const salary = proposal.tool === 'save_job_draft' && (typeof args.salary_min === 'number' || typeof args.salary_max === 'number')
    ? `${[args.salary_min, args.salary_max].filter((n) => typeof n === 'number').join(' – ')} ${text('salary_currency')} · ${t(`panfilo.card.period.${text('salary_period') || 'MONTH'}`)}`
    : null;

  return (
    <section className="mt-4 rounded-2xl border border-biz-border bg-biz-surface p-4" aria-label={proposal.summary} data-testid="panfilo-proposal">
      <header className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-biz-surface-2 text-biz-accent-text">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="min-w-0">
          <span className="block text-xs font-semibold uppercase tracking-wide text-biz-muted">{kindLabel}</span>
          <span className="block font-bold text-biz-text">{title}</span>
          {proposal.tool === 'save_job_draft' && (
            <span className="block text-sm text-biz-muted">
              {[t(`talent.type.${text('employment_type')}`), t(`talent.workplace.${text('workplace')}`), [text('city'), text('country_code')].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}
            </span>
          )}
          {proposal.tool === 'save_product_draft' && (
            <span className="block text-sm text-biz-muted">
              {[
                t(`market.category.${text('subcategory')}`),
                typeof args.price === 'number' ? `${args.price} ${text('currency') || 'E'}` : null,
                args.is_digital === false ? [text('location_city'), text('location_country')].filter(Boolean).join(', ') : t('panfilo.card.digital'),
              ].filter(Boolean).join(' · ')}
            </span>
          )}
          {proposal.tool === 'save_campaign_draft' && (
            <span className="block text-sm text-biz-muted">
              {[
                text('objective'),
                typeof args.budget_cents === 'number'
                  ? `${(args.budget_cents / 100).toFixed(2)} · ${text('budget_type') === 'LIFETIME' ? t('panfilo.card.budgetLifetime') : t('panfilo.card.budgetDaily')}`
                  : null,
              ].filter(Boolean).join(' · ')}
            </span>
          )}
        </span>
      </header>
      {salary && <p className="mt-2 text-sm text-biz-text-2">{salary}</p>}
      {proposal.tool === 'save_job_draft' && (args.visa_sponsorship === true || args.relocation_support === true) && (
        <p className="mt-1 text-sm text-biz-text-2">
          {[args.visa_sponsorship === true ? t('panfilo.card.visa') : null, args.relocation_support === true ? t('panfilo.card.relocation') : null].filter(Boolean).join(' · ')}
        </p>
      )}
      {proposal.tool === 'save_campaign_draft' && (
        <p className="mt-2 text-sm text-biz-text-2">
          {[
            Array.isArray(args.destination_countries) && args.destination_countries.length
              ? `${t('panfilo.card.destinations')}: ${(args.destination_countries as unknown[]).filter((c) => typeof c === 'string').join(', ')}`
              : null,
            Array.isArray(args.contexts) && args.contexts.length
              ? `${t('panfilo.card.interests')}: ${(args.contexts as unknown[]).filter((c) => typeof c === 'string').join(', ')}`
              : null,
          ].filter(Boolean).join(' · ') || t('panfilo.card.campaignAudienceOpen')}
        </p>
      )}
      {description && (
        <>
          <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-biz-text-2">
            {expanded || description.length <= DESCRIPTION_PREVIEW ? description : `${description.slice(0, DESCRIPTION_PREVIEW).trimEnd()}…`}
          </p>
          {description.length > DESCRIPTION_PREVIEW && (
            <button type="button" className="mt-1 text-sm font-semibold text-biz-accent-text" onClick={() => setExpanded((value) => !value)}>
              {expanded ? t('panfilo.card.less') : t('panfilo.card.more')}
            </button>
          )}
        </>
      )}
      <p className="mt-3 text-xs text-biz-muted">{note}</p>

      {outcome?.state === 'saved' ? (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-sm font-semibold text-biz-text">
          <Check className="h-4 w-4 text-biz-accent-text" aria-hidden="true" />{t('panfilo.card.saved')}
          {outcome.external ? (
            <a href={safeExternalHref(outcome.link)} className="biz-btn" target="_blank" rel="noopener noreferrer">{t('panfilo.card.openAds')}</a>
          ) : (
            <Link to={outcome.link} className="biz-btn">{t('panfilo.card.open')}</Link>
          )}
        </p>
      ) : outcome?.state === 'dismissed' ? (
        <p className="mt-3 text-sm text-biz-muted">{t('panfilo.card.dismissed')}</p>
      ) : expired ? (
        <p className="mt-3 text-sm text-biz-muted">{t('panfilo.card.expired')}</p>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="biz-btn-primary" disabled={busy} onClick={() => void confirm()}>
            <Check className="h-4 w-4" aria-hidden="true" />{busy ? t('common.sending') : t('panfilo.card.confirm')}
          </button>
          <button type="button" className="biz-btn" disabled={busy} onClick={() => onOutcome({ state: 'dismissed' })}>
            <X className="h-4 w-4" aria-hidden="true" />{t('panfilo.card.dismiss')}
          </button>
        </div>
      )}
      {outcome?.state === 'error' && <p className="mt-2 text-sm font-semibold text-biz-danger" role="alert">{outcome.message}</p>}
    </section>
  );
}
