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
  // Free-text column in the DB; consumers compare against 'total' and fall back to partial.
  funding_type: string;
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
    <div className="min-h-screen bg-background" data-loading={loading}>
      <div className="max-w-7xl mx-auto px-4 relative z-10">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-12 py-8 border-b border-border">
          <div className="flex items-center gap-6">
            <div className="w-16 h-16 bg-accent/10 rounded-sm flex items-center justify-center border border-accent/20">
              <GraduationCap size={32} className="text-accent" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-foreground mb-2">
                {t('globalScholarships')}
              </h1>
              <p className="text-muted-foreground text-sm font-semibold leading-relaxed">
                {t('fundingEducationDesc')}
              </p>
            </div>
          </div>
        </div>

        {/* Filter */}
        <div className="bg-surface-2 p-4 rounded-sm border border-border shadow-sm mb-12">
          <h3 className="text-xs font-semibold text-muted-foreground tracking-[0.2em] mb-4 ml-4">{t('studyLevel')}</h3>
          <div className="flex flex-wrap gap-2">
            {LEVELS.map(level => (
              <button
                key={level.id}
                onClick={() => setSelectedLevel(level.id)}
                className={cn(
                  "px-6 py-3 rounded-sm text-sm font-semibold transition-all border",
                  selectedLevel === level.id 
                    ? "bg-accent border-accent text-accent-foreground shadow-md scale-105" 
                    : "bg-surface border-border text-muted-foreground hover:bg-foreground/5 hover:border-muted-foreground/30"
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
              <div className="col-span-full py-32 text-center flex flex-col items-center justify-center bg-surface rounded-sm border border-dashed border-border shadow-sm">
                <div className="w-24 h-24 rounded-sm bg-surface-2 flex items-center justify-center text-muted-foreground mb-8 border border-border opacity-40">
                  <GraduationCap size={64} />
                </div>
                <h3 className="text-xl font-semibold text-foreground mb-2">{t('noScholarshipsFound')}</h3>
                <p className="text-muted-foreground text-sm font-semibold opacity-70">{t('tryDifferentLevel')}</p>
              </div>
            ) : (
              filteredScholarships.map((scholarship, index) => (
                <motion.div
                  key={scholarship.id}
                  layout
                  initial={{ opacity: 0, y: 30 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.1 }}
                  className="group bg-surface rounded-sm overflow-hidden border border-border hover:border-accent/30 shadow-sm transition-all hover:bg-surface-2 duration-300 p-8 flex flex-col"
                >
                  <div className="flex items-center justify-between mb-8">
                    <div className="w-14 h-14 rounded-sm bg-surface border border-border flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform duration-500">
                      <GraduationCap className="text-accent" size={28} />
                    </div>
                    <span className={cn(
                      "px-4 py-2 rounded-sm text-xs font-semibold tracking-[0.2em] border",
                      scholarship.funding_type === 'total' 
                        ? "bg-accent/10 border-accent/30 text-accent" 
                        : "bg-accent/10 border-accent/30 text-accent"
                    )}>
                      {scholarship.funding_type === 'total' ? t('totalFunding') : t('partialFunding')}
                    </span>
                  </div>

                  <h3 className="text-sm font-semibold text-foreground mb-4 line-clamp-2 group-hover:text-accent transition-colors leading-tight">
                    {scholarship.title}
                  </h3>

                  <p className="text-muted-foreground font-semibold text-xs mb-8 opacity-90">{scholarship.provider}</p>

                  <div className="grid grid-cols-2 gap-4 mb-8">
                    <div className="bg-surface-2/30 p-4 rounded-sm border border-border">
                      <p className="text-xs font-semibold text-muted-foreground mb-1">{t('country')}</p>
                      <div className="flex items-center gap-2 text-foreground/90 font-semibold text-xs">
                        <MapPin size={14} className="text-accent" />
                        <span className="truncate">{scholarship.country}</span>
                      </div>
                    </div>
                    <div className="bg-surface-2/30 p-4 rounded-sm border border-border">
                      <p className="text-xs font-semibold text-muted-foreground mb-1">{t('deadline')}</p>
                      <div className="flex items-center gap-2 text-foreground/90 font-semibold text-xs">
                        <Calendar size={14} className="text-accent" />
                        <span className="truncate">{new Date(scholarship.deadline).toLocaleDateString()}</span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-6 border-t border-border mt-auto">
                    <p 
                      onClick={() => setSelectedScholarship(scholarship)}
                      className="text-sm text-muted-foreground line-clamp-3 leading-relaxed mb-8 cursor-pointer hover:text-foreground transition-colors bg-surface-2/20 border border-border p-4 rounded-sm font-semibold"
                    >
                      {scholarship.requirements}
                    </p>

                    <div className="flex items-center justify-between">
                       <span className="text-xs font-semibold text-muted-foreground">
                         {scholarship.education_level}
                       </span>
                       <a
                         href={scholarship.link}
                         target="_blank"
                         rel="noopener noreferrer"
                         className="flex items-center gap-2 text-xs font-semibold text-slate-900 bg-milk hover:opacity-90 px-4 py-2 rounded-sm transition-all shadow-sm active:scale-95"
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
              className="relative w-full max-w-2xl bg-surface border border-border rounded-sm overflow-hidden shadow-2xl"
            >
              <div className="absolute top-0 left-0 right-0 h-1 bg-accent" />
              
              <div className="p-12">
                 <div className="flex items-center justify-between mb-8">
                    <div className="flex items-center gap-4">
                      <div className="w-16 h-16 rounded-sm bg-surface border border-border flex items-center justify-center shadow-sm">
                        <GraduationCap className="text-accent" size={32} />
                      </div>
                      <div>
                        <h2 className="text-xl font-semibold leading-tight text-foreground">{selectedScholarship.title}</h2>
                        <p className="text-muted-foreground font-semibold text-sm tracking-[0.2em] mt-1">{selectedScholarship.provider}</p>
                      </div>
                    </div>
                    <button 
                      onClick={() => setSelectedScholarship(null)} 
                      className="p-3 bg-white/5 hover:bg-foreground/10 rounded-sm transition-all text-muted-foreground"
                    >
                      <X size={24} />
                    </button>
                 </div>

                 <div className="space-y-12">
                    <div>
                        <div className="flex items-center gap-3 mb-6">
                           <div className="w-1.5 h-6 bg-accent rounded-sm" />
                           <h3 className="text-sm font-semibold text-foreground">{t('scholarshipRequirements')}</h3>
                        </div>
                        <div className="text-slate-300 leading-[1.8] whitespace-pre-wrap text-base font-medium opacity-90 indent-8 bg-surface-2/30 p-8 rounded-sm border border-border">
                           {selectedScholarship.requirements}
                        </div>
                    </div>

                    <div className="pt-8 border-t border-border flex gap-4">
                      <button 
                        onClick={() => setSelectedScholarship(null)}
                        className="flex-1 bg-surface-2 hover:bg-accent/20 hover:text-accent border border-border text-accent font-semibold text-sm py-6 rounded-sm transition-all active:scale-95 shadow-sm"
                      >
                        {t('close')}
                      </button>
                      <a
                        href={selectedScholarship.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-[2] bg-milk hover:opacity-90 text-slate-900 font-semibold text-sm py-6 rounded-sm transition-all shadow-md flex items-center justify-center gap-3 active:scale-95"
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
