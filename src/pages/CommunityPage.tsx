import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Users, Search, MessageSquare, ChevronDown, ChevronUp, TrendingUp, UserPlus, Loader2, PlusCircle, X } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { useCommunityData } from '../hooks/queries/useCommunity';
import { Skeleton, CardSkeleton } from '../components/ui/Skeleton';

export function CommunityPage() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [expandedCountry, setExpandedCountry] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);

  const { data, isLoading } = useCommunityData();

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

  const getCountryName = (code: string) => {
    const names: { [key: string]: string } = {
      ao: t('angola'),
      mz: t('mozambique'),
      cv: t('capeVerde'),
      // ... same mapping as before
    };
    return names[code] || code.toUpperCase();
  };

  const countriesWithNames = useMemo(() => {
    if (!data?.countries) return [];
    return data.countries.map(c => ({
      ...c,
      name: getCountryName(c.id)
    }));
  }, [data, t]);

  const filteredCountries = useMemo(() => {
    return countriesWithNames.filter(c => 
      c.name.toLowerCase().includes(searchQuery.toLowerCase())
    );
  }, [countriesWithNames, searchQuery]);

  return (
    <div className="max-w-6xl mx-auto p-4 md:p-6 pb-24 bg-[#0a0a0b] min-h-screen text-white">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-12 py-8 border-b border-[#343536]">
        <div className="flex items-center gap-6">
          <div className="w-16 h-16 bg-[#1d9bf0]/10 rounded-sm flex items-center justify-center border border-[#1d9bf0]/20">
            <Users size={32} className="text-[#1d9bf0]" />
          </div>
          <div>
            <h1 className="text-[15px] font-black uppercase tracking-widest text-white mb-2 italic">{t('exploreCommunities')}</h1>
            <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest italic leading-relaxed">{t('connectPeopleDesc')}</p>
          </div>
        </div>
        {isAdmin && (
          <button className="px-8 py-4 bg-milk text-slate-900 font-black text-[10px] uppercase tracking-widest rounded-sm hover:opacity-90 transition-all flex items-center gap-3 italic shadow-lg">
            <PlusCircle size={18} /> {t('createNewGroup')}
          </button>
        )}
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-20">
        {isLoading ? (
          Array.from({ length: 4 }).map((_, i) => (
            <CardSkeleton key={i} />
          ))
        ) : (
          [
            { label: t('activeGroups'), value: data?.countries.reduce((acc, c) => acc + c.groups, 0).toString(), color: 'text-[#1d9bf0]' },
            { label: t('totalMembers'), value: data?.totalUsers.toLocaleString(), color: 'text-[#1d9bf0]' },
            { label: t('nationalities'), value: data?.countries.length.toString(), color: 'text-[#1d9bf0]' },
            { label: t('dailyInteractions'), value: '1.2k+', color: 'text-[#1d9bf0]' }
          ].map((stat, index) => (
            <motion.div
              key={stat.label}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.1 }}
              className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-8 shadow-sm"
            >
              <div className={`text-2xl font-black mb-2 uppercase italic tracking-widest ${stat.color}`}>{stat.value}</div>
              <div className="text-[#818384] text-[10px] font-black uppercase tracking-widest italic">{stat.label}</div>
            </motion.div>
          ))
        )}
      </div>

      {/* Search Bar */}
      <div className="max-w-xl mb-12">
        <div className="relative group">
          <Search className="absolute left-6 top-1/2 -translate-y-1/2 text-[#818384]" size={20} />
          <input 
            type="text" 
            placeholder={t('searchGroups')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-[#272729] border border-[#343536] rounded-sm py-5 pl-14 pr-6 text-white text-[10px] uppercase font-black tracking-widest italic outline-none focus:border-[#1d9bf0]/50 transition-all"
          />
        </div>
      </div>

      <div className="space-y-4">
        {isLoading ? (
          Array.from({ length: 6 }).map((_, i) => (
            <CardSkeleton key={i} />
          ))
        ) : (
          filteredCountries.map((country) => (
            <div key={country.id} className="bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden shadow-sm">
              <button 
                onClick={() => setExpandedCountry(expandedCountry === country.id ? null : country.id)}
                className="w-full p-6 flex items-center justify-between hover:bg-[#272729] transition-colors"
              >
                <div className="flex items-center gap-6">
                  <div className="w-16 h-16 bg-[#1a1a1b] rounded-sm flex items-center justify-center text-3xl border border-[#343536] shadow-sm">
                    {country.flag}
                  </div>
                  <div className="text-left font-black italic">
                    <h3 className="text-xl font-black uppercase tracking-widest mb-1 text-white">{country.name}</h3>
                    <div className="flex items-center gap-4 text-[10px] font-black uppercase tracking-widest text-[#818384]">
                      <span className="flex items-center gap-1.5"><Users size={14} className="text-[#1d9bf0]" /> {country.members} {t('members')}</span>
                      <span className="flex items-center gap-1.5"><MessageSquare size={14} className="text-[#1d9bf0]" /> {country.groups} {t('groups')}</span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <div className="hidden sm:flex items-center gap-1.5 px-3 py-1 bg-[#1d9bf0]/10 text-[#1d9bf0] rounded-sm text-[8px] font-black uppercase tracking-widest italic border border-[#1d9bf0]/20">
                    <TrendingUp size={12} /> {country.trending} {t('trending')}
                  </div>
                  {expandedCountry === country.id ? <X size={20} className="text-[#818384]" /> : <ChevronDown size={24} className="text-[#818384]" />}
                </div>
              </button>

              <AnimatePresence>
                {expandedCountry === country.id && (
                  <motion.div 
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="border-t border-[#343536] bg-[#1a1a1b]"
                  >
                    <div className="p-8 grid grid-cols-1 md:grid-cols-3 gap-6">
                      {country.subGroups.map((group) => (
                        <div key={group.id} className="bg-[#272729] border border-[#343536] rounded-sm p-8 hover:border-[#1d9bf0]/30 transition-all group shadow-sm">
                          <h4 className="font-black text-[10px] uppercase tracking-widest mb-4 leading-tight group-hover:text-[#1d9bf0] transition-colors text-white italic">{group.name}</h4>
                          <div className="flex items-center gap-3 text-[9px] font-black uppercase tracking-widest text-[#818384] mb-8 italic">
                            <span className="flex items-center gap-1"><Users size={12} className="text-[#1d9bf0]" /> {group.member_count} {t('members')}</span>
                          </div>
                          <button 
                            onClick={() => navigate(`/chat-group/${group.id}`, { state: { name: group.name } })}
                            className="w-full py-4 bg-milk text-slate-900 font-black rounded-sm text-[10px] uppercase tracking-widest flex items-center justify-center gap-2 hover:opacity-90 transition-all shadow-md active:scale-95 italic"
                          >
                            <UserPlus size={16} /> {t('enterGroup')}
                          </button>
                        </div>
                      ))}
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
