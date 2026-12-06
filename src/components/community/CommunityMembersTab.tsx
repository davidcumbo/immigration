import React, { useMemo, useState } from 'react';
import { Users } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { can } from '../../lib/communityPermissions';
import {
  useCommunityMemberDetail,
  useCommunityMembers,
  useSetMemberStatus,
} from '../../hooks/queries/useCommunityManagement';
import { PageFilterBar, filterSelectClassName } from '../ui/PageFilters';
import { ExpandingSearchBar } from '../ui/ExpandingSearchBar';
import { UiEmptyState, UiField } from '../ui/Surface';
import { Skeleton } from '../ui/Skeleton';
import { CommunityModal } from './CommunityModal';
import type { CommunityTabProps } from './types';
import {
  Badge, EmptyState, FactRows, HeadingValue, ListRow, Pagination, PersonLead, RoleBadge, RowsSkeleton, SectionCard,
  dangerButtonClass, displayName, errorMessage, formatDate, secondaryButtonClass,
} from './CommunityShared';
import { formatMoney } from '../../lib/money';

const PAGE_SIZE = 25;

function useRoleLabels() {
  const { t } = useLanguage();
  return useMemo(() => ({
    global_admin: t('cmRoleGlobalAdmin'),
    country_leader: t('cmRoleCountryLeader'),
    city_leader: t('cmRoleCityLeader'),
    organizer: t('cmRoleOrganizer'),
    member: t('cmRoleMember'),
    anonymous: t('cmRoleMember'),
  } as Record<string, string>), [t]);
}

export function CommunityMembersTab({ context, scope }: CommunityTabProps) {
  const { t } = useLanguage();
  const roleLabels = useRoleLabels();
  const [search, setSearch] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [status, setStatus] = useState<'' | 'active' | 'suspended'>('');
  const [sort, setSort] = useState<'name' | 'recent' | 'attendance' | 'activity'>('name');
  const [offset, setOffset] = useState(0);
  const [openMember, setOpenMember] = useState<string | null>(null);

  const query = scope.countryId
    ? {
        countryId: scope.countryId,
        city: scope.city,
        search: search.trim() || null,
        status: status || null,
        sort,
        limit: PAGE_SIZE,
        offset,
      }
    : null;

  const { data, isLoading, error } = useCommunityMembers(query);
  const rows = data ?? [];
  const total = rows[0]?.total_count ?? 0;

  if (!scope.countryId) {
    return <UiEmptyState icon={<Users size={26} />} title={t('cmSelectCountry')} />;
  }

  return (
    <div className="ui-list-page">
      <ExpandingSearchBar
        open={showSearch}
        value={search}
        onValueChange={(value) => { setSearch(value); setOffset(0); }}
        onOpenChange={setShowSearch}
        placeholder={t('cmSearchMembers')}
        label={t('cmSearchMembers')}
        closeLabel={t('close') || 'Close'}
        className="mb-2"
      />
      <PageFilterBar label={t('cmTabMembers')}>
        <select
          value={status}
          onChange={(e) => { setStatus(e.target.value as typeof status); setOffset(0); }}
          className={filterSelectClassName}
          aria-label={t('cmCommunityStatus')}
        >
          <option value="">{t('all')}</option>
          <option value="active">{t('cmStatusActive')}</option>
          <option value="suspended">{t('cmStatusSuspended')}</option>
        </select>
        <select
          value={sort}
          onChange={(e) => { setSort(e.target.value as typeof sort); setOffset(0); }}
          className={filterSelectClassName}
          aria-label={t('sortBy') || 'Sort'}
        >
          <option value="name">{t('name')}</option>
          <option value="recent">{t('cmMemberSince')}</option>
          <option value="attendance">{t('cmQrAttendances')}</option>
          <option value="activity">{t('cmLastActivity')}</option>
        </select>
      </PageFilterBar>

      <SectionCard title={t('cmTabMembers')} right={total > 0 && <HeadingValue>{total}</HeadingValue>}>
        {isLoading ? (
          <RowsSkeleton rows={5} />
        ) : error ? (
          <EmptyState message={t('cmForbidden')} />
        ) : rows.length === 0 ? (
          <EmptyState message={t('cmNoMembers')} />
        ) : (
          <>
            {rows.map((row) => {
              const canOpen = context.role === 'global_admin' || row.community_role !== 'global_admin';
              return (
                <ListRow
                  key={row.user_id}
                  lead={<PersonLead url={row.avatar_url} />}
                  title={displayName(row)}
                  hints={[`${row.city || '—'} · ${t('cmQrAttendances')}: ${row.qr_attendances}`]}
                  badges={
                    <>
                      <RoleBadge role={row.community_role} label={roleLabels[row.community_role] || row.community_role} />
                      {row.community_status === 'suspended' && <Badge tone="danger">{t('cmStatusSuspended')}</Badge>}
                    </>
                  }
                  onClick={canOpen ? () => setOpenMember(row.user_id) : undefined}
                />
              );
            })}
            <Pagination
              offset={offset}
              limit={PAGE_SIZE}
              total={total}
              onChange={setOffset}
              labels={{
                previous: t('cmPrevious'),
                next: t('cmNext'),
                range: (from, to, n) => `${from}–${to} / ${n}`,
              }}
            />
          </>
        )}
      </SectionCard>

      {openMember && (
        <MemberDetailModal
          userId={openMember}
          context={context}
          scope={scope}
          onClose={() => setOpenMember(null)}
        />
      )}
    </div>
  );
}

