import React, { useState, useEffect } from 'react';
import { GraduationCap, MapPin, Calendar, Search, Filter, ChevronRight, ExternalLink, Loader2, X } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useParams } from 'react-router-dom';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { ScholarshipCardSkeleton } from '../components/ui/Skeleton';

interface Scholarship {
  id: string;
  title: string;
  provider: string;
  country: string;
  education_level: string;
  deadline: string;
  funding_type: 'total' | 'partial';
  requirements: string;
  link: string;
}

export function ScholarshipsPage() {
  const { id: scholarshipId } = useParams();
  const { t } = useLanguage();
  const [selectedLevel, setSelectedLevel] = useState('all');
  const [scholarships, setScholarships] = useState<Scholarship[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedScholarship, setSelectedScholarship] = useState<Scholarship | null>(null);

  useEffect(() => {
    if (scholarshipId && scholarships.length > 0) {
      const scholarship = scholarships.find(s => s.id === scholarshipId);
      if (scholarship) setSelectedScholarship(scholarship);
    }
  }, [scholarshipId, scholarships]);

  useEffect(() => {
    fetchScholarships();
  }, []);

  const fetchScholarships = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('scholarships')
        .select('*')
        .order('deadline', { ascending: true });

      if (error) throw error;
      setScholarships(data || []);
    } catch (error) {
      console.error('Error fetching scholarships:', error);
    } finally {
      setLoading(false);
    }
  };

  const LEVELS = [
    { id: 'all', label: t('all') },
    { id: 'licenciatura', label: t('licenciatura') },
    { id: 'mestrado', label: t('mestrado') },
    { id: 'doutoramento', label: t('doutoramento') },
    { id: 'cursos-profissionais', label: t('cursosProfissionais') },
  ];

  const filteredScholarships = scholarships.filter(s => {
    const levelMatch = selectedLevel === 'all' || s.education_level.toLowerCase().includes(selectedLevel.toLowerCase());
    return levelMatch;
  });

  return (
    <div className="min-h-screen bg-[#0a0a0b]" data-loading={loading}>
      <div className="max-w-7xl mx-auto px-4 relative z-10">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-12 py-8 border-b border-[#343536]">
          <div className="flex items-center gap-6">
            <div className="w-16 h-16 bg-[#1d9bf0]/10 rounded-sm flex items-center justify-center border border-[#1d9bf0]/20">
              <GraduationCap size={32} className="text-[#1d9bf0]" />
            </div>
            <div>
              <h1 className="text-[15px] font-black uppercase tracking-widest text-white mb-2 italic">
                {t('globalScholarships')}
              </h1>
              <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest italic leading-relaxed">
                {t('fundingEducationDesc')}
              </p>
            </div>
          </div>
        </div>

        {/* Filter */}
        <div className="bg-[#272729] p-4 rounded-sm border border-[#343536] shadow-sm mb-12">
          <h3 className="text-[9px] font-black text-[#818384] uppercase tracking-[0.2em] mb-4 ml-4 italic">{t('studyLevel')}</h3>
          <div className="flex flex-wrap gap-2">
            {LEVELS.map(level => (
              <button
                key={level.id}
                onClick={() => setSelectedLevel(level.id)}
                className={cn(
                  "px-6 py-3 rounded-sm text-[10px] font-black uppercase tracking-widest transition-all border italic",
                  selectedLevel === level.id 
                    ? "bg-[#1d9bf0] border-[#1d9bf0] text-black shadow-md scale-105" 
                    : "bg-[#1a1a1b] border-[#343536] text-[#818384] hover:bg-white/5 hover:border-[#818384]/30"
                )}
              >
                {level.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-8">
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-10">
            {Array.from({ length: 6 }).map((_, i) => (
              <ScholarshipCardSkeleton key={i} />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-10">
            {filteredScholarships.length === 0 ? (
              <div className="col-span-full py-32 text-center flex flex-col items-center justify-center bg-[#1a1a1b] rounded-sm border border-dashed border-[#343536] shadow-sm">
                <div className="w-24 h-24 rounded-sm bg-[#272729] flex items-center justify-center text-[#818384] mb-8 border border-[#343536] opacity-40">
                  <GraduationCap size={64} />
                </div>
                <h3 className="text-xl font-black text-white mb-2 uppercase tracking-widest italic">{t('noScholarshipsFound')}</h3>
                <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest opacity-70 italic">{t('tryDifferentLevel')}</p>
              </div>
            ) : (
              filteredScholarships.map((scholarship, index) => (
                <motion.div
                  key={scholarship.id}
                  layout
                  initial={{ opacity: 0, y: 30 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.1 }}
                  className="group bg-[#1a1a1b] rounded-sm overflow-hidden border border-[#343536] hover:border-[#1d9bf0]/30 shadow-sm transition-all hover:bg-[#272729] duration-300 p-8 flex flex-col"
                >
                  <div className="flex items-center justify-between mb-8">
                    <div className="w-14 h-14 rounded-sm bg-[#1a1a1b] border border-[#343536] flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform duration-500">
                      <GraduationCap className="text-[#1d9bf0]" size={28} />
                    </div>
                    <span className={cn(
                      "px-4 py-2 rounded-sm text-[8px] font-black uppercase tracking-[0.2em] border italic",
                      scholarship.funding_type === 'total' 
                        ? "bg-[#1d9bf0]/10 border-[#1d9bf0]/30 text-[#1d9bf0]" 
                        : "bg-[#1d9bf0]/10 border-[#1d9bf0]/30 text-[#1d9bf0]"
                    )}>
                      {scholarship.funding_type === 'total' ? t('totalFunding') : t('partialFunding')}
                    </span>
                  </div>

                  <h3 className="text-[13px] font-black text-white mb-4 line-clamp-2 uppercase tracking-widest group-hover:text-[#1d9bf0] transition-colors leading-tight italic">
                    {scholarship.title}
                  </h3>

                  <p className="text-[#818384] font-black text-[9px] uppercase tracking-widest mb-8 opacity-90 italic">{scholarship.provider}</p>

                  <div className="grid grid-cols-2 gap-4 mb-8">
                    <div className="bg-[#272729]/30 p-4 rounded-sm border border-[#343536]">
                      <p className="text-[7px] font-black text-[#818384] uppercase tracking-widest mb-1 italic">{t('country')}</p>
                      <div className="flex items-center gap-2 text-white/90 font-black text-[9px] uppercase tracking-widest italic">
                        <MapPin size={14} className="text-[#1d9bf0]" />
                        <span className="truncate">{scholarship.country}</span>
                      </div>
                    </div>
                    <div className="bg-[#272729]/30 p-4 rounded-sm border border-[#343536]">
                      <p className="text-[7px] font-black text-[#818384] uppercase tracking-widest mb-1 italic">{t('deadline')}</p>
                      <div className="flex items-center gap-2 text-white/90 font-black text-[9px] uppercase tracking-widest italic">
                        <Calendar size={14} className="text-[#1d9bf0]" />
                        <span className="truncate">{new Date(scholarship.deadline).toLocaleDateString()}</span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-6 border-t border-[#343536] mt-auto">
                    <p 
                      onClick={() => setSelectedScholarship(scholarship)}
                      className="text-[10px] text-[#818384] line-clamp-3 leading-relaxed italic mb-8 cursor-pointer hover:text-white transition-colors bg-[#272729]/20 border border-[#343536] p-4 rounded-sm font-black uppercase tracking-wider"
                    >
                      {scholarship.requirements}
                    </p>

                    <div className="flex items-center justify-between">
                       <span className="text-[8px] font-black uppercase tracking-widest text-[#818384] italic">
                         {scholarship.education_level}
                       </span>
                       <a
                         href={scholarship.link}
                         target="_blank"
                         rel="noopener noreferrer"
                         className="flex items-center gap-2 text-[9px] font-black text-slate-900 bg-milk hover:opacity-90 px-4 py-2 rounded-sm transition-all uppercase tracking-widest shadow-sm active:scale-95 italic"
                       >
                         {t('applyNow')} <ExternalLink size={14} />
                       </a>
                    </div>
                  </div>
                </motion.div>
              ))
            )}
          </div>
        )}
      </div>

      <AnimatePresence>
        {selectedScholarship && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-6 bg-black/80 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0 }} 
              animate={{ opacity: 1 }} 
              exit={{ opacity: 0 }} 
              onClick={() => setSelectedScholarship(null)} 
              className="absolute inset-0 bg-black/60" 
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 40 }} 
              animate={{ opacity: 1, scale: 1, y: 0 }} 
              exit={{ opacity: 0, scale: 0.9, y: 40 }} 
              className="relative w-full max-w-2xl bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden shadow-2xl"
            >
              <div className="absolute top-0 left-0 right-0 h-1 bg-[#1d9bf0]" />
              
              <div className="p-12">
                 <div className="flex items-center justify-between mb-8">
                    <div className="flex items-center gap-4">
                      <div className="w-16 h-16 rounded-sm bg-[#1a1a1b] border border-[#343536] flex items-center justify-center shadow-sm">
                        <GraduationCap className="text-[#1d9bf0]" size={32} />
                      </div>
                      <div>
                        <h2 className="text-xl font-black tracking-widest uppercase leading-tight text-white italic">{selectedScholarship.title}</h2>
                        <p className="text-[#818384] font-black text-[10px] uppercase tracking-[0.2em] mt-1 italic">{selectedScholarship.provider}</p>
                      </div>
                    </div>
                    <button 
                      onClick={() => setSelectedScholarship(null)} 
                      className="p-3 bg-white/5 hover:bg-white/10 rounded-sm transition-all text-[#818384]"
                    >
                      <X size={24} />
                    </button>
                 </div>

                 <div className="space-y-12">
                    <div>
                        <div className="flex items-center gap-3 mb-6">
                           <div className="w-1.5 h-6 bg-[#1d9bf0] rounded-sm" />
                           <h3 className="text-sm font-black uppercase tracking-widest text-white italic">{t('scholarshipRequirements')}</h3>
                        </div>
                        <div className="text-slate-300 leading-[1.8] whitespace-pre-wrap text-[14px] font-medium opacity-90 indent-8 bg-[#272729]/30 p-8 rounded-sm border border-[#343536] italic">
                           {selectedScholarship.requirements}
                        </div>
                    </div>

                    <div className="pt-8 border-t border-[#343536] flex gap-4">
                      <button 
                        onClick={() => setSelectedScholarship(null)}
                        className="flex-1 bg-[#272729] hover:bg-[#1d9bf0]/20 hover:text-[#1d9bf0] border border-[#343536] text-white font-black uppercase tracking-widest text-[10px] py-6 rounded-sm transition-all active:scale-95 shadow-sm italic"
                      >
                        {t('close')}
                      </button>
                      <a
                        href={selectedScholarship.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-[2] bg-milk hover:opacity-90 text-slate-900 font-black uppercase tracking-widest text-[10px] py-6 rounded-sm transition-all shadow-md flex items-center justify-center gap-3 active:scale-95 italic"
                      >
                        {t('applyOnOfficialSite') || 'CANDIDATAR NO SITE OFICIAL'}
                        <ExternalLink size={20} />
                      </a>
                    </div>
                 </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
