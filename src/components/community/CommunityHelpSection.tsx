import React, { useState } from 'react';
import { HandHeart, HeartHandshake, PlusCircle, Users } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useLanguage } from '../../lib/LanguageContext';
import { useAuth } from '../../lib/AuthContext';
import { useHelpPublicList } from '../../hooks/queries/useCommunityManagement';
import type { HelpPublicListRow } from '../../lib/communityClient';
import { Avatar } from '../Avatar';
import { CardSkeleton } from '../ui/Skeleton';
import { helpStageLabel } from './CommunityShared';
import { formatMoney } from '../../lib/money';
import { CommunityHelpCreateModal } from './CommunityHelpCreateModal';
import { CommunityHelpContributeModal } from './CommunityHelpContributeModal';

/**
 * Approved Community Help requests, for the /community page. Reads only the
 * public-safe columns the server RPC exposes (community_help_public_list) —
 * never leader_note/rejection_reason/etc, which that RPC never returns to a
 * non-leader caller in the first place.
 */
export function CommunityHelpSection() {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const [creating, setCreating] = useState(false);
  const [contributing, setContributing] = useState<HelpPublicListRow | null>(null);

  const { data, isLoading, refetch } = useHelpPublicList({ limit: 12, offset: 0 });
  const rows = data ?? [];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
          <HeartHandshake className="text-accent shrink-0" size={22} />
          {t('cmHelpSectionTitle')}
        </h2>
        {user && (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="flex items-center gap-2 rounded-sm border border-cta bg-cta px-4 py-2.5 text-xs font-semibold text-cta-foreground transition-all hover:opacity-90 active:scale-95"
          >
            <PlusCircle size={16} /> {t('cmHelpCreateCta')}
          </button>
        )}
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => <CardSkeleton key={i} />)}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-sm border border-border bg-surface p-10 text-center">
          <HandHeart size={28} className="mx-auto mb-3 text-muted-foreground" />
          <p className="text-sm font-semibold text-muted-foreground">{t('cmHelpSectionEmpty')}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((row) => (
            <HelpCard key={row.id} row={row} onContribute={() => setContributing(row)} />
          ))}
        </div>
      )}

      {creating && (
        <CommunityHelpCreateModal onClose={() => setCreating(false)} onSaved={() => refetch()} />
      )}
      {contributing && (
        <CommunityHelpContributeModal
          requestId={contributing.id}
          title={contributing.title}
          currency={contributing.currency}
          remaining={Math.max(0, contributing.target_amount - contributing.confirmed_gross)}
          onClose={() => setContributing(null)}
          onContributed={() => refetch()}
        />
      )}
    </section>
  );
}

function HelpCard({ row, onContribute }: { row: HelpPublicListRow; onContribute: () => void }) {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const reachedGoal = row.status === 'goal_reached' || row.progress_pct >= 100;
  const location = [row.city, row.country_name].filter(Boolean).join(', ');

  return (
    <div
      onClick={() => navigate(`/ajuda-comunidade/${row.id}`)}
      className="flex cursor-pointer flex-col gap-3 rounded-sm border border-border bg-surface p-5 transition-all hover:border-accent/30"
    >
      <div className="flex items-center gap-3">
        <Avatar
          src={row.requester_avatar_url}
          className="h-10 w-10 shrink-0 rounded-full border border-border"
          iconClassName="h-5 w-5"
        />
        <div className="min-w-0">
          <Link
            to={`/profile/${row.requester_id}`}
            onClick={(e) => e.stopPropagation()}
            className="block truncate text-sm font-semibold text-foreground hover:text-accent"
          >
            {row.requester_name || row.requester_username || '—'}
          </Link>
          <p className="truncate text-xs font-bold text-muted-foreground">{location}</p>
        </div>
        <span className="ml-auto shrink-0 rounded-sm border border-border bg-surface-2 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
          {helpStageLabel(t, row.fulfillment_stage)}
        </span>
      </div>

      {row.requester_trust_count > 0 && (
        <p className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground">
          <Users size={12} className="text-accent" />
          {t('cmHelpTrustCount').replace('{n}', String(row.requester_trust_count))}
        </p>
      )}

      <div>
        <h3 className="text-sm font-semibold leading-snug text-foreground">{row.title}</h3>
        <span className="mt-1 inline-block text-[11px] font-bold uppercase tracking-wide text-accent">
          {row.category === 'other' && row.category_other ? row.category_other : t(`cmHelpCategory_${row.category}`)}
        </span>
        <p className="mt-1 line-clamp-3 text-xs font-semibold text-muted-foreground">{row.description}</p>
      </div>

      <div className="space-y-1.5">
        <div className="h-2 w-full overflow-hidden rounded-full bg-surface-2">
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

      <p className="text-[11px] font-semibold text-muted-foreground/70">{t('cmHelpApprovedBadge')}</p>

      <button
        type="button"
        disabled={reachedGoal}
        onClick={(e) => { e.stopPropagation(); onContribute(); }}
        className="mt-1 flex items-center justify-center gap-2 rounded-sm border border-cta bg-cta px-4 py-2.5 text-xs font-semibold text-cta-foreground transition-all hover:opacity-90 active:scale-95 disabled:opacity-40"
      >
        <HandHeart size={14} /> {reachedGoal ? t('cmHelpGoalReached') : t('cmHelpContributeCta')}
      </button>
    </div>
  );
}
