import React, { useState } from 'react';
import { PageHeader } from '../components/ui/PageHeader';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { Check, ChevronRight, Clock } from 'lucide-react';
import { useEntityView } from '../lib/recommendations/useEntityView';
import { useLanguage } from '../lib/LanguageContext';
import { useHelpDetail } from '../hooks/queries/useCommunityManagement';
import { Avatar } from '../components/Avatar';
import { Skeleton } from '../components/ui/Skeleton';
import { UiEmptyState } from '../components/ui/Surface';
import '../components/ui/listRows.css';
import { CommunityHelpContributeModal } from '../components/community/CommunityHelpContributeModal';
import { helpStageLabel } from '../components/community/CommunityShared';
import { formatMoney } from '../lib/money';
import type { HelpFulfillmentStage } from '../lib/communityClient';

// Independent from status/progress — see CommunityHelpMemberSection.tsx's
// identical note. 'pending_confirmation' counts as "reached" for the third
// node: the requester has already done their part; only the leader's
// confirmation (still pending) is left, which is not a fourth node here.
const STAGE_RANK: Record<HelpFulfillmentStage, number> = {
  received: 0, resolving: 1, pending_confirmation: 2, resolved: 3,
};

/**
 * A read-only tracking list mirroring the requester's own three-button
 * stepper (CommunityHelpMemberSection) for anyone viewing the request, not
 * just its owner. No click handlers here: only the requester's own
 * dashboard can advance a stage, and only a leader's confirmation can ever
 * reach 'resolved' — community_help_update_stage() refuses 'resolved' as a
 * target for the requester server-side, regardless of what any UI shows.
 *
 * Three visual states per row, not two: a self-reported-but-unconfirmed
 * final stage must never look identical to a leader-confirmed one, or the
 * public reads "Resolvido" as official when it is only a claim awaiting
 * review. 'todo' = muted, no mark. 'pending' = a clock — "in progress, not
 * certified". 'done' = a check — the only state that ever shows the word
 * "Resolvido".
 */
type StepState = 'done' | 'todo' | 'pending';

function HelpStageList({ stage }: Readonly<{ stage: HelpFulfillmentStage }>) {
  const { t } = useLanguage();
  const rank = STAGE_RANK[stage];
  const thirdIsPending = rank === 2;
  const steps: { key: string; label: string; state: StepState }[] = [
    { key: 'received', label: t('cmHelpStageReceived'), state: 'done' },
    { key: 'resolving', label: t('cmHelpStageResolving'), state: rank >= 1 ? 'done' : 'todo' },
    {
      key: 'resolved',
      label: thirdIsPending ? t('cmHelpStagePendingConfirmation') : t('cmHelpStageResolved'),
      state: rank >= 3 ? 'done' : thirdIsPending ? 'pending' : 'todo',
    },
  ];

  return (
    <>
      {steps.map((step) => (
        <div key={step.key} className={step.state === 'todo' ? 'ui-list-row opacity-60' : 'ui-list-row'}>
          {step.state === 'done' ? <Check className="ui-list-icon ui-list-icon--accent" aria-hidden="true" />
            : step.state === 'pending' ? <Clock className="ui-list-icon" aria-hidden="true" />
            : <span className="ui-list-icon" aria-hidden="true" />}
          <span className="ui-list-main ui-list-title">{step.label}</span>
        </div>
      ))}
    </>
  );
}

/**
 * /ajuda-comunidade/:id — the Community Help analogue of /eventos/:id, laid out the same way (the owner,
 * 2026-11-01: as Settings): the request, then groups of rows — the person, the situation, the progress —
 * and the action. Data comes through community_help_detail() via React Query, matching how the rest of
 * this feature already reads — not EventDetailPage's manual fetch/sessionStorage pattern, which exists
 * there for anonymous-visitor support this surface does not have (Community Help is authenticated-only
 * end to end).
 */
