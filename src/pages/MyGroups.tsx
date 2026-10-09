import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Users, MessageSquare, Search, Pin, AlertCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { cn } from '../lib/utils';
import { motion, AnimatePresence } from 'motion/react';
import { CardSkeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { PageFilterBar } from '../components/ui/PageFilters';
import { UiEmptyState } from '../components/ui/Surface';
import { CountryFlag } from '../components/ui/CountryFlag';
import { OTHER_DESTINATION_KEY } from '../lib/communityGeo';
import { sectionsByDestination } from '../lib/groupsByDestination';
import { useNationalLeaders } from '../hooks/useNationalLeaders';
import { NationalLeaderCard } from '../components/community/NationalLeaderCard';

/** The columns the page shows — host_country_code puts each group under its destination country. */
const MY_GROUP_COLUMNS = 'id, name, flag, host_country_code';

interface CommunityGroup {
  id: string;
  name: string;
  flag: string | null;
  host_country_code: string | null;
}

export default function MyGroups() {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const [searchQuery, setSearchQuery] = React.useState('');
  const getStorageKey = (userId?: string) => userId ? `pinned_group_ids_${userId}` : 'pinned_group_ids';

  const [pinnedIds, setPinnedIds] = React.useState<string[]>(() => {
    try {
      if (!user?.id) return [];
      const saved = localStorage.getItem(getStorageKey(user.id));
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  React.useEffect(() => {
    if (!user?.id) {
      setPinnedIds([]);
      return;
    }
    try {
      const saved = localStorage.getItem(getStorageKey(user.id));
      setPinnedIds(saved ? JSON.parse(saved) : []);
    } catch {
      setPinnedIds([]);
    }
  }, [user?.id]);
  const [notice, setNotice] = React.useState<string | null>(null);

  const { data: groups, isLoading, error } = useQuery<CommunityGroup[]>({
    queryKey: ['my-groups', user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      if (!user?.id) return [];

      try {
        // 1. Fetch group IDs where user is a member
        const { data: memberData, error: memberError } = await supabase
          .from('group_members')
          .select('group_id')
          .eq('user_id', user.id);

        if (memberError) console.warn('Error fetching group_members in MyGroups:', memberError);

        // 2. Fetch groups created by the user
        const { data: createdData, error: createdError } = await supabase
          .from('community_groups')
          .select(MY_GROUP_COLUMNS)
          .eq('created_by', user.id);

        if (createdError) console.warn('Error fetching created groups in MyGroups:', createdError);

        const memberGroupIds = (memberData?.map(m => m.group_id).filter(Boolean) as string[]) || [];
        const createdGroups = (createdData as CommunityGroup[]) || [];

        // Determine which member group IDs are not yet in createdGroups
        const missingIds = memberGroupIds.filter(id => !createdGroups.some(g => g.id === id));

        let joinedGroups: CommunityGroup[] = [];
        if (missingIds.length > 0) {
          const { data: fetchedJoined, error: joinedError } = await supabase
            .from('community_groups')
            .select(MY_GROUP_COLUMNS)
            .in('id', missingIds);

          if (joinedError) console.warn('Error fetching missing joined groups:', joinedError);
          if (fetchedJoined) joinedGroups = fetchedJoined as CommunityGroup[];
        }

        // Combine unique groups
        const map = new Map<string, CommunityGroup>();
        [...createdGroups, ...joinedGroups].forEach(g => {
          if (g && g.id) map.set(g.id, g);
        });

        return Array.from(map.values());
      } catch (err) {
        console.error('Failed to fetch user groups:', err);
        return [];
      }
    },
    staleTime: 2 * 60 * 1000,
    retry: 1,
  });

  const togglePin = (groupId: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const key = getStorageKey(user?.id);
    if (pinnedIds.includes(groupId)) {
      const updated = pinnedIds.filter(id => id !== groupId);
      setPinnedIds(updated);
      localStorage.setItem(key, JSON.stringify(updated));
      setNotice(null);
    } else {
      if (pinnedIds.length >= 4) {
        setNotice('Você só pode fixar no máximo 4 grupos no topo.');
        setTimeout(() => setNotice(null), 4000);
        return;
      }
      const updated = [...pinnedIds, groupId];
      setPinnedIds(updated);
      localStorage.setItem(key, JSON.stringify(updated));
      setNotice(null);
    }
  };

  // By destination country, as the Comunidade page organizes every group (the owner, 2026-10-09:
  // "por país (país de destino)"); pinned groups — and their country — first. The search keeps a
  // whole country when its name matches ("Portugal"), otherwise the groups whose name does.
  const allSections = React.useMemo(() => sectionsByDestination(groups ?? [], pinnedIds), [groups, pinnedIds]);
  // Each country's HIMMIH national leader, as on the Comunidade page (the owner, 2026-10-09:
  // "aparece sempre o líder nacional da HIMMIH") — for every country here, whatever the search.
  const leaders = useNationalLeaders(allSections.map((section) => section.key));
  const sections = React.useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return allSections;
    return allSections
      .map((section) => {
        const countryName = section.key === OTHER_DESTINATION_KEY ? t('otherCommunities') : section.label;
        if (countryName.toLowerCase().includes(query)) return section;
        return { ...section, groups: section.groups.filter((group) => group.name.toLowerCase().includes(query)) };
      })
      .filter((section) => section.groups.length > 0);
  }, [allSections, searchQuery, t]);
  const groupsCountLabel = (count: number) =>
    count === 1 ? t('communityGroupsOne') : t('communityGroupsMany').replace('{count}', count.toLocaleString(language));

  return (
    <div className="ui-page min-h-screen bg-background text-foreground pb-20">
      <div className="max-w-4xl mx-auto px-1 sm:px-4">
        {/* Header */}
        <PageHeader
          backTo="/"
          icon={<Users className="text-accent shrink-0" size={28} />}
          title={t('myGroups')}
        />
        <p className="mb-6 flex items-center gap-1.5 text-sm font-semibold text-muted-foreground">
          <span>{groups?.length || 0} {t('groupsJoined')}</span>
          <span className="text-accent font-bold">• {pinnedIds.length}/4 {t('pinnedUpper')}</span>
        </p>

        {/* Notice alert when exceeding max pin limit */}
        <AnimatePresence>
          {notice && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="mb-6 p-4 rounded-sm bg-accent/10 border border-accent/30 text-accent text-xs font-semibold flex items-center justify-between"
            >
              <div className="flex items-center gap-2">
                <AlertCircle size={18} />
                <span>{notice}</span>
              </div>
              <button 
                onClick={() => setNotice(null)}
                className="text-xs font-bold hover:underline ml-4"
              >
                OK
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        <PageFilterBar
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={t('searchGroups') || 'Search your groups...'}
          className="mb-6"
        />

        {/* The groups, by destination country */}
        {isLoading ? (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {[1, 2, 3, 4].map(i => (
              <CardSkeleton key={i} />
            ))}
          </div>
        ) : error ? (
          <UiEmptyState icon={<Users size={26} />} title={t('errorLoadingYourGroups')} />
        ) : sections.length === 0 ? (
          <UiEmptyState
            icon={<Users size={26} />}
            title={searchQuery ? t('noGroupsFound') : t('noGroupsJoined')}
            action={!searchQuery && (
              <Link to="/community" className="ui-pill ui-pill--primary">{t('exploreCommunities')}</Link>
            )}
          />
        ) : (
          <div className="space-y-8">
            {sections.map((section) => {
              const isOther = section.key === OTHER_DESTINATION_KEY;
              const headingId = `my-groups-country-${section.key}`;
              return (
                <section key={section.key} aria-labelledby={headingId} data-testid="my-groups-country">
                  <h2 id={headingId} className="mb-3 flex items-center gap-2 text-base font-bold text-foreground">
                    {isOther
                      ? <span aria-hidden="true" className="shrink-0 leading-none">{section.flag}</span>
                      : <CountryFlag code={section.key} emoji={section.flag} />}
                    <span className="min-w-0 truncate">{isOther ? t('otherCommunities') : section.label}</span>
                    <span className="ml-auto shrink-0 text-xs font-semibold text-muted-foreground">{groupsCountLabel(section.groups.length)}</span>
                  </h2>
                  {!isOther && leaders[section.key] && (
                    <NationalLeaderCard leader={leaders[section.key]} countryName={section.label} />
                  )}
                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                    {section.groups.map((group, index) => {
                      const isPinned = pinnedIds.includes(group.id);
                      return (
                        <motion.div
                          key={group.id}
                          layout
                          initial={{ opacity: 0, y: 20 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: index * 0.03 }}
                        >
                          <Link 
                            to={`/chat-group/${group.id}`}
                            state={{ name: group.name }}
                            className={cn(
                              "block p-6 bg-surface border rounded-sm transition-all group relative overflow-hidden",
                              isPinned 
                                ? "border-accent/60 bg-accent/5 hover:bg-accent/10" 
                                : "border-border hover:border-accent/30 hover:bg-surface-2"
                            )}
                          >
                            {isPinned && (
                              <div className="absolute top-2 left-2 bg-accent text-accent-foreground text-xs font-semibold px-2 py-0.5 rounded-sm flex items-center gap-1 z-10">
                                <Pin size={10} className="fill-black" />
                                <span>{t('pinned')}</span>
                              </div>
                            )}

                            <div className="flex items-center gap-4 relative z-10 mt-2">
                              <div className="w-14 h-14 rounded-sm bg-surface-2 border border-border flex items-center justify-center text-2xl shrink-0 group-hover:scale-105 transition-transform duration-500">
                                {group.flag || '🌍'}
                              </div>
                              <div className="flex-1 min-w-0">
                                <h3 className="text-md font-semibold text-foreground group-hover:text-accent transition-colors truncate">
                                  {group.name}
                                </h3>
                                <div className="text-muted-foreground text-xs font-semibold opacity-80 mt-1 flex items-center gap-1.5">
                                  <MessageSquare size={12} className="text-accent" />
                                  <span>{t('clickToChat')}</span>
                                </div>
                              </div>

                              {/* Pin button */}
                              <button
                                onClick={(e) => togglePin(group.id, e)}
                                title={isPinned ? "Desfixar grupo" : "Fixar grupo no topo (máx 4)"}
                                className={cn(
                                  "p-2.5 rounded-sm border transition-all z-20 shrink-0",
                                  isPinned 
                                    ? "bg-cta text-cta-foreground border-cta hover:opacity-90" 
                                    : "bg-surface-2 text-slate-400 hover:text-foreground hover:bg-foreground/10 border-border"
                                )}
                              >
                                <Pin size={16} className={cn(isPinned && "fill-black")} />
                              </button>
                            </div>
                          </Link>
                        </motion.div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
