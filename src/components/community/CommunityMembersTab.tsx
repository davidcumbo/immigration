import React, { useMemo, useState } from 'react';
import { Users, Loader2, Ban, RotateCcw, QrCode } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { can } from '../../lib/communityPermissions';
import {
  useCommunityMemberDetail,
  useCommunityMembers,
  useSetMemberStatus,
} from '../../hooks/queries/useCommunityManagement';
import { PageFilterBar, filterSelectClassName } from '../ui/PageFilters';
import { Skeleton } from '../ui/Skeleton';
import { CommunityModal } from './CommunityModal';
import type { CommunityTabProps } from './types';
import {
  Badge, EmptyState, MobileList, Pagination, ResponsiveTable, RoleBadge, SectionCard,
  dangerButtonClass, displayName, errorMessage, fieldClass, formatDate, secondaryButtonClass,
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
    return <EmptyState message={t('cmSelectCountry')} />;
  }

  return (
    <div className="space-y-6">
      <PageFilterBar
        label={t('cmTabMembers')}
        searchValue={search}
        onSearchChange={(value) => { setSearch(value); setOffset(0); }}
        searchPlaceholder={t('cmSearchMembers')}
        className="mb-0"
      >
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

      <SectionCard title={t('cmTabMembers')} icon={<Users size={16} className="text-accent shrink-0" />}>
        {isLoading ? (
          <div className="p-4 space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex items-center justify-between">
                <div className="space-y-2">
                  <Skeleton className="h-4 w-48" />
                  <Skeleton className="h-3 w-32" />
                </div>
                <Skeleton className="h-4 w-10" />
              </div>
            ))}
          </div>
        ) : error ? (
          <EmptyState message={t('cmForbidden')} />
        ) : rows.length === 0 ? (
          <EmptyState message={t('cmNoMembers')} />
        ) : (
          <>
            <ResponsiveTable
              head={
                <>
                  <th className="px-6 py-3">{t('cmMember')}</th>
                  <th className="px-6 py-3">{t('city')}</th>
                  <th className="px-6 py-3">{t('cmCommunityRole')}</th>
                  <th className="px-6 py-3 text-right">{t('cmEventsJoined')}</th>
                  <th className="px-6 py-3 text-right">{t('cmQrAttendances')}</th>
                  <th className="px-6 py-3">{t('cmLastActivity')}</th>
                  <th className="px-6 py-3">{t('cmCommunityStatus')}</th>
                </>
              }
            >
              {rows.map((row) => {
                const canOpen = context.role === 'global_admin' || row.community_role !== 'global_admin';
                return (
                <tr
                  key={row.user_id}
                  onClick={canOpen ? () => setOpenMember(row.user_id) : undefined}
                  className={canOpen ? 'hover:bg-foreground/[0.02] transition-colors cursor-pointer' : ''}
                >
                  <td className="px-6 py-4 text-sm font-semibold text-foreground">{displayName(row)}</td>
                  <td className="px-6 py-4 text-sm font-semibold text-muted-foreground">{row.city || '—'}</td>
                  <td className="px-6 py-4">
                    <RoleBadge role={row.community_role} label={roleLabels[row.community_role] || row.community_role} />
                  </td>
                  <td className="px-6 py-4 text-sm font-semibold text-foreground text-right">{row.confirmed_participations}</td>
                  <td className="px-6 py-4 text-sm font-semibold text-accent text-right">{row.qr_attendances}</td>
                  <td className="px-6 py-4 text-xs font-bold text-muted-foreground">{formatDate(row.last_community_activity)}</td>
                  <td className="px-6 py-4">
                    <Badge tone={row.community_status === 'suspended' ? 'danger' : 'muted'}>
                      {row.community_status === 'suspended' ? t('cmStatusSuspended') : t('cmStatusActive')}
                    </Badge>
                  </td>
                </tr>
                );
              })}
            </ResponsiveTable>

            <MobileList>
              {rows.map((row) => {
                const canOpen = context.role === 'global_admin' || row.community_role !== 'global_admin';
                return (
                <button
                  key={row.user_id}
                  type="button"
                  disabled={!canOpen}
                  onClick={canOpen ? () => setOpenMember(row.user_id) : undefined}
                  className="w-full text-left p-4 flex items-start justify-between gap-3 active:bg-foreground/[0.03] transition-colors disabled:active:bg-transparent"
                >
                  <div className="min-w-0 space-y-1.5">
                    <p className="text-sm font-semibold text-foreground truncate">{displayName(row)}</p>
                    <p className="text-xs font-bold text-muted-foreground">
                      {row.city || '—'} · {t('cmQrAttendances')}: {row.qr_attendances}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      <RoleBadge role={row.community_role} label={roleLabels[row.community_role] || row.community_role} />
                      {row.community_status === 'suspended' && (
                        <Badge tone="danger">{t('cmStatusSuspended')}</Badge>
                      )}
                    </div>
                  </div>
                </button>
                );
              })}
            </MobileList>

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
        <div className="space-y-6">
          {/* Community-focused only: no email, birth date, gender or account
              security fields are returned by the RPC behind this view. */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Field label={t('country')} value={data.country || '—'} />
            <Field label={t('city')} value={data.city || '—'} />
            <Field label={t('cmMemberSince')} value={formatDate(data.member_since)} />
            <Field
              label={t('cmCommunityRole')}
              value={roleLabels[data.community_role] || data.community_role}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Field label={t('cmEventsJoined')} value={String(data.events_joined)} />
            <Field label={t('cmConfirmedParticipants')} value={String(data.confirmed_participations)} />
            <Field label={t('cmQrAttendances')} value={String(data.qr_attendances)} />
            <Field label={t('cmNoShows')} value={String(data.no_shows)} />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Field label={t('cmCommunityVisas')} value={String(data.community_visas)} />
            <Field
              label={t('cmContributions')}
              value={data.contributions_tracked ? String(data.confirmed_contributions) : '—'}
              hint={data.contributions_tracked ? undefined : t('cmContributionsUnavailable')}
            />
            <Field label={t('cmLastActivity')} value={formatDate(data.last_community_activity)} />
            <Field
              label={t('cmCommunityStatus')}
              value={data.community_status === 'suspended' ? t('cmStatusSuspended') : t('cmStatusActive')}
              hint={data.community_status_reason || undefined}
            />
          </div>

          {/* Same gate as the Contribuições confirmadas field above: absent
              entirely (not just empty) when the viewer holds members.read but
              not contributions.read, same as data.contribution_totals. */}
          {data.contributions_tracked && (
            <div>
              <h4 className="text-sm font-semibold text-foreground mb-3">{t('cmContributionHistory')}</h4>
              {data.recent_contributions && data.recent_contributions.length > 0 ? (
                <div className="border border-border rounded-sm divide-y divide-border">
                  {data.recent_contributions.map((contribution) => (
                    <div key={contribution.event_id + contribution.confirmed_at} className="flex items-center justify-between gap-3 p-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground truncate">{contribution.title}</p>
                        <p className="text-xs font-bold text-muted-foreground">{formatDate(contribution.confirmed_at)}</p>
                      </div>
                      <span className="text-sm font-semibold text-accent shrink-0">
                        {Number(contribution.amount).toFixed(2)} {contribution.currency}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs font-bold text-muted-foreground">{t('cmNoContributions')}</p>
              )}
            </div>
          )}

          {/* Same visibility gate as Contribuições confirmadas above: absent
              entirely when the viewer lacks community.help.read, not just empty. */}
          {data.help_requests_tracked && (
            <div>
              <h4 className="text-sm font-semibold text-foreground mb-3">{t('cmHelpRequestsLog')}</h4>
              {data.help_requests && data.help_requests.length > 0 ? (
                <div className="border border-border rounded-sm divide-y divide-border">
                  {data.help_requests.map((request) => (
                    <div key={request.id} className="flex items-center justify-between gap-3 p-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-semibold text-foreground truncate">{request.title}</p>
                          {request.deleted && <Badge tone="danger">{t('cmHelpRequestDeleted')}</Badge>}
                        </div>
                        {request.objective && (
                          <p className="text-xs font-bold text-muted-foreground truncate">{request.objective}</p>
                        )}
                        <p className="text-xs font-bold text-muted-foreground/70">{formatDate(request.created_at)}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xs font-bold text-muted-foreground">{t('cmHelpAmountRaised')}</p>
                        <span className="text-sm font-semibold text-accent">
                          {formatMoney(request.amount_raised, request.currency, language)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs font-bold text-muted-foreground">{t('cmNoHelpRequests')}</p>
              )}
            </div>
          )}

          {data.recent_events.length > 0 && (
            <div>
              <h4 className="text-sm font-semibold text-foreground mb-3">{t('cmRecentEvents')}</h4>
              <div className="border border-border rounded-sm divide-y divide-border">
                {data.recent_events.map((event) => (
                  <div key={event.event_id} className="flex items-center justify-between gap-3 p-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground truncate">{event.title}</p>
                      <p className="text-xs font-bold text-muted-foreground">
                        {event.city} · {formatDate(event.event_date)}
                      </p>
                    </div>
                    {event.status === 'presente' ? (
                      <Badge tone="accent"><QrCode size={11} /> {t('statusPresente')}</Badge>
                    ) : (
                      <Badge tone="muted">{t(`status${event.status.charAt(0).toUpperCase()}${event.status.slice(1)}`) || event.status}</Badge>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {data.role_history.length > 0 && (
            <div>
              <h4 className="text-sm font-semibold text-foreground mb-3">{t('cmRoleHistory')}</h4>
              <div className="border border-border rounded-sm divide-y divide-border">
                {data.role_history.map((entry, index) => (
                  <div key={index} className="flex items-center justify-between gap-3 p-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground">
                        {roleLabels[entry.role] || entry.role}
                        {entry.city ? ` · ${entry.city}` : ''}
                      </p>
                      <p className="text-xs font-bold text-muted-foreground">
                        {formatDate(entry.assigned_at)}
                        {entry.revoked_at ? ` → ${formatDate(entry.revoked_at)}` : ''}
                      </p>
                    </div>
                    <Badge tone={entry.status === 'active' ? 'accent' : 'muted'}>{entry.status}</Badge>
                  </div>
                ))}
              </div>
            </div>
          )}

          {mayManage && data.community_role === 'member' && (
            <div className="border border-border rounded-sm p-4 space-y-3">
              <p className="text-xs font-bold text-muted-foreground leading-relaxed">
                {t('cmAccountStatusNote')}
              </p>
              {data.community_status === 'active' ? (
                <>
                  <input
                    type="text"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder={t('cmSuspendReason')}
                    className={fieldClass}
                  />
                  <button
                    type="button"
                    onClick={() => handleStatus('suspended')}
                    disabled={setStatus.isPending}
                    className={dangerButtonClass}
                  >
                    {setStatus.isPending ? <Loader2 size={14} className="animate-spin" /> : <Ban size={14} />}
                    {t('cmSuspendMember')}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => handleStatus('active')}
                  disabled={setStatus.isPending}
                  className={secondaryButtonClass}
                >
                  {setStatus.isPending ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}
                  {t('cmReinstateMember')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </CommunityModal>
  );
}

function Field({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="border border-border rounded-sm p-3">
      <p className="text-xs font-bold text-muted-foreground mb-1">{label}</p>
      <p className="text-sm font-semibold text-foreground break-words">{value}</p>
      {hint && <p className="text-xs font-bold text-muted-foreground/70 mt-1">{hint}</p>}
    </div>
  );
}

