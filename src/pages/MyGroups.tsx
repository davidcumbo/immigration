import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Users, MessageSquare, ArrowLeft, Search, Pin, AlertCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { cn } from '../lib/utils';
import { motion, AnimatePresence } from 'motion/react';
import { CardSkeleton } from '../components/ui/Skeleton';

interface CommunityGroup {
  id: string;
  name: string;
  description: string | null;
  flag: string | null;
  member_count: number;
  created_at: string;
}

export default function MyGroups() {
  const { t } = useLanguage();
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
          .select('id, name, description, flag, member_count, created_at')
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
            .select('id, name, description, flag, member_count, created_at')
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

  const filteredGroups = groups?.filter(group => 
    group.name.toLowerCase().includes(searchQuery.toLowerCase())
  ) || [];

  const sortedGroups = React.useMemo(() => {
    return [...filteredGroups].sort((a, b) => {
      const aPinned = pinnedIds.includes(a.id);
      const bPinned = pinnedIds.includes(b.id);
      if (aPinned && !bPinned) return -1;
      if (!aPinned && bPinned) return 1;
      if (aPinned && bPinned) {
        return pinnedIds.indexOf(a.id) - pinnedIds.indexOf(b.id);
      }
      return 0;
    });
  }, [filteredGroups, pinnedIds]);

  return (
    <div className="min-h-screen bg-[#0a0a0b] text-white pb-20">
      <div className="max-w-4xl mx-auto px-4 pt-12">
        {/* Header */}
        <div className="flex items-center justify-between mb-8 border-b border-[#343536] pb-8">
          <div className="flex items-center gap-4">
            <Link 
              to="/" 
              className="p-2 hover:bg-white/5 rounded-sm transition-colors text-slate-400 hover:text-white"
            >
              <ArrowLeft size={24} />
            </Link>
            <div>
              <h1 className="text-[15px] font-black uppercase tracking-widest flex items-center gap-3 italic text-white">
                <Users className="text-[#1d9bf0]" size={28} />
                {t('myGroups')}
              </h1>
              <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest italic mt-2 flex items-center gap-3">
                <span>{groups?.length || 0} {t('groupsJoined')}</span>
                <span className="text-[#1d9bf0] font-bold">• {pinnedIds.length}/4 FIXADOS</span>
              </p>
            </div>
          </div>
        </div>

        {/* Notice alert when exceeding max pin limit */}
        <AnimatePresence>
          {notice && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="mb-6 p-4 rounded-sm bg-[#1d9bf0]/10 border border-[#1d9bf0]/30 text-[#1d9bf0] text-xs font-black uppercase tracking-widest flex items-center justify-between italic"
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

        {/* Search Bar */}
        <div className="relative mb-8 max-w-md">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-[#818384]" size={20} />
          <input 
            type="text"
            placeholder={t('searchGroups') || "Search your groups..."}
            className="w-full bg-[#272729] border border-[#343536] rounded-sm py-4 pl-12 pr-4 text-white text-[10px] uppercase font-black tracking-widest italic outline-none focus:border-[#1d9bf0]/50 transition-all placeholder-gray-500"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        {/* Groups Grid */}
        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {[1, 2, 3, 4].map(i => (
              <CardSkeleton key={i} />
            ))}
          </div>
        ) : error ? (
          <div className="text-center py-20 bg-[#1d9bf0]/5 rounded-sm border border-[#343536]">
            <p className="text-[#1d9bf0] font-black text-xs uppercase tracking-widest italic">Erro ao carregar seus grupos.</p>
          </div>
        ) : sortedGroups.length === 0 ? (
          <div className="text-center py-20 bg-[#272729] rounded-sm border border-[#343536]">
            <Users className="mx-auto text-slate-600 mb-4" size={48} />
            <p className="text-slate-400 font-black text-xs uppercase tracking-widest italic">
              {searchQuery ? t('noGroupsFound') : t('noGroupsJoined')}
            </p>
            {!searchQuery && (
              <Link 
                to="/community" 
                className="mt-6 inline-block px-8 py-3 bg-[#1d9bf0] text-black rounded-sm text-[10px] font-black uppercase tracking-widest hover:bg-[#1a8cd8] transition-colors italic"
              >
                {t('exploreCommunities')}
              </Link>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {sortedGroups.map((group, index) => {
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
                      "block p-6 bg-[#1a1a1b] border rounded-sm transition-all group relative overflow-hidden",
                      isPinned 
                        ? "border-[#1d9bf0]/60 bg-[#1d9bf0]/5 hover:bg-[#1d9bf0]/10 shadow-lg shadow-[#1d9bf0]/5" 
                        : "border-[#343536] hover:border-[#1d9bf0]/30 hover:bg-[#272729]"
                    )}
                  >
                    {isPinned && (
                      <div className="absolute top-2 left-2 bg-[#1d9bf0] text-black text-[8px] font-black uppercase px-2 py-0.5 rounded-sm flex items-center gap-1 italic z-10">
                        <Pin size={10} className="fill-black" />
                        <span>Fixado</span>
                      </div>
                    )}

                    <div className="flex items-center gap-4 relative z-10 mt-2">
                      <div className="w-14 h-14 rounded-sm bg-[#272729] border border-[#343536] flex items-center justify-center text-2xl shadow-sm shrink-0 group-hover:scale-105 transition-transform duration-500">
                        {group.flag || '🌍'}
                      </div>
                      <div className="flex-1 min-w-0">
                        <h3 className="text-md font-black text-white group-hover:text-[#1d9bf0] transition-colors uppercase tracking-widest italic truncate">
                          {group.name}
                        </h3>
                        <div className="text-[#818384] text-[9px] font-black uppercase tracking-widest opacity-80 italic mt-1 flex items-center gap-1.5">
                          <MessageSquare size={12} className="text-[#1d9bf0]" />
                          <span>Clique para conversar</span>
                        </div>
                      </div>

                      {/* Pin button */}
                      <button
                        onClick={(e) => togglePin(group.id, e)}
                        title={isPinned ? "Desfixar grupo" : "Fixar grupo no topo (máx 4)"}
                        className={cn(
                          "p-2.5 rounded-sm border transition-all z-20 shrink-0",
                          isPinned 
                            ? "bg-[#1d9bf0] text-black border-[#1d9bf0] hover:opacity-90" 
                            : "bg-[#272729] text-slate-400 hover:text-white hover:bg-white/10 border-[#343536]"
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
        )}
      </div>
    </div>
  );
}
