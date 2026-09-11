import React, { useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, HandHeart, MapPin, Users } from 'lucide-react';
import { useEntityView } from '../lib/recommendations/useEntityView';
import { useLanguage } from '../lib/LanguageContext';
import { useHelpDetail } from '../hooks/queries/useCommunityManagement';
import { Avatar } from '../components/Avatar';
import { CommunityHelpContributeModal } from '../components/community/CommunityHelpContributeModal';
import { formatMoney, helpStageLabel } from '../components/community/CommunityShared';
import type { HelpFulfillmentStage } from '../lib/communityClient';

// Independent from status/progress — see CommunityHelpMemberSection.tsx's
// identical note. 'pending_confirmation' counts as "reached" for the third
// node: the requester has already done their part; only the leader's
// confirmation (still pending) is left, which is not a fourth node here.
const STAGE_RANK: Record<HelpFulfillmentStage, number> = {
  received: 0, resolving: 1, pending_confirmation: 2, resolved: 3,
};

/**
 * A read-only tracking timeline mirroring the requester's own three-button
 * stepper (CommunityHelpMemberSection) for anyone viewing the request, not
 * just its owner. No click handlers here: only the requester's own
 * dashboard can advance a stage, and only a leader's confirmation can ever
 * reach 'resolved' — community_help_update_stage() refuses 'resolved' as a
 * target for the requester server-side, regardless of what any UI shows.
 *
 * Three visual states per node, not two: a self-reported-but-unconfirmed
 * final stage must never look identical to a leader-confirmed one, or the
 * public reads "Resolvido" as official when it is only a claim awaiting
 * review. 'todo' = grey filled. 'pending' = red OUTLINE, unfilled — visibly
 * "in progress, not certified". 'done' = red filled — the only state that
 * ever shows the word "Resolvido".
 */
type StepState = 'done' | 'todo' | 'pending';