function MemberDetailModal({
  userId,
  context,
  scope,
  onClose,
}: CommunityTabProps & { userId: string; onClose: () => void }) {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const roleLabels = useRoleLabels();
  const { data, isLoading, error } = useCommunityMemberDetail(userId, scope.countryId, scope.city);
  const setStatus = useSetMemberStatus();
  const [reason, setReason] = useState('');

  const mayManage = can(context, 'community.members.manage', {
    countryId: scope.countryId,
    city: scope.city,
  });

  const handleStatus = async (next: 'active' | 'suspended') => {
    if (!scope.countryId) return;
    try {
      await setStatus.mutateAsync({
        userId,
        status: next,
        reason: next === 'suspended' ? reason : null,
        countryId: scope.countryId,
        city: scope.city,
      });
      addToast(t('cmSaved'), 'success');
      setReason('');
    } catch (err) {
      addToast(errorMessage(err, t), 'error');
    }
  };

  return (
    <CommunityModal
      title={data ? displayName(data) : t('cmMember')}
      onClose={onClose}
      wide
    >
      {error ? (
        <EmptyState message={t('cmForbidden')} />
      ) : isLoading || !data ? (
        <div className="space-y-3">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-64" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : (
        <div className="ui-list-page !pt-0">
          {/* Community-focused only: no email, birth date, gender or account
              security fields are returned by the RPC behind this view. */}
          <section className="ui-card">
            <FactRows
              rows={[
                { label: t('country'), value: data.country || '—' },
                { label: t('city'), value: data.city || '—' },
                { label: t('cmMemberSince'), value: formatDate(data.member_since) },
                { label: t('cmCommunityRole'), value: roleLabels[data.community_role] || data.community_role },
                { label: t('cmLastActivity'), value: formatDate(data.last_community_activity) },
                {
                  label: t('cmCommunityStatus'),
                  value: data.community_status === 'suspended' ? t('cmStatusSuspended') : t('cmStatusActive'),
                  hint: data.community_status_reason || undefined,
                },
              ]}
            />
          </section>

          <SectionCard title={t('cmTabEvents')}>
            <FactRows
              rows={[
                { label: t('cmEventsJoined'), value: data.events_joined },
                { label: t('cmConfirmedParticipants'), value: data.confirmed_participations },
                { label: t('cmQrAttendances'), value: data.qr_attendances },
                { label: t('cmNoShows'), value: data.no_shows },
                { label: t('cmCommunityVisas'), value: data.community_visas },
                {
                  label: t('cmContributions'),
                  value: data.contributions_tracked ? String(data.confirmed_contributions) : '—',
                  hint: data.contributions_tracked ? undefined : t('cmContributionsUnavailable'),
                },
              ]}
            />
          </SectionCard>

          {/* Same gate as the Contribuições confirmadas row above: absent
              entirely (not just empty) when the viewer holds members.read but
              not contributions.read, same as data.contribution_totals. */}
          {data.contributions_tracked && (
            <SectionCard title={t('cmContributionHistory')}>
              {data.recent_contributions && data.recent_contributions.length > 0 ? (
                data.recent_contributions.map((contribution) => (
                  <ListRow
                    key={contribution.event_id + contribution.confirmed_at}
                    title={contribution.title}
                    hints={[formatDate(contribution.confirmed_at)]}
                    trailing={<span className="ui-list-value">{Number(contribution.amount).toFixed(2)} {contribution.currency}</span>}
                  />
                ))
              ) : (
                <EmptyState message={t('cmNoContributions')} />
              )}
            </SectionCard>
          )}

          {/* Same visibility gate as Contribuições confirmadas above: absent
              entirely when the viewer lacks community.help.read, not just empty. */}
          {data.help_requests_tracked && (
            <SectionCard title={t('cmHelpRequestsLog')}>
              {data.help_requests && data.help_requests.length > 0 ? (
                data.help_requests.map((request) => (
                  <ListRow
                    key={request.id}
                    title={request.title}
                    hints={[request.objective, formatDate(request.created_at)]}
                    badges={request.deleted && <Badge tone="danger">{t('cmHelpRequestDeleted')}</Badge>}
                    trailing={
                      <>
                        <span className="ui-list-desc block">{t('cmHelpAmountRaised')}</span>
                        <span className="ui-list-value">{formatMoney(request.amount_raised, request.currency, language)}</span>
                      </>
                    }
                  />
                ))
              ) : (
                <EmptyState message={t('cmNoHelpRequests')} />
              )}
            </SectionCard>
          )}

          {data.recent_events.length > 0 && (
            <SectionCard title={t('cmRecentEvents')}>
              {data.recent_events.map((event) => (
                <ListRow
                  key={event.event_id}
                  title={event.title}
                  hints={[`${event.city} · ${formatDate(event.event_date)}`]}
                  badges={
                    event.status === 'presente'
                      ? <Badge tone="accent">{t('statusPresente')}</Badge>
                      : <Badge tone="muted">{t(`status${event.status.charAt(0).toUpperCase()}${event.status.slice(1)}`) || event.status}</Badge>
                  }
                />
              ))}
            </SectionCard>
          )}

          {data.role_history.length > 0 && (
            <SectionCard title={t('cmRoleHistory')}>
              {data.role_history.map((entry, index) => (
                <ListRow
                  key={index}
                  title={`${roleLabels[entry.role] || entry.role}${entry.city ? ` · ${entry.city}` : ''}`}
                  hints={[`${formatDate(entry.assigned_at)}${entry.revoked_at ? ` → ${formatDate(entry.revoked_at)}` : ''}`]}
                  badges={<Badge tone={entry.status === 'active' ? 'accent' : 'muted'}>{entry.status}</Badge>}
                />
              ))}
            </SectionCard>
          )}

          {mayManage && data.community_role === 'member' && (
            <section className="ui-card">
              {data.community_status === 'active' && (
                <UiField label={t('cmSuspendReason')}>
                  <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} />
                </UiField>
              )}
              <div className="ui-row ui-row--actions">
                {data.community_status === 'active' ? (
                  <button
                    type="button"
                    onClick={() => handleStatus('suspended')}
                    disabled={setStatus.isPending}
                    className={dangerButtonClass}
                  >
                    {t('cmSuspendMember')}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleStatus('active')}
                    disabled={setStatus.isPending}
                    className={secondaryButtonClass}
                  >
                    {t('cmReinstateMember')}
                  </button>
                )}
              </div>
              <p className="ui-row-desc px-4 pb-3">{t('cmAccountStatusNote')}</p>
            </section>
          )}
        </div>
      )}
    </CommunityModal>
  );
}
