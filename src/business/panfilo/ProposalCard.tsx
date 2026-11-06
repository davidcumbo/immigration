import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Briefcase, Check, X } from 'lucide-react';
import { panfiloPost } from '../api';
import { useBusinessT } from '../i18n';
import type { PanfiloProposal } from './types';

/** What a confirmed card became (or why it did not). */
export type ProposalOutcome =
  | { state: 'saved'; link: string }
  | { state: 'dismissed' }
  | { state: 'error'; message: string };

interface ToolOutcome {
  status: 'ok' | 'confirmation_required' | 'refused' | 'error';
  code?: string;
  message?: string;
  result?: { link?: unknown };
}

const DESCRIPTION_PREVIEW = 420;

/**
 * A change Panfilo.ai proposed — today, a job ad kept as a DRAFT. Nothing happened yet: the member
 * reads what would be saved and decides. Confirm sends the card back with its token; the Worker runs
 * it only for this member, this organization and exactly these arguments.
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
  if (proposal.tool !== 'save_job_draft') return null;
  const args = proposal.args;
  const text = (key: string) => (typeof args[key] === 'string' ? args[key] as string : '');
  const description = text('description');
  const expired = proposal.expiresAt > 0 && proposal.expiresAt < Date.now();
  const salary = typeof args.salary_min === 'number' || typeof args.salary_max === 'number'
    ? `${[args.salary_min, args.salary_max].filter((n) => typeof n === 'number').join(' – ')} ${text('salary_currency')} · ${t(`panfilo.card.period.${text('salary_period') || 'MONTH'}`)}`
    : null;

  async function confirm() {
    setBusy(true);
    try {
      const result = await panfiloPost<ToolOutcome>('tool', { org_id: orgId, tool: proposal.tool, args, confirmToken: proposal.token, language });
      const link = typeof result?.result?.link === 'string' && result.result.link.startsWith('/jobs/') ? result.result.link : null;
      onOutcome(result?.status === 'ok' && link ? { state: 'saved', link } : { state: 'error', message: t('panfilo.card.failed') });
    } catch (err) {
      onOutcome({ state: 'error', message: err instanceof Error ? err.message : t('panfilo.card.failed') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-4 rounded-2xl border border-biz-border bg-biz-surface p-4" aria-label={proposal.summary} data-testid="panfilo-proposal">
      <header className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-biz-surface-2 text-biz-accent-text"><Briefcase className="h-4 w-4" aria-hidden="true" /></span>
        <span className="min-w-0">
          <span className="block text-xs font-semibold uppercase tracking-wide text-biz-muted">{t('panfilo.card.jobDraft')}</span>
          <span className="block font-bold text-biz-text">{text('title')}</span>
          <span className="block text-sm text-biz-muted">
            {[t(`talent.type.${text('employment_type')}`), t(`talent.workplace.${text('workplace')}`), [text('city'), text('country_code')].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}
          </span>
        </span>
      </header>
      {salary && <p className="mt-2 text-sm text-biz-text-2">{salary}</p>}
      {(args.visa_sponsorship === true || args.relocation_support === true) && (
        <p className="mt-1 text-sm text-biz-text-2">
          {[args.visa_sponsorship === true ? t('panfilo.card.visa') : null, args.relocation_support === true ? t('panfilo.card.relocation') : null].filter(Boolean).join(' · ')}
        </p>
      )}
      <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-biz-text-2">
        {expanded || description.length <= DESCRIPTION_PREVIEW ? description : `${description.slice(0, DESCRIPTION_PREVIEW).trimEnd()}…`}
      </p>
      {description.length > DESCRIPTION_PREVIEW && (
        <button type="button" className="mt-1 text-sm font-semibold text-biz-accent-text" onClick={() => setExpanded((value) => !value)}>
          {expanded ? t('panfilo.card.less') : t('panfilo.card.more')}
        </button>
      )}
      <p className="mt-3 text-xs text-biz-muted">{t('panfilo.card.note')}</p>

      {outcome?.state === 'saved' ? (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-sm font-semibold text-biz-text">
          <Check className="h-4 w-4 text-biz-accent-text" aria-hidden="true" />{t('panfilo.card.saved')}
          <Link to={outcome.link} className="biz-btn">{t('panfilo.card.open')}</Link>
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
