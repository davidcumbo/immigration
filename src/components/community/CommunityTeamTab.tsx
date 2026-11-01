import React, { useMemo, useState } from 'react';
import { Crown } from 'lucide-react';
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
import { UiEmptyState, UiField } from '../ui/Surface';
import { CommunityModal } from './CommunityModal';
import type { CommunityTabProps } from './types';
import {
  Badge, EmptyState, ListRow, PersonLead, RoleBadge, RowsSkeleton, SectionCard,
  dangerButtonClass, displayName, errorMessage, formatDate, primaryButtonClass, secondaryButtonClass,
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
  const past = rows.filter((row) => row.status !== 'active');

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

  if (!scope.countryId) return <UiEmptyState icon={<Crown size={26} />} title={t('cmSelectCountry')} />;

  return (
    <div className="ui-list-page">
      {assignable.length > 0 && (
        <section className="ui-card">
          {assignable.map((role) => (
            <ListRow key={role} title={`${t('cmAssignRole')}: ${roleLabels[role]}`} onClick={() => setAssigning(role)} />
          ))}
        </section>
      )}

      <SectionCard title={t('cmTabTeam')}>
        {isLoading ? (
          <RowsSkeleton rows={3} />
        ) : error ? (
          <EmptyState message={t('cmForbidden')} />
        ) : active.length === 0 ? (
          <EmptyState message={t('cmNoTeamYet')} />
        ) : (
          active.map((row) => (
            <ListRow
              key={`${row.user_id}-${row.role}-${row.event_id ?? ''}`}
              lead={<PersonLead url={row.avatar_url} />}
              title={displayName(row)}
              hints={[`${row.event_title || row.city || '—'} · ${formatDate(row.assigned_at)}`]}
              badges={<RoleBadge role={row.role} label={roleLabels[row.role] || row.role} />}
              onClick={assignable.includes(row.role as AssignableRole) ? () => setConfirmRevoke(row) : undefined}
            />
          ))
        )}
      </SectionCard>

      {past.length > 0 && (
        <SectionCard title={t('cmRoleHistory')}>
          {past.map((row, index) => (
            <ListRow
              key={index}
              title={displayName(row)}
              hints={[`${roleLabels[row.role] || row.role} · ${formatDate(row.assigned_at)}${row.revoked_at ? ` → ${formatDate(row.revoked_at)}` : ''}`]}
              badges={<Badge tone="muted">{row.status}</Badge>}
            />
          ))}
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
              <button type="button" onClick={() => setConfirmRevoke(null)} className={secondaryButtonClass}>
                {t('cancel')}
              </button>
              <button
                type="button"
                onClick={handleRevoke}
                disabled={revoke.isPending}
                className={dangerButtonClass}
              >
                {t('cmRevokeRole')}
              </button>
            </>
          }
        >
          <p className="ui-row-title mb-2">{displayName(confirmRevoke)}</p>
          <p className="ui-row-desc">{t('cmRevokeNote')}</p>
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
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            {t('cancel')}
          </button>
          <button
            type="button"
            onClick={handleAssign}
            disabled={!ready || assign.isPending}
            className={primaryButtonClass}
          >
            {t('cmAssignRole')}
          </button>
        </>
      }
    >
      <section className="ui-card">
        <UiField label={t('cmSelectMember')}>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('cmSearchMembers')}
          />
        </UiField>
        <UiField label={t('cmMember')}>
          <select value={userId} onChange={(e) => setUserId(e.target.value)} size={6}>
            <option value="">—</option>
            {(members ?? []).map((member) => (
              <option key={member.user_id} value={member.user_id}>
                {displayName(member)}{member.city ? ` · ${member.city}` : ''}
              </option>
            ))}
          </select>
        </UiField>
        {role === 'city_leader' && (
          <UiField label={t('city')}>
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              disabled={context.role === 'city_leader'}
            />
          </UiField>
        )}
        {role === 'organizer' && (
          <UiField label={t('cmSelectEvent')}>
            <select value={eventId} onChange={(e) => setEventId(e.target.value)}>
              <option value="">—</option>
              {(events ?? []).map((event) => (
                <option key={event.event_id} value={event.event_id}>
                  {event.title} · {event.city}
                </option>
              ))}
            </select>
          </UiField>
        )}
      </section>
    </CommunityModal>
  );
}
