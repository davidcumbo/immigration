import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Users, MessageSquare, Pin, AlertCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { cn } from '../lib/utils';
import { motion, AnimatePresence } from 'motion/react';
import { CardSkeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import '../components/ui/listRows.css';
import { UiEmptyState } from '../components/ui/Surface';
import { fetchMemberGroups, type MemberGroup } from '../lib/memberGroups';
import { communityGroupDisplayName } from '../lib/communityGroupLabel';

/** Columns this page shows — include codes so titles can localize without a second read. */
const MY_GROUP_COLUMNS = 'id, name, flag, host_country_code, country_code, category, system_key';

export default function MyGroups() {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const [searchQuery, setSearchQuery] = React.useState('');
  const [showSearch, setShowSearch] = React.useState(false);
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

  const { data: groups, isLoading, error } = useQuery<MemberGroup[]>({
    queryKey: ['my-groups', user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      if (!user?.id) return [];

      try {
        // The groups the user is in (one request, each group embedded) and the ones they created.
        const [joinedGroups, { data: createdData, error: createdError }] = await Promise.all([
          fetchMemberGroups(user.id).catch((memberError): MemberGroup[] => {
            console.warn('Error fetching group_members in MyGroups:', memberError);
            return [];
          }),
          supabase
            .from('community_groups')
            .select(MY_GROUP_COLUMNS)
            .eq('created_by', user.id),
        ]);

        if (createdError) console.warn('Error fetching created groups in MyGroups:', createdError);
        const createdGroups = ((createdData as Array<MemberGroup & { system_key?: string | null }>) || [])
          .filter((group) => group && group.id && !(group as { system_key?: string | null }).system_key);

        // Combine unique groups
        const map = new Map<string, MemberGroup>();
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

  // One flat list: pinned first (pin order), then the rest by name. Search matches group name only.
  const visibleGroups = React.useMemo(() => {
    const list = groups ?? [];
    const pinRank = (id: string) => {
      const rank = pinnedIds.indexOf(id);
      return rank === -1 ? Number.POSITIVE_INFINITY : rank;
    };
    const sorted = [...list].sort((a, b) => {
      const pa = pinRank(a.id);
      const pb = pinRank(b.id);
      if (pa !== pb) return pa - pb;
      return a.name.localeCompare(b.name, 'pt', { sensitivity: 'base' });
    });
    const query = searchQuery.trim().toLowerCase();
    if (!query) return sorted;
    return sorted.filter((group) => {
      const title = communityGroupDisplayName(group, language, t).toLowerCase();
      return title.includes(query) || group.name.toLowerCase().includes(query);
    });
  }, [groups, pinnedIds, searchQuery, language, t]);

  return (
    <div className="ui-page min-h-screen bg-background text-foreground pb-20">
      <div className="max-w-2xl mx-auto px-1 sm:px-4">
        <PageHeader
          backTo="/"
          title={t('myGroups')}
          search={{
            open: showSearch,
            value: searchQuery,
            onValueChange: setSearchQuery,
            onOpenChange: setShowSearch,
            placeholder: t('searchGroups') || 'Search your groups...',
            label: t('search') || 'Search',
            closeLabel: t('close') || 'Close',
          }}
        />
        <p className="ui-page-lead mb-2 flex items-center gap-1.5 text-sm font-semibold text-muted-foreground">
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

        {isLoading ? (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {[1, 2, 3, 4].map(i => (
              <CardSkeleton key={i} />
            ))}
          </div>
        ) : error ? (
          <UiEmptyState icon={<Users size={26} />} title={t('errorLoadingYourGroups')} />
        ) : visibleGroups.length === 0 ? (
          <UiEmptyState
            icon={<Users size={26} />}
            title={searchQuery ? t('noGroupsFound') : t('noGroupsJoined')}
            action={!searchQuery && (
              <Link to="/community" className="ui-pill ui-pill--primary" data-guide="groups-explore">{t('exploreCommunities')}</Link>
            )}
          />
        ) : (
          <div className="ui-card" data-guide="groups-list" data-testid="my-groups-list">
            {visibleGroups.map((group) => {
              const isPinned = pinnedIds.includes(group.id);
              const pinLabel = isPinned ? 'Desfixar grupo' : 'Fixar grupo no topo (máx 4)';
              const groupTitle = communityGroupDisplayName(group, language, t);
              return (
                <Link
                  key={group.id}
                  to={`/chat-group/${group.id}`}
                  state={{ name: groupTitle }}
                  data-testid="my-group-card"
                  className="ui-list-row"
                >
                  <span className="my-group-flag" aria-hidden="true">{group.flag || '🌍'}</span>
                  <span className="ui-list-main">
                    <span className="ui-list-title">{groupTitle}</span>
                    <span className={cn('ui-list-desc flex items-center gap-1.5', isPinned && 'text-accent')}>
                      {isPinned ? <Pin size={12} className="shrink-0" /> : <MessageSquare size={12} className="shrink-0" />}
                      <span className="truncate">{isPinned ? t('pinned') : t('clickToChat')}</span>
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={(e) => togglePin(group.id, e)}
                    title={pinLabel}
                    aria-label={pinLabel}
                    aria-pressed={isPinned}
                    className={cn('ui-control', isPinned && 'ui-control--primary')}
                  >
                    <Pin size={16} className={cn(isPinned && 'fill-black')} />
                  </button>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
