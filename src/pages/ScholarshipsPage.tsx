import React, { useState, useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { GraduationCap, MapPin, Calendar, Search, Filter, ChevronRight, ExternalLink, Loader2, X } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useParams } from 'react-router-dom';
import { cn } from '../lib/utils';
import { safeExternalHref } from '../lib/safeUrl';
import { useLanguage } from '../lib/LanguageContext';
import { ScholarshipCardSkeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { PageFilterBar, filterSelectClassName } from '../components/ui/PageFilters';
import { DirectoryFooter } from '../components/ui/DirectoryFooter';
import { queryKeys } from '../lib/queryKeys';
import { publicContentQueryOptions } from '../lib/queryOptions';
import { useDirectoryList } from '../hooks/useDirectoryList';
import {
  fetchScholarship, fetchScholarshipsByIds, fetchScholarshipsPage, matchesLevel, type Scholarship,
} from '../lib/scholarshipsDirectory';

export function ScholarshipsPage() {
  const { id: scholarshipId } = useParams();
  const { t } = useLanguage();
  const [selectedLevel, setSelectedLevel] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  // A page at a time, searched on the server (hooks/useDirectoryList.ts); the level is applied
  // by the database while browsing, and to what a search found.
  const directory = useDirectoryList<Scholarship>({
    queryKey: [...queryKeys.catalog.scholarships(), selectedLevel],
    search: searchTerm,
    searchType: 'scholarship',
    browse: (range) => fetchScholarshipsPage(range, selectedLevel),
    hydrate: fetchScholarshipsByIds,
  });
  const loading = directory.isLoading;
  const [selectedScholarship, setSelectedScholarship] = useState<Scholarship | null>(null);

  // A link straight to one scholarship opens it, whether or not it is on the page loaded.
  const linked = useQuery({
    ...publicContentQueryOptions(),
    queryKey: [...queryKeys.catalog.scholarships(), 'one', scholarshipId],
    queryFn: () => fetchScholarship(scholarshipId!),
    enabled: Boolean(scholarshipId) && !directory.items.some((s) => s.id === scholarshipId),
  });
  useEffect(() => {
    if (!scholarshipId) return;
    const scholarship = directory.items.find((s) => s.id === scholarshipId) ?? linked.data;
    if (scholarship) setSelectedScholarship(scholarship);
  }, [scholarshipId, directory.items, linked.data]);

  const LEVELS = [
    { id: 'all', label: t('all') },
    { id: 'licenciatura', label: t('licenciatura') },
    { id: 'mestrado', label: t('mestrado') },
    { id: 'doutoramento', label: t('doutoramento') },
    { id: 'cursos-profissionais', label: t('cursosProfissionais') },
  ];

  const filteredScholarships = useMemo(
    () => directory.items.filter((s) => matchesLevel(s, selectedLevel)),
    [directory.items, selectedLevel],
  );

  return (
    <div className="ui-page min-h-screen bg-background" data-loading={loading}>
      <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <PageHeader
          backTo="/"
          icon={<GraduationCap className="text-accent shrink-0" size={28} />}
          title={t('globalScholarships')}
        />
        <p className="text-sm font-semibold text-muted-foreground mb-6">{t('fundingEducationDesc')}</p>

        <PageFilterBar
          label={t('filters') || 'Filtrar por:'}
          searchValue={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder={t('searchScholarships') || 'Pesquisar bolsas, instituições ou países...'}
          className="mb-6"
        >
          <select value={selectedLevel} onChange={(e) => setSelectedLevel(e.target.value)} className={filterSelectClassName} aria-label={t('studyLevel')}>
            {LEVELS.map(level => (
              <option key={level.id} value={level.id}>{level.label}</option>
            ))}
          </select>
        </PageFilterBar>
      </div>

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {loading ? (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <ScholarshipCardSkeleton key={i} />
            ))}
          </div>
        ) : (
          // Dimmed while the answer for new text or a level is on its way; the cards stay put.
          <div aria-busy={directory.isUpdating} className={cn('grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3 transition-opacity', directory.isUpdating && 'opacity-60')}>
            {filteredScholarships.length === 0 && !directory.isError ? (
              <div className="col-span-full py-32 text-center flex flex-col items-center justify-center bg-surface rounded-sm border border-dashed border-border">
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
                  transition={{ delay: Math.min(index, 6) * 0.08 }}
                  className="group bg-surface rounded-sm overflow-hidden border border-border hover:border-accent/30 transition-all hover:bg-surface-2 duration-300 p-8 flex flex-col"
                >
                  <div className="flex items-center justify-between mb-8">
                    <div className="w-14 h-14 rounded-sm bg-surface border border-border flex items-center justify-center group-hover:scale-105 transition-transform duration-500">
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
                         href={safeExternalHref(scholarship.link)}
                         target="_blank"
                         rel="noopener noreferrer"
                         className="flex items-center gap-2 text-xs font-semibold text-cta-foreground bg-cta hover:opacity-90 px-4 py-2 rounded-sm transition-all active:scale-95"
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
        <DirectoryFooter {...directory} />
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
              className="ui-liquid-dialog relative w-full max-w-2xl overflow-hidden"
            >
              <div className="absolute top-0 left-0 right-0 h-1 bg-accent" />
              
              <div className="p-12">
                 <div className="flex items-center justify-between mb-8">
                    <div className="flex items-center gap-4">
                      <div className="w-16 h-16 rounded-sm bg-surface border border-border flex items-center justify-center">
                        <GraduationCap className="text-accent" size={32} />
                      </div>
                      <div>
                        <h2 className="text-xl font-semibold leading-tight text-foreground">{selectedScholarship.title}</h2>
                        <p className="text-muted-foreground font-semibold text-sm tracking-[0.2em] mt-1">{selectedScholarship.provider}</p>
                      </div>
                    </div>
                    <button 
                      onClick={() => setSelectedScholarship(null)} 
                      className="p-3 bg-foreground/5 hover:bg-foreground/10 rounded-sm transition-all text-muted-foreground"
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
                        {/* Same fix as BlogPage's article body: `text-slate-300` is a
                            light grey for dark backgrounds, unreadable on the light
                            theme's white surface. This block is long-form reading copy,
                            so it takes the primary ink. */}
                        <div className="text-foreground leading-[1.8] whitespace-pre-wrap text-base font-medium opacity-90 indent-8 bg-surface-2/30 p-8 rounded-sm border border-border">
                           {selectedScholarship.requirements}
                        </div>
                    </div>

                    <div className="pt-8 border-t border-border flex gap-4">
                      <button 
                        onClick={() => setSelectedScholarship(null)}
                        className="flex-1 bg-surface-2 hover:bg-accent/20 hover:text-accent border border-border text-accent font-semibold text-sm py-6 rounded-sm transition-all active:scale-95"
                      >
                        {t('close')}
                      </button>
                      <a
                        href={safeExternalHref(selectedScholarship.link)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-[2] bg-cta hover:opacity-90 text-cta-foreground font-semibold text-sm py-6 rounded-sm transition-all flex items-center justify-center gap-3 active:scale-95"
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
