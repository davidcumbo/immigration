import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Users, Search, MessageSquare, ChevronDown, ChevronUp, UserPlus, Loader2, PlusCircle, X, Crown, Calendar, Clock, ArrowRight } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { useCommunityData } from '../hooks/queries/useCommunity';
import { useMyGroupIds } from '../hooks/useMyGroupIds';
import { Skeleton, CardSkeleton } from '../components/ui/Skeleton';
import { OTHER_DESTINATION_KEY, getDestinationLabel } from '../lib/communityGeo';
import { PageHeader } from '../components/ui/PageHeader';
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
    <div className="mx-auto min-h-screen max-w-6xl bg-background px-4 pb-24 text-foreground sm:px-6 lg:px-8">
      {/* Header */}
      <PageHeader
        backTo="/"
        icon={<Users className="text-accent shrink-0" size={28} />}
        title={t('exploreCommunities')}
        right={isAdmin && (
          <button className="px-8 py-4 bg-cta text-cta-foreground border border-cta font-semibold text-sm rounded-sm hover:opacity-90 transition-all flex items-center gap-3">
            <PlusCircle size={18} /> {t('createNewGroup')}
          </button>
        )}
      />
      <p className="text-sm font-semibold text-muted-foreground mb-6">{t('connectPeopleDesc')}</p>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-20">
        {isLoading ? (
          Array.from({ length: 4 }).map((_, i) => (
            <CardSkeleton key={i} />
          ))
        ) : (
          [
            { label: t('activeGroups'), value: data?.countries.reduce((acc, c) => acc + c.groups, 0).toString(), color: 'text-accent' },
            { label: t('totalMembers'), value: data?.totalUsers.toLocaleString(), color: 'text-accent' },
            { label: t('countries'), value: data?.countries.length.toString(), color: 'text-accent' },
            { label: t('dailyInteractions'), value: '1.2k+', color: 'text-accent' }
          ].map((stat, index) => (
            <motion.div
              key={stat.label}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.1 }}
              className="bg-surface border border-border rounded-sm p-8"
            >
              <div className={`text-2xl font-semibold mb-2 ${stat.color}`}>{stat.value}</div>
              <div className="text-muted-foreground text-sm font-semibold">{stat.label}</div>
            </motion.div>
          ))
        )}
      </div>

      <div className="mb-20">
        <CommunityHelpSection />
      </div>

      <PageFilterBar
        searchValue={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder={t('searchGroups')}
        className="mb-6"
      />

      <div className="space-y-4">
        {isLoading ? (
          Array.from({ length: 6 }).map((_, i) => (
            <CardSkeleton key={i} />
          ))
        ) : (
          filteredCountries.map((country) => (
            <div key={country.id} className="bg-surface border border-border rounded-sm overflow-hidden">
              <button 
                onClick={() => setExpandedCountry(expandedCountry === country.id ? null : country.id)}
                className="w-full p-6 flex items-center justify-between hover:bg-surface-2 transition-colors"
              >
                <div className="flex items-center gap-6">
                  <div className="w-16 h-16 bg-surface rounded-sm flex items-center justify-center text-3xl border border-border">
                    {country.flag}
                  </div>
                  <div className="text-left font-semibold">
                    <h3 className="text-xl font-semibold mb-1 text-foreground">{country.name}</h3>
                    <div className="flex items-center gap-4 text-sm font-semibold text-muted-foreground">
                      <span className="flex items-center gap-1.5"><Users size={14} className="text-accent" /> {membersLabel(country.members)}</span>
                      <span className="flex items-center gap-1.5"><MessageSquare size={14} className="text-accent" /> {groupsLabel(country.groups)}</span>
                    </div>
                  </div>
                </div>
                {/* No "trending" figure here: it was a random number drawn on every load. */}
                <div className="flex items-center gap-4">
                  {isCountryExpanded(country) ? <X size={20} className="text-muted-foreground" /> : <ChevronDown size={24} className="text-muted-foreground" />}
                </div>
              </button>

              <AnimatePresence>
                {isCountryExpanded(country) && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="border-t border-border bg-surface"
                  >
                    {country.leader && (
                      <div className="border-b border-border">
                        <button
                          onClick={() => navigate(`/profile/${country.leader!.id}`)}
                          className="w-full p-4 pb-2 flex items-center gap-4 hover:bg-surface-2 transition-colors text-left"
                        >
                          <Avatar
                            src={country.leader.avatar_url}
                            className="w-12 h-12 rounded-full border border-border shrink-0"
                            iconClassName="w-6 h-6"
                          />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-foreground truncate">{country.leader.full_name || '—'}</p>
                            <p className="text-xs text-muted-foreground flex items-center gap-1.5 mt-0.5">
                              <Crown size={12} className="text-accent" /> {t('officialNationalLeaderBadge')} — {country.name}
                            </p>
                          </div>
                        </button>
                        <div className="px-4 pb-4 pl-20 -mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-muted-foreground">
                          <span className="flex items-center gap-1"><Calendar size={12} className="text-accent" /> {country.eventsOrganized} {t('eventsOrganizedCount')}</span>
                          {country.nextEvent ? (
                            <button
                              onClick={() => navigate(`/eventos/${country.nextEvent!.id}`)}
                              className="flex items-center gap-1 hover:text-accent hover:underline transition-colors"
                            >
                              <Clock size={12} className="text-accent" /> {t('nextCommunityEvent')}: {country.nextEvent.title} · {new Date(country.nextEvent.event_date).toLocaleDateString()}
                            </button>
                          ) : (
                            <span className="opacity-70">{t('noUpcomingCommunityEvent')}</span>
                          )}
                        </div>
                      </div>
                    )}
                    {/* Compact cards (the owner, 2026-10-09: "mais profissional e compacta"): the
                        group's whole name on its own line, then its members and the action as a
                        small pill — about 78px a card instead of 126. Three columns only where a
                        column still holds the count beside "Entrar no Grupo" on one line. */}
                    <div className="grid grid-cols-1 gap-2 p-3 sm:p-4 md:grid-cols-2 2xl:grid-cols-3">
                      {country.subGroups.map((group: any) => {
                        const subGroupLabel = getSubGroupLabel(country.id, group);
                        return (
                          <div key={group.id} data-testid="community-group-card" className="group rounded-sm border border-border bg-surface-2 px-3 py-2.5 transition-colors hover:border-accent/30">
                            <h4 className="mb-0 text-foreground transition-colors group-hover:text-accent">{subGroupLabel}</h4>
                            <div className="mt-1.5 flex items-center justify-between gap-3">
                              <span className="flex min-w-0 items-center gap-1 text-xs font-semibold text-muted-foreground">
                                <Users size={12} className="shrink-0 text-accent" />
                                <span className="truncate">{membersLabel(Number(group.member_count || 0))}</span>
                              </span>
                              <button
                                onClick={() => navigate(`/chat-group/${group.id}`, { state: { name: group.name } })}
                                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-cta bg-cta px-3.5 font-bold text-cta-foreground transition-opacity hover:opacity-90 active:scale-95"
                              >
                                {myGroupIds.has(group.id)
                                  ? <><ArrowRight size={14} /> {t('groupOpen') || 'Abrir'}</>
                                  : <><UserPlus size={14} /> {t('enterGroup')}</>}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
