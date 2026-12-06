import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Briefcase, Check, FileText, ImagePlus, Megaphone, Package, X } from 'lucide-react';
import { safeExternalHref } from '../../lib/safeUrl';
import {
  isBusinessChatCardKind,
  type BusinessChatCardKind,
} from '../../../worker/business/panfilo/chatCardKinds';
import { adsAccountUrl, adsCampaignEditUrl, adsCreativesUrl } from '../adsProduct/adsLink';
import { panfiloPost, uploadPanfiloCreativeImage } from '../api';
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
  token?: string;
  expiresAt?: number;
  result?: { link?: unknown; id?: unknown; account_id?: unknown; surface?: unknown };
}

const DESCRIPTION_PREVIEW = 420;

type CardKind = BusinessChatCardKind;

const CAMPAIGN_ADS_TOOLS = new Set<CardKind>([
  'save_campaign_draft', 'attach_creatives_to_campaign', 'submit_campaign_draft',
  'pause_ads_campaign', 'withdraw_ads_campaign', 'change_ads_campaign_budget', 'update_ads_campaign',
]);

const CREATIVE_ADS_TOOLS = new Set<CardKind>(['save_creative_draft', 'update_ads_creative']);
const ACCOUNT_ADS_TOOLS = new Set<CardKind>(['link_ads_account', 'unlink_ads_account', 'request_ads_verification']);
const CASE_TOOLS = new Set<CardKind>([
  'open_case_from_lead', 'queue_case_draft', 'create_case', 'request_document',
  'generate_form_draft', 'send_client_message', 'create_booking_draft',
  'create_calendar_event', 'escalate_to_human',
]);

