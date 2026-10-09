import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Users, MessageSquare, ShieldCheck, Loader2 } from 'lucide-react';
import { CommunityGroupSkeleton } from '../components/ui/Skeleton';
import { motion } from 'motion/react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { flagEmojiToCountryCode } from '../lib/flagEmoji';
import { PageHeader } from '../components/ui/PageHeader';
import { PageFilterBar } from '../components/ui/PageFilters';
import { queryKeys } from '../lib/queryKeys';
import { publicContentQueryOptions } from '../lib/queryOptions';
import { useMyGroupIds } from '../hooks/useMyGroupIds';

interface Group {
  id: string;
  name: string;
  /** members_count — kept by a trigger on group_members; never the seeded member_count. */
  members: number;
  icon: string;
  description: string;
}

export function CommunityGroupsPage() {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const { data: groups = [], isLoading: loading } = useQuery({
    ...publicContentQueryOptions(),
    queryKey: queryKeys.catalog.communityGroups(language),
    queryFn: async (): Promise<Group[]> => {
      const { data, error } = await supabase.from('community_groups').select('*').limit(6);
      if (error) throw error;
      return data.map((item: any) => ({
        id: item.id,
        name: item.name,
        members: typeof item.members_count === 'number' ? item.members_count : 0,
        icon: item.flag || '',
        description: item.description || `${t('communityGroup')} ${item.name}`,
      }));
    },
  });
  // The groups this person already belongs to: theirs say "Abrir", the rest "Entrar no grupo".
  const myGroupIds = useMyGroupIds();
  const [isAdmin, setIsAdmin] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    checkAuth();
  }, []);

  const checkAuth = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    setIsAuthenticated(!!session);
    if (session) {
      const { data } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', session.user.id)
        .single();
      if (data?.role === 'admin') {
        setIsAdmin(true);
      }
    }
  };

  const filteredGroups = groups.filter((group) => {
    const normalizedSearch = searchQuery.trim().toLowerCase();
    return !normalizedSearch
      || group.name.toLowerCase().includes(normalizedSearch)
      || group.description.toLowerCase().includes(normalizedSearch);
  });

  return (
    <div className="ui-page min-h-screen bg-background px-4 pb-20 text-foreground sm:px-6 lg:px-10">
      <div className="max-w-7xl mx-auto">
        <PageHeader
          backTo="/"
          icon={<Users className="text-accent shrink-0" size={28} />}
          title={t('communityGroups')}
          right={isAdmin ? (
            <button className="px-5 py-3 bg-cta hover:bg-cta-hover text-cta-foreground font-bold text-sm rounded-sm transition-all active:scale-95 border border-cta">
              {t('createNewGroup')}
            </button>
          ) : undefined}
        />
        <p className="text-sm font-semibold text-muted-foreground mb-6">{t('connectWithEmigrants')}</p>

        <PageFilterBar
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={t('searchGroups') || 'Pesquisar grupos...'}
          className="mb-6"
        />

        {loading ? (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <CommunityGroupSkeleton key={i} />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {filteredGroups.map((group, index) => (
              <motion.div
                key={group.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.05 }}
                onClick={() => {
                  if (!isAuthenticated) {
                    navigate('/auth');
                    return;
                  }
                  navigate(`/chat-group/${group.id}`, { state: { name: group.name } });
                }}
                className="group bg-surface border border-border rounded-sm p-8 hover:border-accent/30 transition-all cursor-pointer duration-500 flex flex-col h-full overflow-hidden"
              >
                <div className="flex items-center gap-6 mb-6">
                  <div className="w-16 h-16 rounded-sm bg-surface-2 border border-border flex items-center justify-center text-3xl group-hover:scale-105 transition-transform duration-500 shrink-0 overflow-hidden">
                    {(() => {
                      const code = flagEmojiToCountryCode(group.icon);
                      if (code) {
                        return <img src={`https://flagcdn.com/w160/${code}.png`} alt="" className="w-full h-full object-cover" />;
                      }
                      return group.icon || <Users size={24} className="text-accent" />;
                    })()}
                  </div>
                  <div>
                    <h3 className="text-md font-semibold text-foreground group-hover:text-accent transition-colors">{group.name}</h3>
                    <div className="flex items-center gap-2 text-muted-foreground text-xs font-semibold opacity-80">
                      <ShieldCheck size={12} className="text-accent" />
                      <span>{t('officialEdx')}</span>
                    </div>
                  </div>
                </div>

                <p className="text-muted-foreground text-sm font-semibold opacity-80 mb-8 flex-1 leading-relaxed line-clamp-2">
                  {group.description}
                </p>

                <div className="flex items-center justify-between pt-6 border-t border-border">
                  <div className="flex items-center gap-4">
                    <div className="flex items-center gap-1.5 font-semibold text-xs text-muted-foreground">
                      <Users size={14} className="text-muted-foreground" />
                      <span>{group.members.toLocaleString(language)} {t('members')}</span>
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-2 text-accent group/btn transition-all">
                    <span className="text-xs font-semibold group-hover/btn:mr-2 transition-all">
                      {myGroupIds.has(group.id) ? (t('groupOpen') || 'Abrir') : (t('joinGroup') || 'Entrar no grupo')}
                    </span>
                    <MessageSquare size={16} />
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        )}

        <div className="mt-16 p-10 bg-surface-2 border border-border rounded-sm flex flex-col md:flex-row items-center gap-10">
          <div className="w-24 h-24 bg-surface border border-border rounded-sm flex items-center justify-center text-accent shrink-0">
            <ShieldCheck size={48} />
          </div>
          <div className="flex-1 text-center md:text-left">
            <h2 className="text-md font-semibold mb-2 text-foreground">{t('verifiedCommunities')}</h2>
            <p className="text-muted-foreground text-sm font-semibold opacity-80 leading-relaxed">{t('verifiedCommunitiesDesc')}</p>
          </div>
          <button className="px-8 py-4 bg-surface border border-border text-foreground hover:bg-surface-2 font-semibold text-sm rounded-sm transition-colors">
            {t('learnMore')}
          </button>
        </div>
      </div>
    </div>
  );
}
