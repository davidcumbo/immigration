import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Users, MessageSquare, TrendingUp, ShieldCheck, Loader2 } from 'lucide-react';
import { CommunityGroupSkeleton } from '../components/ui/Skeleton';
import { motion } from 'motion/react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { flagEmojiToCountryCode } from '../lib/flagEmoji';

interface Group {
  id: string;
  name: string;
  members: string;
  activity: string;
  icon: string;
  description: string;
}

export function CommunityGroupsPage() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  useEffect(() => {
    checkAuth();
    fetchGroups();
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

  const fetchGroups = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('community_groups')
        .select('*')
        .limit(6);

      if (error) throw error;

      const formattedData = data.map((item: any) => ({
        id: item.id,
        name: item.name,
        members: '0',
        activity: t('high'),
        icon: item.flag || '',
        description: `${t('communityGroup')} ${item.name}`
      }));

      setGroups(formattedData);
    } catch (err) {
      console.error('Error fetching groups:', err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="px-1 py-6 sm:p-6 md:p-12 bg-background min-h-screen text-foreground">
      <div className="max-w-7xl mx-auto">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-16 border-b border-border pb-8 relative overflow-hidden">
          <div className="absolute top-0 right-0 w-1/4 h-full bg-gradient-to-l from-accent/5 to-transparent pointer-events-none" />
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-accent/10 border border-accent/20 rounded-sm text-accent text-sm font-semibold tracking-[0.2em] mb-4">
              <Users size={12} className="fill-current" />
              {t('communityGroups')}
            </div>
            <h1 className="text-base font-semibold text-foreground mb-2">
              {t('communityGroups')}
            </h1>
            <p className="text-muted-foreground text-sm font-semibold opacity-80">
              {t('connectWithEmigrants')}
            </p>
          </div>
          {isAdmin && (
            <button className="px-8 py-4 bg-accent hover:opacity-90 text-accent-foreground font-semibold text-sm rounded-sm transition-all active:scale-95 border border-accent/20">
              {t('createNewGroup')}
            </button>
          )}
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-1">
            {Array.from({ length: 6 }).map((_, i) => (
              <CommunityGroupSkeleton key={i} />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-1">
            {groups.map((group, index) => (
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
                      <span>{group.members} {t('members')}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <TrendingUp size={14} className="text-accent" />
                      <span className="text-xs font-semibold text-accent">{group.activity}</span>
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-2 text-accent group/btn transition-all">
                    <span className="text-xs font-semibold group-hover/btn:mr-2 transition-all">{t('joinGroup') || 'ENTRAR NO GRUPO'}</span>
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
