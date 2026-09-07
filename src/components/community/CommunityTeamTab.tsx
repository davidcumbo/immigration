import React, { useMemo, useState } from 'react';
import { Crown, Loader2, Trash2, UserPlus } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { assignableBy, can } from '../../lib/communityPermissions';
import type { AssignableRole } from '../../lib/communityPermissions';
import type { CommunityTeamRow } from '../../lib/communityClient';
import {
  useAssignRole,
  useCommunityEvents,
  useCommunityMembers,
  useCommunityTeam,
  useRevokeRole,
} from '../../hooks/queries/useCommunityManagement';
import { Skeleton } from '../ui/Skeleton';
import { CommunityModal } from './CommunityModal';
import type { CommunityTabProps } from './types';
import {
  Badge, EmptyState, MobileList, ResponsiveTable, RoleBadge, SectionCard,
  dangerButtonClass, displayName, errorMessage, fieldClass, formatDate, primaryButtonClass,
} from './CommunityShared';

export function CommunityTeamTab({ context, scope }: CommunityTabProps) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const { data, isLoading, error } = useCommunityTeam(scope.countryId, scope.city);
  const revoke = useRevokeRole();
  const [assigning, setAssigning] = useState<AssignableRole | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<CommunityTeamRow | null>(null);

  const roleLabels = useMemo(() => ({
    global_admin: t('cmRoleGlobalAdmin'),
    country_leader: t('cmRoleCountryLeader'),
    city_leader: t('cmRoleCityLeader'),
    organizer: t('cmRoleOrganizer'),
  } as Record<string, string>), [t]);

  // Which roles this user may hand out, intersected with the permissions the
  // server actually issued for this scope. Both agree; the server is the one
  // that decides when the button is pressed.
  const assignable = assignableBy(context.role).filter((role) => {
    const permission =
      role === 'country_leader' ? 'community.country_leaders.assign' :
      role === 'city_leader' ? 'community.city_leaders.assign' : 'community.organizers.assign';
    return can(context, permission, { countryId: scope.countryId, city: scope.city });
  });

  const rows = data ?? [];
  const active = rows.filter((row) => row.status === 'active');

  const handleRevoke = async () => {
    if (!confirmRevoke) return;
    try {
      await revoke.mutateAsync({
        userId: confirmRevoke.user_id,
        role: confirmRevoke.role,
        countryId: scope.countryId,
        eventId: confirmRevoke.event_id,
      });
      addToast(t('cmSaved'), 'success');
      setConfirmRevoke(null);
    } catch (err) {
      addToast(errorMessage(err, t), 'error');
    }
  };

  if (!scope.countryId) return <EmptyState message={t('cmSelectCountry')} />;

  return (
    <div className="space-y-6">
      {assignable.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {assignable.map((role) => (
            <button
              key={role}
              type="button"
              onClick={() => setAssigning(role)}
              className={primaryButtonClass}
            >
              <UserPlus size={14} /> {t('cmAssignRole')}: {roleLabels[role]}
            </button>
          ))}
        </div>
      )}

      <SectionCard title={t('cmTabTeam')} icon={<Crown size={16} className="text-accent shrink-0" />}>
        {isLoading ? (
          <div className="p-4 space-y-3">
            {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
          </div>
        ) : error ? (
          <EmptyState message={t('cmForbidden')} />
        ) : active.length === 0 ? (
          <EmptyState message={t('cmNoTeamYet')} />
        ) : (
          <>
            <ResponsiveTable
              head={
                <>
                  <th className="px-6 py-3">{t('name')}</th>
                  <th className="px-6 py-3">{t('cmCommunityRole')}</th>
                  <th className="px-6 py-3">{t('city')} / {t('events')}</th>
                  <th className="px-6 py-3">{t('cmAssignedOn')}</th>
                  <th className="px-6 py-3 text-right">&nbsp;</th>
                </>
              }
            >
              {active.map((row) => (
                <tr key={`${row.user_id}-${row.role}-${row.event_id ?? ''}`}>
                  <td className="px-6 py-4 text-sm font-semibold text-foreground">{displayName(row)}</td>
                  <td className="px-6 py-4">
                    <RoleBadge role={row.role} label={roleLabels[row.role] || row.role} />
                  </td>
                  <td className="px-6 py-4 text-sm font-semibold text-muted-foreground">
                    {row.event_title || row.city || '—'}
                  </td>
                  <td className="px-6 py-4 text-xs font-bold text-muted-foreground">
                    {formatDate(row.assigned_at)}
                  </td>
                  <td className="px-6 py-4 text-right">
                    {assignable.includes(row.role as AssignableRole) && (
                      <button
                        type="button"
                        onClick={() => setConfirmRevoke(row)}
                        title={t('cmRevokeRole')}
                        className="p-2 hover:bg-red-500/10 text-red-500 border border-transparent hover:border-red-500/20 rounded-sm transition-all"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </ResponsiveTable>

            <MobileList>
              {active.map((row) => (
                <div
                  key={`${row.user_id}-${row.role}-${row.event_id ?? ''}`}
                  className="p-4 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1.5">
                    <p className="text-sm font-semibold text-foreground truncate">{displayName(row)}</p>
                    <p className="text-xs font-bold text-muted-foreground">
                      {row.event_title || row.city || '—'} · {formatDate(row.assigned_at)}
                    </p>
                    <RoleBadge role={row.role} label={roleLabels[row.role] || row.role} />
                  </div>
                  {assignable.includes(row.role as AssignableRole) && (
                    <button
                      type="button"
                      onClick={() => setConfirmRevoke(row)}
                      aria-label={t('cmRevokeRole')}
                      className="p-2 text-red-500 shrink-0"
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              ))}
            </MobileList>
          </>
        )}
      </SectionCard>

      {rows.some((row) => row.status !== 'active') && (
        <SectionCard title={t('cmRoleHistory')}>
          <div className="divide-y divide-border">
            {rows.filter((row) => row.status !== 'active').map((row, index) => (
              <div key={index} className="p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground truncate">{displayName(row)}</p>
                  <p className="text-xs font-bold text-muted-foreground">
                    {roleLabels[row.role] || row.role} · {formatDate(row.assigned_at)}
                    {row.revoked_at ? ` → ${formatDate(row.revoked_at)}` : ''}
                  </p>
                </div>
                <Badge tone="muted">{row.status}</Badge>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {assigning && (
        <AssignRoleModal
          role={assigning}
          context={context}
          scope={scope}
          onClose={() => setAssigning(null)}
        />
      )}

      {confirmRevoke && (
        <CommunityModal
          title={t('cmConfirmRevoke')}
          onClose={() => setConfirmRevoke(null)}
          footer={
            <>
              <button
                type="button"
                onClick={() => setConfirmRevoke(null)}
                className="flex-1 py-3 bg-surface-2 border border-border text-foreground rounded-sm text-xs font-semibold"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                onClick={handleRevoke}
                disabled={revoke.isPending}
                className={`flex-1 py-3 ${dangerButtonClass}`}
              >
                {revoke.isPending ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                {t('cmRevokeRole')}
              </button>
            </>
          }
        >
          <p className="text-sm font-semibold text-foreground mb-2">{displayName(confirmRevoke)}</p>
          <p className="text-xs font-bold text-muted-foreground leading-relaxed">{t('cmRevokeNote')}</p>
        </CommunityModal>
      )}
    </div>
  );
}

function AssignRoleModal({
  role,
  context,
  scope,
  onClose,
}: CommunityTabProps & { role: AssignableRole; onClose: () => void }) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const assign = useAssignRole();
  const [search, setSearch] = useState('');
  const [userId, setUserId] = useState('');
  const [city, setCity] = useState(scope.city ?? '');
  const [eventId, setEventId] = useState('');

  const { data: members } = useCommunityMembers(
    scope.countryId
      ? { countryId: scope.countryId, city: scope.city, search: search.trim() || null, limit: 20 }
      : null,
  );
  const { data: events } = useCommunityEvents(
    { countryId: scope.countryId, city: scope.city, timeframe: 'all', limit: 50 },
    role === 'organizer' && !!scope.countryId,
  );

  const ready =
    !!userId && (role !== 'city_leader' || city.trim().length > 0) && (role !== 'organizer' || !!eventId);

  const handleAssign = async () => {
    try {
      await assign.mutateAsync({
        userId,
        role,
        countryId: scope.countryId,
        city: role === 'city_leader' ? city.trim() : null,
        eventId: role === 'organizer' ? eventId : null,
      });
      addToast(t('cmSaved'), 'success');
      onClose();
    } catch (err) {
      addToast(errorMessage(err, t), 'error');
    }
  };

  return (
    <CommunityModal
      title={t('cmAssignRole')}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 bg-surface-2 border border-border text-foreground rounded-sm text-xs font-semibold"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            onClick={handleAssign}
            disabled={!ready || assign.isPending}
            className={`flex-1 py-3 ${primaryButtonClass}`}
          >
            {assign.isPending ? <Loader2 size={14} className="animate-spin" /> : <UserPlus size={14} />}
            {t('cmAssignRole')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="text-xs font-bold text-muted-foreground mb-1.5 block">
            {t('cmSelectMember')}
          </label>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('cmSearchMembers')}
            className={`${fieldClass} mb-2`}
          />
          <select
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            className={fieldClass}
            size={6}
          >
            <option value="">—</option>
            {(members ?? []).map((member) => (
              <option key={member.user_id} value={member.user_id}>
                {displayName(member)}{member.city ? ` · ${member.city}` : ''}
              </option>
            ))}
          </select>
        </div>

        {role === 'city_leader' && (
          <div>
            <label className="text-xs font-bold text-muted-foreground mb-1.5 block">{t('city')}</label>
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              disabled={context.role === 'city_leader'}
              className={fieldClass}
            />
          </div>
        )}

        {role === 'organizer' && (
          <div>
            <label className="text-xs font-bold text-muted-foreground mb-1.5 block">
              {t('cmSelectEvent')}
            </label>
            <select value={eventId} onChange={(e) => setEventId(e.target.value)} className={fieldClass}>
              <option value="">—</option>
              {(events ?? []).map((event) => (
                <option key={event.event_id} value={event.event_id}>
                  {event.title} · {event.city}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
    </CommunityModal>
  );
}
