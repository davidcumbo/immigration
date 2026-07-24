import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Users, MessageSquare, TrendingUp, ShieldCheck, Loader2 } from 'lucide-react';
import { CommunityGroupSkeleton } from '../components/ui/Skeleton';
import { motion } from 'motion/react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';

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
    <div className="p-6 md:p-12 bg-[#0a0a0b] min-h-screen text-white">
      <div className="max-w-7xl mx-auto">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-16 border-b border-[#343536] pb-8 relative overflow-hidden">
          <div className="absolute top-0 right-0 w-1/4 h-full bg-gradient-to-l from-[#1d9bf0]/5 to-transparent pointer-events-none" />
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 rounded-sm text-[#1d9bf0] text-[10px] font-black uppercase tracking-[0.2em] mb-4 italic">
              <Users size={12} className="fill-current" />
              {t('communityGroups')}
            </div>
            <h1 className="text-[15px] font-black uppercase tracking-widest text-white mb-2 italic">
              {t('communityGroups')}
            </h1>
            <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest opacity-80 italic">
              {t('connectWithEmigrants')}
            </p>
          </div>
          {isAdmin && (
            <button className="px-8 py-4 bg-[#1d9bf0] hover:opacity-90 text-black font-black text-[10px] uppercase tracking-widest rounded-sm transition-all active:scale-95 italic border border-[#1d9bf0]/20">
              {t('createNewGroup')}
            </button>
          )}
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <CommunityGroupSkeleton key={i} />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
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
                className="group bg-[#1a1a1b] border border-[#343536] rounded-sm p-8 hover:border-[#1d9bf0]/30 transition-all cursor-pointer shadow-sm duration-500 flex flex-col h-full overflow-hidden"
              >
                <div className="flex items-center gap-6 mb-6">
                  <div className="w-16 h-16 rounded-sm bg-[#272729] border border-[#343536] flex items-center justify-center text-3xl shadow-sm group-hover:scale-105 transition-transform duration-500 shrink-0">
                    {group.icon || <Users size={24} className="text-[#1d9bf0]" />}
                  </div>
                  <div>
                    <h3 className="text-md font-black text-white group-hover:text-[#1d9bf0] transition-colors uppercase tracking-widest italic">{group.name}</h3>
                    <div className="flex items-center gap-2 text-[#818384] text-[9px] font-black uppercase tracking-widest opacity-80 italic">
                      <ShieldCheck size={12} className="text-[#1d9bf0]" />
                      <span>Oficial EdX</span>
                    </div>
                  </div>
                </div>

                <p className="text-[#818384] text-[11px] italic font-black uppercase tracking-widest opacity-80 mb-8 flex-1 leading-relaxed line-clamp-2">
                  {group.description}
                </p>

                <div className="flex items-center justify-between pt-6 border-t border-[#343536]">
                  <div className="flex items-center gap-4">
                    <div className="flex items-center gap-1.5 font-black text-[9px] uppercase tracking-widest text-[#818384] italic">
                      <Users size={14} className="text-[#818384]" />
                      <span>{group.members} {t('members')}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <TrendingUp size={14} className="text-[#1d9bf0]" />
                      <span className="text-[9px] font-black text-[#1d9bf0] uppercase tracking-widest italic">{group.activity}</span>
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-2 text-[#1d9bf0] group/btn transition-all">
                    <span className="text-[9px] font-black uppercase tracking-widest group-hover/btn:mr-2 transition-all italic">{t('joinGroup') || 'ENTRAR NO GRUPO'}</span>
                    <MessageSquare size={16} />
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        )}

        <div className="mt-16 p-10 bg-[#272729] border border-[#343536] rounded-sm flex flex-col md:flex-row items-center gap-10">
          <div className="w-24 h-24 bg-[#1a1a1b] border border-[#343536] rounded-sm flex items-center justify-center text-[#1d9bf0] shrink-0 shadow-sm">
            <ShieldCheck size={48} />
          </div>
          <div className="flex-1 text-center md:text-left">
            <h2 className="text-md font-black uppercase tracking-widest mb-2 italic text-white">{t('verifiedCommunities')}</h2>
            <p className="text-[#818384] text-[11px] font-black uppercase tracking-widest opacity-80 italic leading-relaxed">{t('verifiedCommunitiesDesc')}</p>
          </div>
          <button className="px-8 py-4 bg-[#1a1a1b] border border-[#343536] text-white hover:bg-[#272729] font-black text-[10px] uppercase tracking-widest rounded-sm transition-colors italic">
            {t('learnMore')}
          </button>
        </div>
      </div>
    </div>
  );
}
