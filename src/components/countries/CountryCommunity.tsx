import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Crown, UserPlus, Users } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useCommunityData } from '../../hooks/queries/useCommunity';
import { useMyGroupIds } from '../../hooks/useMyGroupIds';
import { Avatar } from '../Avatar';
import { Skeleton } from '../ui/Skeleton';
import { fill, type CountryGuideText } from '../../lib/countryGuide';
import { formatCount } from '../../lib/formatCount';
import { communityGroupDisplayName } from '../../lib/communityGroupLabel';
import '../ui/listRows.css';

interface CommunityGroupRow {
  id: string;
  name: string;
  flag?: string | null;
  member_count?: number | null;
  country_code?: string | null;
  host_country_code?: string | null;
  category?: string | null;
}

/**
 * A country's "Comunidade" tab (the owner, 2026-10-29: "deve ter todos grupos de Portugal que
 * existe na comunidade, Angolanos em Portugal e mais…"): every Comunidade group whose destination
 * is this country, its national leader, and a way into each group.
 *
 * It reads what the Comunidade page reads — the same query and cache (useCommunityData), where a
 * group's country is its community_groups.host_country_code — so the two pages always list the
 * same groups, and no new database read is added. Mounted only when the tab is opened.
 */
export function CountryCommunity({ code, countryName, text }: { code: string; countryName: string; text: CountryGuideText }) {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const { data, isLoading, isError } = useCommunityData();
  const myGroupIds = useMyGroupIds();

  const membersLabel = (count: number) =>
    count === 1 ? t('groupMembersOne') : t('groupMembersMany').replace('{count}', formatCount(count, language));
  const groupsLabel = (count: number) =>
    count === 1 ? t('communityGroupsOne') : t('communityGroupsMany').replace('{count}', formatCount(count, language));

  if (isLoading) {
    return (
      <div className="ui-card" aria-busy="true">
        {[0, 1, 2].map((row) => (
          <div key={row} className="ui-list-row"><Skeleton className="h-10 w-full" /></div>
        ))}
      </div>
    );
  }

  const community = data?.countries.find((country) => country.id === code);
  const groups = [...((community?.subGroups ?? []) as CommunityGroupRow[])].sort(
    (a, b) => Number(b.member_count || 0) - Number(a.member_count || 0) || a.name.localeCompare(b.name, language),
  );

  if (isError || !community || groups.length === 0) {
    return (
      <div className="ui-card">
        <div className="ui-list-row">
          <Users className="ui-list-icon" aria-hidden="true" />
          <span className="ui-list-main">
            <span className="ui-list-title">{fill(isError ? text.communityError : text.communityEmpty, { country: countryName })}</span>
            <span className="ui-list-desc">{text.communityEmptyHint}</span>
          </span>
        </div>
        <Link to="/community" className="ui-list-row country-community-all">{text.communitySeeAll}</Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="country-note" aria-live="polite">
        {groupsLabel(community.groups)} · {membersLabel(community.members)}
      </p>

      {community.leader && (
        <div className="ui-card">
          <button type="button" onClick={() => navigate(`/profile/${community.leader!.id}`)} className="ui-list-row">
            <Avatar src={community.leader.avatar_url} userId={community.leader.id} className="h-10 w-10 shrink-0 rounded-full" iconClassName="h-5 w-5" />
            <span className="ui-list-main">
              <span className="ui-list-title">{community.leader.full_name || '—'}</span>
              <span className="ui-list-desc flex items-center gap-1.5"><Crown size={12} className="text-accent" aria-hidden="true" /> {t('officialNationalLeaderBadge')}</span>
              <span className="ui-list-desc">
                {community.eventsOrganized} {t('eventsOrganizedCount')}
                {community.nextEvent
                  ? <> — {t('nextCommunityEvent')}: {community.nextEvent.title}, {new Date(community.nextEvent.event_date).toLocaleDateString(language)}</>
                  : <> — {t('noUpcomingCommunityEvent')}</>}
              </span>
            </span>
          </button>
        </div>
      )}

      <ul className="ui-card" aria-label={fill(text.communityGroupsOf, { country: countryName })}>
        {groups.map((group) => {
          const mine = myGroupIds.has(group.id);
          const groupTitle = communityGroupDisplayName(group, language, t);
          return (
            <li key={group.id} className="ui-list-row" data-testid="country-community-group">
              <span className="my-group-flag" aria-hidden="true">{group.flag || '🌍'}</span>
              <span className="ui-list-main">
                <span className="ui-list-title">{groupTitle}</span>
                <span className="ui-list-desc flex items-center gap-1"><Users size={12} className="shrink-0" aria-hidden="true" /> {membersLabel(Number(group.member_count || 0))}</span>
              </span>
              <button
                type="button"
                onClick={() => navigate(`/chat-group/${group.id}`, { state: { name: groupTitle } })}
                data-guide="country-group-enter"
                aria-label={mine ? (t('groupOpen') || 'Abrir') : t('enterGroup')}
                className={mine ? 'ui-pill' : 'ui-pill ui-pill--primary'}
              >
                {mine ? <><ArrowRight size={14} /><span className="ui-pill-label">{t('groupOpen') || 'Abrir'}</span></> : <><UserPlus size={14} /><span className="ui-pill-label">{t('enterGroup')}</span></>}
              </button>
            </li>
          );
        })}
      </ul>

      <Link to="/community" className="ui-list-link">{text.communitySeeAll}</Link>
    </div>
  );
}
