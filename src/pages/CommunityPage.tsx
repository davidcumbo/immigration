import React, { useState, useEffect, useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Users, MessageSquare, ChevronDown, ChevronRight, UserPlus, PlusCircle, Crown, ArrowRight, Globe } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { useCommunityData } from '../hooks/queries/useCommunity';
import { useMyGroupIds } from '../hooks/useMyGroupIds';
import { Skeleton, CardSkeleton } from '../components/ui/Skeleton';
import { OTHER_DESTINATION_KEY, getDestinationLabel } from '../lib/communityGeo';
import { PageHeader } from '../components/ui/PageHeader';
import '../components/ui/listRows.css';
import { PageFilterBar } from '../components/ui/PageFilters';
import { Avatar } from '../components/Avatar';
import { CommunityHelpSection } from '../components/community/CommunityHelpSection';

export function CommunityPage() {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [expandedCountry, setExpandedCountry] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);

  const { data, isLoading } = useCommunityData();
  // The groups this person already belongs to: theirs say "Abrir", the rest "Entrar no grupo".
  const myGroupIds = useMyGroupIds();

  // Every community_help_* notification was minted with a '?help=<id>' deep
  // link before the dedicated /ajuda-comunidade/:id detail page existed.
  // Redirecting here keeps every already-sent notification working forever
  // instead of requiring a second migration to rewrite their stored link_path.
  useEffect(() => {
    const helpId = searchParams.get('help');
    if (helpId) navigate(`/ajuda-comunidade/${helpId}`, { replace: true });
  }, [searchParams, navigate]);

  useEffect(() => {
    const checkAdmin = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (session) {
        const { data } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', session.user.id)
          .single();
        if (data?.role === 'admin') setIsAdmin(true);
      }
    };
    checkAdmin();
  }, []);

  // "1 membro", "12 membros" — never "1 membros" — in the reader's own number format.
  const membersLabel = (count: number) =>
    count === 1 ? t('groupMembersOne') : t('groupMembersMany').replace('{count}', count.toLocaleString(language));
  const groupsLabel = (count: number) =>
    count === 1 ? t('communityGroupsOne') : t('communityGroupsMany').replace('{count}', count.toLocaleString(language));

  // A group is shown by its whole name, as the table has it — "Angolanos em Portugal", not
  // "Angolanos" (the owner, 2026-10-09) — after its flag when it has one.
  const getSubGroupLabel = (_countryId: string, group: { name: string; country_code: string; flag: string }) =>
    group.flag ? `${group.flag} ${group.name}` : group.name;

  const countriesWithNames = useMemo(() => {
    if (!data?.countries) return [];
    return data.countries.map(c => ({
      ...c,
      name: c.id === OTHER_DESTINATION_KEY ? t('otherCommunities') : getDestinationLabel(c.id)
    }));
  }, [data, t]);

  const countryHasSubgroupMatch = (country: { id: string; name: string; subGroups: any[] }) => {
    const query = searchQuery.trim().toLowerCase();
    if (!query || country.name.toLowerCase().includes(query)) return false;
    return country.subGroups.some((g: any) => {
      const label = getSubGroupLabel(country.id, g);
      return label.toLowerCase().includes(query) || g.name.toLowerCase().includes(query);
    });
  };

  const filteredCountries = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return countriesWithNames;
    return countriesWithNames.filter(c => {
      if (c.name.toLowerCase().includes(query)) return true;
      return c.subGroups.some((g: any) => {
        const label = getSubGroupLabel(c.id, g);
        return label.toLowerCase().includes(query) || g.name.toLowerCase().includes(query);
      });
    });
  }, [countriesWithNames, searchQuery]);

  const isCountryExpanded = (country: { id: string; name: string; subGroups: any[] }) =>
    expandedCountry === country.id || (expandedCountry === null && countryHasSubgroupMatch(country));

  return (
    // One column of lists like a phone's settings (the owner, 2026-10-24): the numbers, the help
    // section, then every community — open one and its groups are rows with their action.
    <div className="mx-auto min-h-screen max-w-2xl bg-background px-1 pb-24 text-foreground sm:px-4">
      <PageHeader
        backTo="/"
        title={t('exploreCommunities')}
        right={isAdmin && (
          <button type="button" className="ui-control" aria-label={t('createNewGroup')}>
            <PlusCircle size={20} />
          </button>
        )}
      />
      <div className="ui-list-page">
        <section>
          <h2 className="ui-list-heading">{t('hubStatistics')}</h2>
          <div className="ui-card">
            {[
              { label: t('activeGroups'), value: data?.countries.reduce((acc, c) => acc + c.groups, 0).toLocaleString(), icon: MessageSquare },
              { label: t('totalMembers'), value: data?.totalUsers.toLocaleString(), icon: Users },
              { label: t('countries'), value: data?.countries.length.toLocaleString(), icon: Globe },
            ].map((stat, index) => (
              <div key={index} className="ui-list-row">
                <stat.icon className="ui-list-icon" aria-hidden="true" />
                <span className="ui-list-main ui-list-title">{stat.label}</span>
                <span className="ui-list-value">{isLoading ? '…' : stat.value ?? '—'}</span>
              </div>
            ))}
          </div>
        </section>

        <CommunityHelpSection />

        <PageFilterBar
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={t('searchGroups')}
        />

        <section>
          <h2 className="ui-list-heading">{t('countries')}</h2>
          {isLoading ? (
            <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <CardSkeleton key={i} />)}</div>
          ) : (
            <div className="ui-card">
              {filteredCountries.map((country) => {
                const open = isCountryExpanded(country);
                return (
                  <div key={country.id}>
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setExpandedCountry(expandedCountry === country.id ? null : country.id)}
                      className="ui-list-row"
                    >
                      <span className="my-group-flag" aria-hidden="true">{country.flag}</span>
                      <span className="ui-list-main">
                        <span className="ui-list-title">{country.name}</span>
                        <span className="ui-list-desc">{membersLabel(country.members)} — {groupsLabel(country.groups)}</span>
                      </span>
                      <ChevronDown className={`ui-list-chevron transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
                    </button>
                    {open && (
                      <div className="community-groups">
                        {/* The country's own page on Destinos (the owner, 2026-10-29: "a página do país
                            deve estar ligada com este nome") — its facts, guide and these same groups. */}
                        {/^[A-Z]{2}$/.test(country.id) && (
                          <Link to={`/countries/${country.id.toLowerCase()}`} className="ui-list-row" data-testid="community-country-page">
                            <Globe className="ui-list-icon ui-list-icon--accent" aria-hidden="true" />
                            <span className="ui-list-main">
                              <span className="ui-list-title font-semibold">{t('communityCountryPage').replace('{country}', country.name)}</span>
                              <span className="ui-list-desc">{t('communityCountryPageDesc')}</span>
                            </span>
                            <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                          </Link>
                        )}
                        {country.leader && (
                          <button type="button" onClick={() => navigate(`/profile/${country.leader!.id}`)} className="ui-list-row">
                            <Avatar src={country.leader.avatar_url} className="w-10 h-10 rounded-full shrink-0" iconClassName="w-5 h-5" />
                            <span className="ui-list-main">
                              <span className="ui-list-title">{country.leader.full_name || '—'}</span>
                              <span className="ui-list-desc flex items-center gap-1.5"><Crown size={12} className="text-accent" /> {t('officialNationalLeaderBadge')}</span>
                              <span className="ui-list-desc">
                                {country.eventsOrganized} {t('eventsOrganizedCount')}
                                {country.nextEvent
                                  ? <> — {t('nextCommunityEvent')}: {country.nextEvent.title}, {new Date(country.nextEvent.event_date).toLocaleDateString()}</>
                                  : <> — {t('noUpcomingCommunityEvent')}</>}
                              </span>
                            </span>
                          </button>
                        )}
                        {country.subGroups.map((group: any) => {
                          const subGroupLabel = getSubGroupLabel(country.id, group);
                          return (
                            <div key={group.id} data-testid="community-group-card" className="ui-list-row">
                              <span className="ui-list-main">
                                <span className="ui-list-title">{subGroupLabel}</span>
                                <span className="ui-list-desc flex items-center gap-1"><Users size={12} className="shrink-0" /> {membersLabel(Number(group.member_count || 0))}</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => navigate(`/chat-group/${group.id}`, { state: { name: group.name } })}
                                className={myGroupIds.has(group.id) ? 'ui-pill ui-pill--keep-label' : 'ui-pill ui-pill--primary ui-pill--keep-label'}
                              >
                                {myGroupIds.has(group.id)
                                  ? <><ArrowRight size={14} /> {t('groupOpen') || 'Abrir'}</>
                                  : <><UserPlus size={14} /> {t('enterGroup')}</>}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
