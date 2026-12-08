import React, { useState, useEffect, useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Users, MessageSquare, ChevronDown, ChevronRight, UserPlus, PlusCircle, ArrowRight, Globe } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { formatCount } from '../lib/formatCount';
import { supabase } from '../lib/supabase';
import { useCommunityData } from '../hooks/queries/useCommunity';
import { useMyGroupIds } from '../hooks/useMyGroupIds';
import { Skeleton, CardSkeleton } from '../components/ui/Skeleton';
import { OTHER_DESTINATION_KEY, getDestinationLabel } from '../lib/communityGeo';
import { communityGroupDisplayName } from '../lib/communityGroupLabel';
import { PageHeader } from '../components/ui/PageHeader';
import { CountryFlag } from '../components/ui/CountryFlag';
import '../components/ui/listRows.css';
import { CommunityHelpSection } from '../components/community/CommunityHelpSection';

export function CommunityPage() {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [expandedCountry, setExpandedCountry] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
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
    count === 1 ? t('groupMembersOne') : t('groupMembersMany').replace('{count}', formatCount(count, language));
  const groupsLabel = (count: number) =>
    count === 1 ? t('communityGroupsOne') : t('communityGroupsMany').replace('{count}', formatCount(count, language));

  // Full localized title (nationality + host / Emigrantes Décisivos), after its flag when it has one.
  const getSubGroupLabel = (_countryId: string, group: {
    name: string;
    country_code?: string | null;
    host_country_code?: string | null;
    category?: string | null;
    flag: string;
  }) => {
    const title = communityGroupDisplayName(group, language, t);
    return group.flag ? `${group.flag} ${title}` : title;
  };

  const countriesWithNames = useMemo(() => {
    if (!data?.countries) return [];
    return data.countries.map(c => ({
      ...c,
      name: c.id === OTHER_DESTINATION_KEY ? t('otherCommunities') : getDestinationLabel(c.id, language)
    }));
  }, [data, t, language]);

  const groupMatches = (g: any) => {
    const query = searchQuery.trim().toLowerCase();
    return getSubGroupLabel('', g).toLowerCase().includes(query) || g.name.toLowerCase().includes(query);
  };

  const countryHasSubgroupMatch = (country: { id: string; name: string; subGroups: any[] }) => {
    const query = searchQuery.trim().toLowerCase();
    if (!query || country.name.toLowerCase().includes(query)) return false;
    return country.subGroups.some(groupMatches);
  };

  const renderGroup = (group: any) => {
    const label = getSubGroupLabel('', group);
    const title = communityGroupDisplayName(group, language, t);
    return (
    <div key={group.id} data-testid="community-group-card" className="ui-list-row">
      <span className="ui-list-main">
        <span className="ui-list-title">{label}</span>
        <span className="ui-list-desc flex items-center gap-1"><Users size={12} className="shrink-0" /> {membersLabel(Number(group.member_count || 0))}</span>
      </span>
      <button
        type="button"
        onClick={() => navigate(`/chat-group/${group.id}`, { state: { name: title } })}
        aria-label={myGroupIds.has(group.id) ? (t('groupOpen') || 'Abrir') : t('enterGroup')}
        className={myGroupIds.has(group.id) ? 'ui-pill' : 'ui-pill ui-pill--primary'}
      >
        {myGroupIds.has(group.id)
          ? <><ArrowRight size={14} /><span className="ui-pill-label">{t('groupOpen') || 'Abrir'}</span></>
          : <><UserPlus size={14} /><span className="ui-pill-label">{t('enterGroup')}</span></>}
      </button>
    </div>
  );
  };

  const filteredCountries = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return countriesWithNames;
    return countriesWithNames.filter(c => {
      if (c.name.toLowerCase().includes(query)) return true;
      return c.subGroups.some(groupMatches);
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
        search={{
          open: showSearch,
          value: searchQuery,
          onValueChange: setSearchQuery,
          onOpenChange: setShowSearch,
          placeholder: t('searchGroups'),
          label: t('searchGroups'),
          closeLabel: t('close') || 'Close',
        }}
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

        <section>
          <h2 className="ui-list-heading">{t('countries')}</h2>
          {isLoading ? (
            <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <CardSkeleton key={i} />)}</div>
          ) : (
            <div className="ui-card">
              {filteredCountries.map((country) => {
                const hasPage = /^[A-Z]{2}$/.test(country.id);
                const rowContent = (
                  <>
                    {hasPage
                      ? <CountryFlag code={country.id} emoji={country.flag} size="avatar" />
                      : <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center fs-26 leading-none" aria-hidden="true">{country.flag}</span>}
                    <span className="ui-list-main">
                      <span className="ui-list-title">{country.name}</span>
                      <span className="ui-list-desc">{membersLabel(country.members)} — {groupsLabel(country.groups)}</span>
                    </span>
                  </>
                );
                // A country opens its own page, on its Comunidade tab — its groups and its national
                // leader live there now (the owner, 2026-10-29: "quando se clica no país, abra a página
                // do país"; "o líder nacional ... apenas dentro da página do país, na aba comunidade").
                // While a search matches some of its groups, those groups show under it here too.
                // "Outras comunidades" has no country, so it still opens in place.
                if (hasPage) {
                  const matches = countryHasSubgroupMatch(country) ? country.subGroups.filter(groupMatches) : [];
                  return (
                    <div key={country.id}>
                      <Link to={`/countries/${country.id.toLowerCase()}?tab=comunidade`} className="ui-list-row" data-testid="community-country-row" data-guide="community-country">
                        {rowContent}
                        <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                      </Link>
                      {matches.length > 0 && <div className="community-groups">{matches.map(renderGroup)}</div>}
                    </div>
                  );
                }
                const open = isCountryExpanded(country);
                return (
                  <div key={country.id}>
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setExpandedCountry(expandedCountry === country.id ? null : country.id)}
                      className="ui-list-row"
                    >
                      {rowContent}
                      <ChevronDown className={`ui-list-chevron transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
                    </button>
                    {open && <div className="community-groups">{country.subGroups.map(renderGroup)}</div>}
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