function sameArgs(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * A change Panfilo.ai proposed — a job, a product, an Ads campaign/creative, or a submit.
 * Nothing happened yet: the member reads what would be saved and decides. Confirm sends the card
 * back with its token; the Worker runs it only for this member, this organization and these args.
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
  const [liveToken, setLiveToken] = useState(proposal.token);
  const [liveExpiresAt, setLiveExpiresAt] = useState(proposal.expiresAt);
  const [mediaAssetId, setMediaAssetId] = useState(
    typeof proposal.args.media_asset_id === 'string' ? proposal.args.media_asset_id : '',
  );
  const [uploadName, setUploadName] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  if (!isBusinessChatCardKind(proposal.tool)) return null;
  const args = proposal.args;
  const text = (key: string) => (typeof args[key] === 'string' ? args[key] as string : '');
  const expired = liveExpiresAt > 0 && liveExpiresAt < Date.now();
  const accountId = text('account_id');

  async function onCreativeFile(file: File | undefined) {
    if (!file || !accountId) return;
    setUploadError(null);
    setBusy(true);
    try {
      const id = await uploadPanfiloCreativeImage(orgId, accountId, file);
      setMediaAssetId(id);
      setUploadName(file.name);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : t('panfilo.card.uploadFailed'));
      setMediaAssetId('');
      setUploadName(null);
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setBusy(true);
    setUploadError(null);
    try {
      let confirmArgs: Record<string, unknown> = { ...args };
      if (proposal.tool === 'save_creative_draft') {
        if (!mediaAssetId) {
          onOutcome({ state: 'error', message: t('panfilo.card.needImage') });
          return;
        }
        confirmArgs = { ...args, media_asset_id: mediaAssetId };
      } else if (proposal.tool === 'update_ads_creative' && mediaAssetId) {
        confirmArgs = { ...args, media_asset_id: mediaAssetId };
      }

      let token = liveToken;
      if (!sameArgs(confirmArgs, args) || expired) {
        const remint = await panfiloPost<ToolOutcome>('tool', {
          org_id: orgId, tool: proposal.tool, args: confirmArgs, language,
        });
        if (remint?.status !== 'confirmation_required' || typeof remint.token !== 'string') {
          onOutcome({ state: 'error', message: remint?.message || t('panfilo.card.failed') });
          return;
        }
        token = remint.token;
        setLiveToken(remint.token);
        if (typeof remint.expiresAt === 'number') setLiveExpiresAt(remint.expiresAt);
      }

      const result = await panfiloPost<ToolOutcome>('tool', {
        org_id: orgId, tool: proposal.tool, args: confirmArgs, confirmToken: token, language,
      });
      if (result?.status !== 'ok') {
        onOutcome({ state: 'error', message: result?.message || t('panfilo.card.failed') });
        return;
      }
      if (isBusinessChatCardKind(proposal.tool) && CAMPAIGN_ADS_TOOLS.has(proposal.tool)) {
        const id = typeof result.result?.id === 'string' ? result.result.id : (typeof args.campaign_id === 'string' ? args.campaign_id : null);
        const acc = typeof result.result?.account_id === 'string' ? result.result.account_id : accountId || null;
        onOutcome(id && acc
          ? { state: 'saved', link: adsCampaignEditUrl(acc, id), external: true }
          : { state: 'error', message: t('panfilo.card.failed') });
        return;
      }
      if (isBusinessChatCardKind(proposal.tool) && CREATIVE_ADS_TOOLS.has(proposal.tool)) {
        const acc = typeof result.result?.account_id === 'string' ? result.result.account_id : accountId || null;
        onOutcome(acc
          ? { state: 'saved', link: adsCreativesUrl(acc), external: true }
          : { state: 'error', message: t('panfilo.card.failed') });
        return;
      }
      if (isBusinessChatCardKind(proposal.tool) && ACCOUNT_ADS_TOOLS.has(proposal.tool)) {
        const acc = typeof result.result?.account_id === 'string' ? result.result.account_id : accountId || null;
        onOutcome(acc
          ? { state: 'saved', link: adsAccountUrl(acc), external: true }
          : { state: 'error', message: t('panfilo.card.failed') });
        return;
      }
      if (proposal.tool === 'evaluate_application' || proposal.tool === 'move_application_stage') {
        onOutcome({ state: 'saved', link: '/jobs' });
        return;
      }
      if (isBusinessChatCardKind(proposal.tool) && CASE_TOOLS.has(proposal.tool)) {
        const raw = typeof result.result?.link === 'string' ? result.result.link : '';
        const link = raw.startsWith('/advocacia/sala') || raw.startsWith('/panfilo/cases')
          ? (raw.startsWith('/panfilo/cases') ? '/advocacia/sala' : raw)
          : '/advocacia/sala';
        onOutcome({ state: 'saved', link });
        return;
      }
      const link = typeof result.result?.link === 'string' ? result.result.link : null;
      const ok = link
        && (link.startsWith('/jobs/')
          || link.startsWith('/market/')
          || link.startsWith('/relocation/')
          || link.startsWith('/conexoes/')
          || link.startsWith('/advocacia/')
          || link.startsWith('/panfilo/cases'));
      onOutcome(ok && link
        ? { state: 'saved', link }
        : { state: 'error', message: t('panfilo.card.failed') });
    } catch (err) {
      onOutcome({ state: 'error', message: err instanceof Error ? err.message : t('panfilo.card.failed') });
    } finally {
      setBusy(false);
    }
  }

  const kindLabels: Partial<Record<CardKind, string>> = {
    open_case_from_lead: t('panfilo.card.openLead'),
    queue_case_draft: t('panfilo.card.caseDraft'),
    create_case: t('panfilo.card.createCase'),
    request_document: t('panfilo.card.requestDocument'),
    generate_form_draft: t('panfilo.card.generateFormDraft'),
    send_client_message: t('panfilo.card.sendClientMessage'),
    create_booking_draft: t('panfilo.card.createBookingDraft'),
    create_calendar_event: t('panfilo.card.createCalendarEvent'),
    escalate_to_human: t('panfilo.card.escalateToHuman'),
    save_job_draft: t('panfilo.card.jobDraft'),
    publish_job: t('panfilo.card.jobPublish'),
    evaluate_application: t('panfilo.card.evaluateApplication'),
    move_application_stage: t('panfilo.card.moveApplication'),
    save_product_draft: t('panfilo.card.productDraft'),
    update_product: t('panfilo.card.productUpdate'),
    publish_product: t('panfilo.card.productPublish'),
    pause_product: t('panfilo.card.productPause'),
    set_relocation_stage: t('panfilo.card.relocationStage'),
    save_creative_draft: t('panfilo.card.creativeDraft'),
    attach_creatives_to_campaign: t('panfilo.card.attachCreatives'),
    submit_campaign_draft: t('panfilo.card.submitCampaign'),
    save_campaign_draft: t('panfilo.card.campaignDraft'),
    pause_ads_campaign: args.paused === false ? t('panfilo.card.resumeCampaign') : t('panfilo.card.pauseCampaign'),
    withdraw_ads_campaign: t('panfilo.card.withdrawCampaign'),
    change_ads_campaign_budget: t('panfilo.card.changeBudget'),
    update_ads_campaign: t('panfilo.card.updateCampaign'),
    update_ads_creative: t('panfilo.card.updateCreative'),
    link_ads_account: t('panfilo.card.linkAccount'),
    unlink_ads_account: t('panfilo.card.unlinkAccount'),
    request_ads_verification: t('panfilo.card.requestVerification'),
  };
  const kindLabel = kindLabels[proposal.tool] ?? t('panfilo.card.caseDraft');
  const Icon = CASE_TOOLS.has(proposal.tool)
    ? FileText
    : (proposal.tool === 'save_job_draft' || proposal.tool === 'publish_job'
      || proposal.tool === 'evaluate_application' || proposal.tool === 'move_application_stage')
      ? Briefcase
      : (proposal.tool === 'save_product_draft' || proposal.tool === 'update_product'
        || proposal.tool === 'publish_product' || proposal.tool === 'pause_product')
        ? Package
        : Megaphone;
  const title = text('name') || text('title') || text('job_title') || text('label') || text('legal_name')
    || (CASE_TOOLS.has(proposal.tool) && text('body') ? text('body').slice(0, 80) : '')
    || kindLabel;
  const notes: Partial<Record<CardKind, string>> = {
    open_case_from_lead: t('panfilo.card.openLeadNote'),
    queue_case_draft: t('panfilo.card.caseDraftNote'),
    create_case: t('panfilo.card.createCaseNote'),
    request_document: t('panfilo.card.requestDocumentNote'),
    generate_form_draft: t('panfilo.card.generateFormDraftNote'),
    send_client_message: t('panfilo.card.sendClientMessageNote'),
    create_booking_draft: t('panfilo.card.createBookingDraftNote'),
    create_calendar_event: t('panfilo.card.createCalendarEventNote'),
    escalate_to_human: t('panfilo.card.escalateToHumanNote'),
    save_job_draft: t('panfilo.card.note'),
    publish_job: t('panfilo.card.jobPublishNote'),
    evaluate_application: t('panfilo.card.evaluateNote'),
    move_application_stage: t('panfilo.card.moveNote'),
    save_product_draft: t('panfilo.card.productNote'),
    update_product: t('panfilo.card.productUpdateNote'),
    publish_product: t('panfilo.card.productPublishNote'),
    pause_product: t('panfilo.card.productPauseNote'),
    set_relocation_stage: t('panfilo.card.relocationStageNote'),
    save_creative_draft: t('panfilo.card.creativeNote'),
    attach_creatives_to_campaign: t('panfilo.card.attachNote'),
    submit_campaign_draft: t('panfilo.card.submitNote'),
    save_campaign_draft: t('panfilo.card.campaignNote'),
    pause_ads_campaign: args.paused === false ? t('panfilo.card.resumeNote') : t('panfilo.card.pauseNote'),
    withdraw_ads_campaign: t('panfilo.card.withdrawNote'),
    change_ads_campaign_budget: t('panfilo.card.budgetNote'),
    update_ads_campaign: t('panfilo.card.updateCampaignNote'),
    update_ads_creative: t('panfilo.card.updateCreativeNote'),
    link_ads_account: t('panfilo.card.linkNote'),
    unlink_ads_account: t('panfilo.card.unlinkNote'),
    request_ads_verification: t('panfilo.card.verificationNote'),
  };
  const note = notes[proposal.tool] ?? t('panfilo.card.caseDraftNote');
  const confirmLabel = proposal.tool === 'submit_campaign_draft'
    ? t('panfilo.card.confirmSubmit')
    : proposal.tool === 'attach_creatives_to_campaign'
      ? t('panfilo.card.confirmAttach')
      : (proposal.tool === 'publish_product' || proposal.tool === 'publish_job')
        ? t('panfilo.card.confirmPublish')
        : (proposal.tool === 'pause_product' || (proposal.tool === 'pause_ads_campaign' && args.paused !== false))
          ? t('panfilo.card.confirmPause')
          : proposal.tool === 'pause_ads_campaign'
            ? t('panfilo.card.confirmResume')
            : proposal.tool === 'withdraw_ads_campaign'
              ? t('panfilo.card.confirmWithdraw')
              : proposal.tool === 'unlink_ads_account'
                ? t('panfilo.card.confirmUnlink')
                : proposal.tool === 'link_ads_account'
                  ? t('panfilo.card.confirmLink')
                  : proposal.tool === 'request_ads_verification'
                    ? t('panfilo.card.confirmVerification')
                    : (proposal.tool === 'update_ads_campaign' || proposal.tool === 'update_ads_creative' || proposal.tool === 'change_ads_campaign_budget')
                      ? t('panfilo.card.confirmUpdate')
                      : CASE_TOOLS.has(proposal.tool)
                        ? t('panfilo.card.confirmCase')
                        : t('panfilo.card.confirm');

  const description = text('description') || text('scorecard') || text('primary_text') || text('headline')
    || (CASE_TOOLS.has(proposal.tool) ? text('body') : '');
  const salary = proposal.tool === 'save_job_draft' && (typeof args.salary_min === 'number' || typeof args.salary_max === 'number')
    ? `${[args.salary_min, args.salary_max].filter((n) => typeof n === 'number').join(' – ')} ${text('salary_currency')} · ${t(`panfilo.card.period.${text('salary_period') || 'MONTH'}`)}`
    : null;
  const creativeCount = Array.isArray(args.creative_ids) ? args.creative_ids.filter((id) => typeof id === 'string').length : 0;
  const confirmDisabled = busy || (proposal.tool === 'save_creative_draft' && !mediaAssetId);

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
          {(proposal.tool === 'save_product_draft' || proposal.tool === 'update_product') && (
            <span className="block text-sm text-biz-muted">
              {[
                text('subcategory') ? t(`market.category.${text('subcategory')}`) : null,
                typeof args.price === 'number' ? `${args.price} ${text('currency') || 'E'}` : null,
                args.is_digital === false ? [text('location_city'), text('location_country')].filter(Boolean).join(', ') : t('panfilo.card.digital'),
              ].filter(Boolean).join(' · ')}
            </span>
          )}
          {(proposal.tool === 'save_campaign_draft' || proposal.tool === 'update_ads_campaign' || proposal.tool === 'change_ads_campaign_budget') && (
            <span className="block text-sm text-biz-muted">
              {[
                text('objective'),
                typeof args.budget_cents === 'number'
                  ? `${(args.budget_cents / 100).toFixed(2)}${text('budget_type') ? ` · ${text('budget_type') === 'LIFETIME' ? t('panfilo.card.budgetLifetime') : t('panfilo.card.budgetDaily')}` : ''}`
                  : null,
                text('requested_level'),
              ].filter(Boolean).join(' · ')}
            </span>
          )}
          {(proposal.tool === 'save_creative_draft' || proposal.tool === 'update_ads_creative') && (
            <span className="block text-sm text-biz-muted">
              {[text('cta'), text('destination_url')].filter(Boolean).join(' · ')}
            </span>
          )}
          {proposal.tool === 'attach_creatives_to_campaign' && (
            <span className="block text-sm text-biz-muted">
              {t('panfilo.card.creativeCount').replace('{n}', String(creativeCount))}
            </span>
          )}
          {proposal.tool === 'request_ads_verification' && (
            <span className="block text-sm text-biz-muted">
              {[text('requested_level'), text('country_code'), text('legal_name')].filter(Boolean).join(' · ')}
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
      {(proposal.tool === 'save_campaign_draft' || proposal.tool === 'update_ads_campaign') && (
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
      {description && proposal.tool !== 'save_creative_draft' && proposal.tool !== 'update_ads_creative' && (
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
      {(proposal.tool === 'save_creative_draft' || proposal.tool === 'update_ads_creative') && (
        <div className="mt-3 space-y-2">
          {text('headline') && <p className="text-sm font-semibold text-biz-text">{text('headline')}</p>}
          {text('primary_text') && <p className="whitespace-pre-line text-sm text-biz-text-2">{text('primary_text')}</p>}
          <input
            ref={fileInput}
            id="panfilo-creative-file"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={(event) => void onCreativeFile(event.target.files?.[0])}
          />
          <button
            type="button"
            className="biz-btn"
            disabled={busy || expired || outcome?.state === 'saved' || outcome?.state === 'dismissed'}
            onClick={() => fileInput.current?.click()}
          >
            <ImagePlus className="h-4 w-4" aria-hidden="true" />
            {uploadName || (proposal.tool === 'update_ads_creative' ? t('panfilo.card.replaceImage') : t('panfilo.card.uploadImage'))}
          </button>
          {mediaAssetId && <p className="text-xs text-biz-muted">{t('panfilo.card.imageReady')}</p>}
          {uploadError && <p className="text-sm font-semibold text-biz-danger" role="alert">{uploadError}</p>}
        </div>
      )}
      <p className="mt-3 text-xs text-biz-muted">{note}</p>

      {outcome?.state === 'saved' ? (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-sm font-semibold text-biz-text">
          <Check className="h-4 w-4 text-biz-accent-text" aria-hidden="true" />
          {proposal.tool === 'submit_campaign_draft'
            ? t('panfilo.card.submitted')
            : (proposal.tool === 'pause_ads_campaign' || proposal.tool === 'withdraw_ads_campaign'
              || proposal.tool === 'link_ads_account' || proposal.tool === 'unlink_ads_account'
              || proposal.tool === 'request_ads_verification' || proposal.tool === 'change_ads_campaign_budget'
              || proposal.tool === 'update_ads_campaign' || proposal.tool === 'update_ads_creative')
              ? t('panfilo.card.done')
              : t('panfilo.card.saved')}
          {outcome.external ? (
            <a href={safeExternalHref(outcome.link)} className="biz-btn" target="_blank" rel="noopener noreferrer">{t('panfilo.card.openAds')}</a>
          ) : (
            <Link to={outcome.link} className="biz-btn">{t('panfilo.card.open')}</Link>
          )}
        </p>
      ) : outcome?.state === 'dismissed' ? (
        <p className="mt-3 text-sm text-biz-muted">{t('panfilo.card.dismissed')}</p>
      ) : (
        <div className="mt-3 space-y-2">
          {expired && <p className="text-sm text-biz-muted">{t('panfilo.card.expired')}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="biz-btn-primary" disabled={confirmDisabled} onClick={() => void confirm()}>
              <Check className="h-4 w-4" aria-hidden="true" />{busy ? t('common.sending') : (expired ? t('panfilo.card.refresh') : confirmLabel)}
            </button>
            <button type="button" className="biz-btn" disabled={busy} onClick={() => onOutcome({ state: 'dismissed' })}>
              <X className="h-4 w-4" aria-hidden="true" />{t('panfilo.card.dismiss')}
            </button>
          </div>
        </div>
      )}
      {outcome?.state === 'error' && <p className="mt-2 text-sm font-semibold text-biz-danger" role="alert">{outcome.message}</p>}
    </section>
  );
}