function HelpStageTimeline({ stage }: Readonly<{ stage: HelpFulfillmentStage }>) {
  const { t } = useLanguage();
  const rank = STAGE_RANK[stage];
  const thirdIsPending = rank === 2;
  const steps: { key: string; label: string; state: StepState; align: string }[] = [
    { key: 'received', label: t('cmHelpStageReceived'), state: 'done', align: 'text-left' },
    { key: 'resolving', label: t('cmHelpStageResolving'), state: rank >= 1 ? 'done' : 'todo', align: 'text-center' },
    {
      key: 'resolved',
      label: thirdIsPending ? t('cmHelpStagePendingConfirmation') : t('cmHelpStageResolved'),
      state: rank >= 3 ? 'done' : thirdIsPending ? 'pending' : 'todo',
      align: 'text-right',
    },
  ];
  // The line arriving at a node reflects the requester's own progress
  // (self-reported OR confirmed both count), distinct from the node's own
  // filled/outline/grey treatment above.
  const lineReached = [rank >= 1, rank >= 2];

  return (
    <div className="mb-5">
      <div className="flex items-center">
        {steps.map((step, i) => (
          <React.Fragment key={step.key}>
            {i > 0 && <div className={`h-0.5 flex-1 ${lineReached[i - 1] ? 'bg-red-500' : 'bg-border'}`} />}
            <span
              className={
                step.state === 'done' ? 'h-2.5 w-2.5 shrink-0 rounded-full border-2 border-surface-2 bg-red-500'
                : step.state === 'pending' ? 'h-2.5 w-2.5 shrink-0 rounded-full border-2 border-red-500 bg-surface-2'
                : 'h-2.5 w-2.5 shrink-0 rounded-full border-2 border-surface-2 bg-border'
              }
            />
          </React.Fragment>
        ))}
      </div>
      <div className="mt-1.5 grid grid-cols-3 text-[10px] font-bold uppercase tracking-wide">
        {steps.map((step) => (
          <span
            key={step.key}
            className={`${step.align} ${step.state === 'todo' ? 'text-muted-foreground/50' : 'text-red-500'}`}
          >
            {step.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * /ajuda-comunidade/:id — the Community Help analogue of /eventos/:id.
 * Same visual language as EventDetailPage (icon-box header, no hero image,
 * 2-column body with a sticky aside for the action), but data comes through
 * community_help_detail() via React Query, matching how the rest of this
 * feature already reads — not EventDetailPage's manual fetch/sessionStorage
 * pattern, which exists there for anonymous-visitor support this surface
 * does not have (Community Help is authenticated-only end to end).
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
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 md:py-8">
        <div className="h-64 animate-pulse rounded-sm border border-border bg-surface" />
      </div>
    );
  }

  if (isError || !row) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-10 text-center sm:px-6">
        <p className="text-sm font-semibold text-muted-foreground">{t('cmHelpDetailNotFound')}</p>
        <button
          type="button"
          onClick={() => navigate('/community')}
          className="mt-4 rounded-sm border border-border px-4 py-2 text-xs font-semibold text-foreground hover:border-accent/30"
        >
          {t('cmHelpSectionTitle')}
        </button>
      </div>
    );
  }

  const reachedGoal = row.status === 'goal_reached' || row.progress_pct >= 100;
  const location = [row.city, row.country_name].filter(Boolean).join(', ');
  const categoryLabel = row.category === 'other' && row.category_other
    ? row.category_other
    : t(`cmHelpCategory_${row.category}`);
  const stageLabel = helpStageLabel(t, row.fulfillment_stage);

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 pb-28 sm:px-6 md:py-8">
      <button
        type="button"
        onClick={() => navigate('/community')}
        className="group mb-5 hidden items-center gap-2 text-sm font-semibold text-muted-foreground transition-colors hover:text-accent md:flex"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-border bg-surface transition-colors group-hover:border-accent/30">
          <ArrowLeft size={20} />
        </span>
        <span>{t('cmHelpSectionTitle')}</span>
      </button>

      <article className="overflow-hidden rounded-sm border border-border bg-surface">
        <header className="border-b border-border p-5 sm:p-7">
          <div className="flex items-start justify-between gap-4 sm:gap-6">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-block rounded-sm border border-accent/20 bg-accent/10 px-2.5 py-1 text-xs font-semibold text-accent">
                  {categoryLabel}
                </span>
                <span className="inline-block rounded-sm border border-border bg-surface-2 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                  {stageLabel}
                </span>
              </div>
              <h1 className="mt-3 text-2xl font-bold leading-tight text-foreground sm:text-3xl">{row.title}</h1>
              <div className="mt-4 flex flex-col gap-2 text-sm font-semibold text-muted-foreground sm:flex-row sm:flex-wrap sm:gap-x-5">
                <Link to={`/profile/${row.requester_id}`} className="flex items-center gap-2 hover:text-accent">
                  <Avatar src={row.requester_avatar_url} className="h-6 w-6 rounded-full border border-border" iconClassName="h-3.5 w-3.5" />
                  {row.requester_name || row.requester_username || '—'}
                </Link>
                {location && (
                  <span className="flex items-center gap-1.5">
                    <MapPin size={14} className="text-accent" /> {location}
                  </span>
                )}
                {row.requester_trust_count > 0 && (
                  <span className="flex items-center gap-1.5">
                    <Users size={14} className="text-accent" />
                    {t('cmHelpTrustCount').replace('{n}', String(row.requester_trust_count))}
                  </span>
                )}
              </div>
            </div>
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-sm border border-accent/20 bg-accent/10 sm:h-14 sm:w-14">
              <HandHeart size={25} className="text-accent" />
            </div>
          </div>
        </header>

        <div className="grid lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="p-5 sm:p-7">
            <section>
              <h2 className="text-sm font-bold text-foreground">{t('cmHelpFieldDescription')}</h2>
              <p className="mt-2 whitespace-pre-wrap text-sm font-semibold leading-relaxed text-muted-foreground">
                {row.description}
              </p>
            </section>
            <section className="mt-6 border-t border-border pt-6">
              <h2 className="text-sm font-bold text-foreground">{t('cmHelpFieldObjective')}</h2>
              <p className="mt-2 whitespace-pre-wrap text-sm font-semibold leading-relaxed text-muted-foreground">
                {row.objective}
              </p>
            </section>
          </div>

          <aside className="border-t border-border bg-surface-2 p-5 sm:p-7 lg:border-l lg:border-t-0">
            <HelpStageTimeline stage={row.fulfillment_stage} />

            <div className="space-y-1.5">
              <div className="h-2 w-full overflow-hidden rounded-full bg-surface">
                <div
                  className={`h-full rounded-full transition-all ${reachedGoal ? 'bg-green-500' : 'bg-accent'}`}
                  style={{ width: `${Math.min(100, row.progress_pct)}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-xs font-bold">
                <span className="text-foreground">
                  {formatMoney(row.confirmed_gross, row.currency, language)} / {formatMoney(row.target_amount, row.currency, language)}
                </span>
                <span className={reachedGoal ? 'text-green-500' : 'text-accent'}>{row.progress_pct}%</span>
              </div>
              <p className="text-xs font-bold text-muted-foreground">
                {t('cmHelpConfirmedContributors').replace('{n}', String(row.contributor_count))}
              </p>
            </div>

            <p className="mt-4 text-[11px] font-semibold text-muted-foreground/70">{t('cmHelpApprovedBadge')}</p>

            <button
              type="button"
              disabled={reachedGoal}
              onClick={() => setContributing(true)}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-sm border border-cta bg-cta px-4 py-3 text-sm font-semibold text-cta-foreground transition-all hover:opacity-90 active:scale-95 disabled:opacity-40"
            >
              <HandHeart size={16} /> {reachedGoal ? t('cmHelpGoalReached') : t('cmHelpContributeCta')}
            </button>
          </aside>
        </div>
      </article>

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