export function CommunityHelpDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const [contributing, setContributing] = useState(false);

  useEntityView('help_request', id, 'help_detail');
  const { data: row, isLoading, isError, refetch } = useHelpDetail(id ?? null);

  if (isLoading) {
    return (
      <div className="ui-shell settings-shell pb-28">
        <PageHeader showOnMobile backTo="/community" title={t('cmHelpSectionTitle')} />
        <div className="ui-list-page" aria-busy="true">
          <section className="ui-card">
            {[0, 1].map((i) => (
              <div key={i} className="ui-list-row">
                <Skeleton className="h-11 w-11 shrink-0 rounded-full" />
                <span className="ui-list-main"><Skeleton className="h-4 w-56 max-w-full" /><Skeleton className="h-3 w-32" /></span>
              </div>
            ))}
          </section>
        </div>
      </div>
    );
  }

  if (isError || !row) {
    return (
      <div className="ui-shell settings-shell pb-28">
        <PageHeader showOnMobile backTo="/community" title={t('cmHelpSectionTitle')} />
        <UiEmptyState
          title={<span className="text-error">{t('cmHelpDetailNotFound')}</span>}
          action={<button type="button" onClick={() => navigate('/community')} className="ui-pill">{t('cmHelpSectionTitle')}</button>}
        />
      </div>
    );
  }

  const reachedGoal = row.status === 'goal_reached' || row.progress_pct >= 100;
  const location = [row.city, row.country_name].filter(Boolean).join(', ');
  const categoryLabel = row.category === 'other' && row.category_other
    ? row.category_other
    : t(`cmHelpCategory_${row.category}`);
  const stageLabel = helpStageLabel(t, row.fulfillment_stage);
  const requesterHints = [
    location,
    row.requester_trust_count > 0 && t('cmHelpTrustCount').replace('{n}', String(row.requester_trust_count)),
  ].filter(Boolean);

  return (
    <div className="ui-shell settings-shell pb-28">
      {/* No top padding on the wrapper: `.ui-bar` owns the space above it, so this header
          lands on /profile/edit's line instead of a further 24-32px down. */}
      <PageHeader showOnMobile backTo="/community" title={t('cmHelpSectionTitle')} />

      <div className="ui-list-page">
        <section className="ui-card">
          <div className="ui-list-row">
            <span className="ui-list-main">
              <span className="ui-list-title settings-name">{row.title}</span>
              <span className="ui-list-desc">{categoryLabel} · {stageLabel}</span>
            </span>
          </div>
          <Link to={`/profile/${row.requester_id}`} className="ui-list-row">
            <span className="ui-row-thumb ui-row-thumb--round shrink-0">
              <Avatar src={row.requester_avatar_url} userId={row.requester_id} className="h-full w-full" iconClassName="h-5 w-5" />
            </span>
            <span className="ui-list-main">
              <span className="ui-list-title">{row.requester_name || row.requester_username || '—'}</span>
              {requesterHints.map((hint, index) => <span key={index} className="ui-list-desc">{hint}</span>)}
            </span>
            <ChevronRight className="ui-list-chevron" aria-hidden="true" />
          </Link>
        </section>

        <section>
          <h2 className="ui-list-heading">{t('cmHelpFieldDescription')}</h2>
          <div className="ui-card ui-card--padded">
            <p className="ui-row-title whitespace-pre-wrap">{row.description}</p>
          </div>
        </section>

        <section>
          <h2 className="ui-list-heading">{t('cmHelpFieldObjective')}</h2>
          <div className="ui-card ui-card--padded">
            <p className="ui-row-title whitespace-pre-wrap">{row.objective}</p>
          </div>
        </section>

        <section>
          <h2 className="ui-list-heading">{t('cmHelpProgress')}</h2>
          <div className="ui-card">
            <div className="ui-list-row">
              <span className="ui-list-main ui-list-title">{formatMoney(row.confirmed_gross, row.currency, language)} / {formatMoney(row.target_amount, row.currency, language)}</span>
              <span className="ui-list-value text-accent">{row.progress_pct}%</span>
            </div>
            <div className="ui-list-row">
              <span className="ui-list-main ui-list-title">{t('cmHelpConfirmedContributors').replace('{n}', String(row.contributor_count))}</span>
            </div>
          </div>
        </section>

        <section>
          <h2 className="ui-list-heading">{t('status')}</h2>
          <div className="ui-card">
            <HelpStageList stage={row.fulfillment_stage} />
          </div>
          <p className="ui-row-desc px-1 pt-2">{t('cmHelpApprovedBadge')}</p>
        </section>

        <button
          type="button"
          disabled={reachedGoal}
          onClick={() => setContributing(true)}
          className="ui-pill ui-pill--primary w-full disabled:opacity-40"
        >
          {reachedGoal ? t('cmHelpGoalReached') : t('cmHelpContributeCta')}
        </button>
      </div>

      {contributing && (
        <CommunityHelpContributeModal
          requestId={row.id}
          title={row.title}
          currency={row.currency}
          remaining={Math.max(0, row.target_amount - row.confirmed_gross)}
          onClose={() => setContributing(false)}
          onContributed={() => refetch()}
        />
      )}
    </div>
  );
}
