import React, { useState, useEffect } from 'react';
import { Search, MapPin, Briefcase, PlusCircle, Loader2, Globe, Building2, Clock, X, CheckCircle2, ArrowRight, ExternalLink, Bookmark, Filter } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { fetchPublicJob } from '../lib/publicSeoDetail';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';
import { motion, AnimatePresence } from 'motion/react';
import { PageHeader } from '../components/ui/PageHeader';
import { PageFilterBar, SearchField } from '../components/ui/PageFilters';

interface Job {
  id: string;
  author_id: string;
  title: string;
  location: string;
  country: string;
  description: string;
  created_at: string;
  author?: {
    full_name: string;
    avatar_url: string;
  };
}

import { Avatar } from '../components/Avatar';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useEntityView } from '../lib/recommendations/useEntityView';
import { JobCardSkeleton, Skeleton } from '../components/ui/Skeleton';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { publicContentQueryOptions } from '../lib/queryOptions';

export function JobsPage() {
  const { id: jobId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const jobsKey = queryKeys.catalog.jobs();
  const [jobs, setJobs] = useState<Job[]>(() => queryClient.getQueryData<Job[]>(jobsKey) || []);
  const [loading, setLoading] = useState(() => !queryClient.getQueryData(jobsKey));
  const [searchTerm, setSearchTerm] = useState('');
  // `?location=` seeds the existing location filter, which already matches job.location
  // and job.country. Used by the Paths contextual action so "Explore jobs" from a
  // "Working in Portugal" Path lands on jobs actually filtered for Portugal. Purely an
  // initial value: the user remains free to change or clear it, and with no parameter
  // present the page behaves exactly as before.
  const [locationTerm, setLocationTerm] = useState(() => searchParams.get('location')?.trim() ?? '');
  const [showPostModal, setShowPostModal] = useState(false);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [isPosting, setIsPosting] = useState(false);
  const [session, setSession] = useState<any>(null);
  const [savedJobIds, setSavedJobIds] = useState<Set<string>>(new Set());

  // Cross-surface learning: opening a job is one of the strongest statements of
  // intent on this platform, and until now nothing recorded it. The signal reaches
  // the shared interest profile, so reading Portuguese job posts also improves the
  // feed, the specialists rail and the communities rail.
  useEntityView('job', selectedJob?.id, 'jobs');

  useEffect(() => {
    if (jobId && jobs.length > 0) {
      const job = jobs.find(j => j.id === jobId);
      if (job) setSelectedJob(job);
    }
  }, [jobId, jobs]);

  // Form state
  const [newJob, setNewJob] = useState({
    title: '',
    location: '',
    country: '',
    description: ''
  });
  const [showDetailModal, setShowDetailModal] = useState(false);

  useEffect(() => {
    const init = async () => {
      try {
        setLoading(!queryClient.getQueryData(jobId ? queryKeys.catalog.jobDetail(jobId) : jobsKey));
        const { data: { session } } = await supabase.auth.getSession();
        setSession(session);

        // Anonymous visitors: `/jobs` (the list) is no longer public, only `/jobs/:id`
        // is — so an anonymous caller here always has a jobId, and the list query would
        // fail anyway (anon holds no grant on `jobs`). Go straight to the public single-job
        // endpoint instead of attempting — and discarding the error from — the full list.
        if (!session) {
          if (jobId) {
            const publicJob = await queryClient.fetchQuery({
              ...publicContentQueryOptions(),
              queryKey: queryKeys.catalog.jobDetail(jobId),
              queryFn: () => fetchPublicJob(jobId),
            });
            if (publicJob) {
              setJobs([publicJob as unknown as Job]);
              setSelectedJob(publicJob as unknown as Job);
              setShowDetailModal(true);
            }
          }
          return;
        }

        const [cachedJobs, savedRes] = await Promise.all([
          queryClient.fetchQuery({
            ...publicContentQueryOptions(),
            queryKey: jobsKey,
            queryFn: async () => {
              const { data, error } = await supabase
                .from('jobs')
                .select(`*, author:profiles(full_name, avatar_url)`)
                .order('created_at', { ascending: false });
              if (error) throw error;
              return (data || []) as Job[];
            },
          }),
          supabase
            .from('saved_items')
            .select('job_id')
            .eq('user_id', session.user.id)
            .eq('item_type', 'job')
        ]);

        setJobs(cachedJobs);

        // Don't auto-set selectedJob for modal, unless from URL
        if (jobId) {
          const job = cachedJobs.find((j: any) => j.id === jobId);
          if (job) {
            setSelectedJob(job);
            setShowDetailModal(true);
          }
        }

        if (savedRes && !savedRes.error) {
          setSavedJobIds(new Set(savedRes.data?.map((s: any) => s.job_id) || []));
        }
      } catch (err) {
        console.error('Error initializing jobs page:', err);
      } finally {
        setLoading(false);
      }
    };

    init();
  }, [jobId, queryClient]);

  const fetchSavedJobs = async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from('saved_items')
        .select('job_id')
        .eq('user_id', userId)
        .eq('item_type', 'job');
      
      if (error) throw error;
      setSavedJobIds(new Set(data?.map(s => s.job_id) || []));
    } catch (err) {
      console.error('Error fetching saved jobs:', err);
    }
  };

  const handleToggleSaveJob = async (jobId: string) => {
    if (!session) {
      addToast(t('loginRequiredToSaveJobs'), 'warning');
      return;
    }

    try {
      if (savedJobIds.has(jobId)) {
        const { error } = await supabase
          .from('saved_items')
          .delete()
          .eq('user_id', session.user.id)
          .eq('job_id', jobId)
          .eq('item_type', 'job');
        
        if (error) throw error;
        setSavedJobIds(prev => {
          const next = new Set(prev);
          next.delete(jobId);
          return next;
        });
      } else {
        const { error } = await supabase
          .from('saved_items')
          .insert({
            user_id: session.user.id,
            job_id: jobId,
            item_type: 'job'
          });
        
        if (error) throw error;
        setSavedJobIds(prev => new Set(prev).add(jobId));
      }
    } catch (err) {
      console.error('Error toggling save job:', err);
    }
  };

  const fetchJobs = async () => {
    try {
      setLoading(!queryClient.getQueryData(jobsKey));
      const data = await queryClient.fetchQuery({
        ...publicContentQueryOptions(),
        queryKey: jobsKey,
        queryFn: async () => {
          const { data, error } = await supabase
            .from('jobs')
            .select(`*, author:profiles(full_name, avatar_url)`)
            .order('created_at', { ascending: false });
          if (error) throw error;
          return (data || []) as Job[];
        },
      });
      setJobs(data);
      if (data && data.length > 0) {
        setSelectedJob(data[0]);
      }
    } catch (err) {
      console.error('Error fetching jobs:', err);
    } finally {
      setLoading(false);
    }
  };

  const handlePostJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) return;

    try {
      setIsPosting(true);
      const { error } = await supabase
        .from('jobs')
        .insert({
          ...newJob,
          author_id: session.user.id
        });

      if (error) throw error;
      
      setShowPostModal(false);
      setNewJob({ title: '', location: '', country: '', description: '' });
      await queryClient.invalidateQueries({ queryKey: jobsKey });
      fetchJobs();
      addToast(t('jobPosted'), 'success');
    } catch (err) {
      console.error('Error posting job:', err);
      addToast(t('errorPostingJob'), 'error');
    } finally {
      setIsPosting(false);
    }
  };

  const filteredJobs = jobs.filter(job => 
    (job.title.toLowerCase().includes(searchTerm.toLowerCase()) || 
     job.description.toLowerCase().includes(searchTerm.toLowerCase())) &&
    (job.location.toLowerCase().includes(locationTerm.toLowerCase()) ||
     job.country.toLowerCase().includes(locationTerm.toLowerCase()))
  );

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-7xl mx-auto px-4 relative z-10">
        {/* Header */}
        <PageHeader
          backTo="/"
          icon={<Briefcase className="text-accent shrink-0" size={28} />}
          title={t('jobPortal')}
          subtitle={t('careerOpportunitiesDesc')}
          right={
            <button
              onClick={() => session ? setShowPostModal(true) : navigate('/auth')}
              className="px-8 py-4 bg-accent text-accent-foreground font-semibold text-sm rounded-sm hover:opacity-90 transition-all flex items-center gap-3"
            >
              <PlusCircle size={18} />
              {t('postJob')}
            </button>
          }
        />

        <PageFilterBar
          label={t('filters') || 'Filtrar por:'}
          searchValue={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder={t('searchJobs') || 'Pesquisar empregos...'}
          className="mb-6"
        >
          <SearchField
            value={locationTerm}
            onValueChange={setLocationTerm}
            placeholder={t('location') || 'Localização'}
            icon={MapPin}
            wrapperClassName="w-full sm:w-48 md:w-48"
          />
        </PageFilterBar>
      </div>

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {loading ? (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <JobCardSkeleton key={i} />
            ))}
          </div>
        ) : filteredJobs.length === 0 ? (
          <div className="py-32 text-center flex flex-col items-center justify-center bg-surface rounded-sm border border-dashed border-border">
            <div className="w-24 h-24 rounded-sm bg-surface-2 flex items-center justify-center text-muted-foreground mb-8 opacity-40 border border-border">
              <Briefcase size={64} />
            </div>
            <h3 className="text-xl font-semibold text-foreground mb-2">{t('noJobsFound')}</h3>
            <p className="text-muted-foreground text-sm font-semibold opacity-70">{t('tryDifferentSearchDesc')}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {filteredJobs.map((job) => (
              <motion.div
                key={job.id}
                layout
                onClick={() => {
                  setSelectedJob(job);
                  setShowDetailModal(true);
                }}
                className={cn(
                  "p-8 rounded-sm border transition-all cursor-pointer group relative overflow-hidden flex flex-col",
                  "bg-surface border-border hover:border-accent/50 hover:bg-surface-2"
                )}
              >
                <div className="flex gap-6 mb-6">
                  <div className="w-16 h-16 rounded-sm bg-surface border border-border flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform duration-500">
                    <Building2 size={32} className="text-accent" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-sm font-semibold mb-1 group-hover:text-accent transition-colors text-foreground">
                      {job.title}
                    </h3>
                    <div className="flex items-center gap-2 text-accent text-xs font-semibold tracking-[0.2em]">
                      <MapPin size={12} />
                      <span>{job.location}, {job.country}</span>
                    </div>
                  </div>
                </div>
                
                <div className="mt-auto flex items-center gap-4 text-xs text-muted-foreground font-semibold opacity-90">
                  <span className="flex items-center gap-1.5 px-3 py-1.5 bg-surface border border-border rounded-sm">
                    <Clock size={12} />
                    {new Date(job.created_at).toLocaleDateString()}
                  </span>
                  <span className="flex items-center gap-1.5 px-3 py-1.5 bg-accent/10 text-accent rounded-sm border border-accent/20">
                    <Globe size={12} />
                    {t('remoteFriendly')}
                  </span>
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </div>

      {/* Job Details Modal */}
      <AnimatePresence>
        {showDetailModal && selectedJob && (
          <div className="fixed inset-0 z-[999] flex items-center justify-center p-4 md:p-6 bg-black/80 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-surface w-full max-w-4xl max-h-[90vh] rounded-sm border border-border overflow-hidden flex flex-col relative z-[1000]"
            >
              <div className="p-6 border-b border-border flex items-center justify-between bg-surface shrink-0">
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 rounded-sm bg-surface-2 border border-border flex items-center justify-center shrink-0">
                    <Building2 size={24} className="text-accent" />
                  </div>
                  <h3 className="text-sm font-semibold text-foreground truncate max-w-[200px] md:max-w-md">
                    {selectedJob.title}
                  </h3>
                </div>
                <button 
                  onClick={() => setShowDetailModal(false)}
                  className="p-2 hover:bg-foreground/5 rounded-sm transition-all text-muted-foreground hover:text-foreground border border-transparent hover:border-border"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto bg-surface custom-scrollbar">
                <div className="p-8 md:p-12">
                  <div className="flex flex-col md:flex-row justify-between items-start gap-8 mb-12">
                    <div className="flex gap-8">
                      <div className="w-24 h-24 rounded-sm bg-surface-2 border border-border flex items-center justify-center shrink-0">
                        <Building2 size={48} className="text-accent" />
                      </div>
                      <div>
                        <h2 className="text-2xl md:text-3xl font-semibold mb-4 text-foreground leading-snug">{selectedJob.title}</h2>
                        <div className="flex flex-wrap gap-6 text-muted-foreground font-semibold text-xs">
                          <span className="flex items-center gap-2 text-accent">
                            <MapPin size={18} />
                            {selectedJob.location}, {selectedJob.country}
                          </span>
                          <span className="flex items-center gap-2 opacity-80">
                            <Clock size={18} />
                            {new Date(selectedJob.created_at).toLocaleDateString()}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex gap-3 mb-10">
                    <button className="bg-accent hover:opacity-90 text-accent-foreground font-semibold text-xs px-10 py-4 rounded-sm transition-all flex items-center justify-center gap-2 group active:scale-95 border border-accent/20">
                      {t('applyNow') || 'CANDIDATAR AGORA'}
                      <ArrowRight size={16} className="group-hover:translate-x-1.5 transition-transform" />
                    </button>
                    <button 
                      onClick={() => handleToggleSaveJob(selectedJob.id)}
                      className={cn(
                        "px-4 py-4 border rounded-sm transition-all active:scale-95",
                        savedJobIds.has(selectedJob.id) 
                          ? "bg-accent/10 border-accent text-accent" 
                          : "bg-surface border-border hover:bg-surface-2 text-foreground"
                      )}
                    >
                      <Bookmark size={18} className={cn(savedJobIds.has(selectedJob.id) && "fill-current text-accent")} />
                    </button>
                  </div>

                  <div className="space-y-12">
                    <div>
                      <div className="flex items-center gap-3 mb-6 border-b border-border pb-4">
                         <div className="w-1.5 h-6 bg-accent rounded-sm" />
                         <h3 className="text-sm font-semibold text-accent">{t('jobDescription')}</h3>
                      </div>
                      <div className="text-muted-foreground leading-relaxed whitespace-pre-wrap text-sm font-semibold bg-surface-2 p-8 rounded-sm border border-border opacity-90">
                        {selectedJob.description}
                      </div>
                    </div>

                    <div className="pt-10 border-t border-border flex items-center justify-between bg-surface-2/40 -mx-12 px-12 py-8 mt-12">
                      <div className="flex items-center gap-4">
                        <div className="w-14 h-14 rounded-sm overflow-hidden border border-border p-0.5 bg-surface">
                          <Avatar 
                            src={selectedJob.author?.avatar_url} 
                            className="w-full h-full rounded-sm"
                          />
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground font-semibold mb-1">{t('postedBy')}</p>
                          <p className="text-sm font-semibold text-foreground">{selectedJob.author?.full_name || t('recruiterEDX')}</p>
                        </div>
                      </div>
                      <button className="px-5 py-3 bg-surface border border-border hover:bg-surface-2 text-foreground text-xs font-semibold rounded-sm transition-all flex items-center gap-2 active:scale-95">
                        {t('viewProfile')}
                        <ExternalLink size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Post Job Modal */}
      <AnimatePresence>
        {showPostModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowPostModal(false)}
              className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-2xl bg-surface-2 border border-border rounded-md overflow-hidden"
            >
              <div className="p-8">
                <div className="flex items-center justify-between mb-8">
                  <h2 className="text-xl font-semibold tracking-tighter flex items-center gap-3">
                    <PlusCircle className="text-blue-500" size={24} />
                    {t('postJob')}
                  </h2>
                  <button onClick={() => setShowPostModal(false)} className="p-2 hover:bg-foreground/5 rounded-md transition-colors">
                    <X size={24} />
                  </button>
                </div>

                <form onSubmit={handlePostJob} className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <label className="text-xs font-semibold text-slate-500 ml-1">{t('jobTitle')}</label>
                      <input 
                        required
                        type="text" 
                        placeholder={t('jobTitlePlaceholder')}
                        className="w-full bg-surface border border-border rounded-md px-4 py-3 focus:border-blue-500 outline-none transition-colors text-sm font-bold"
                        value={newJob.title}
                        onChange={(e) => setNewJob({...newJob, title: e.target.value})}
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs font-semibold text-slate-500 ml-1">{t('jobLocation')}</label>
                      <input 
                        required
                        type="text" 
                        placeholder={t('jobLocationPlaceholder')}
                        className="w-full bg-surface border border-border rounded-md px-4 py-3 focus:border-blue-500 outline-none transition-colors text-sm font-bold"
                        value={newJob.location}
                        onChange={(e) => setNewJob({...newJob, location: e.target.value})}
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-slate-500 ml-1">{t('country')}</label>
                    <input 
                      required
                      type="text" 
                      placeholder={t('countryPlaceholder')}
                      className="w-full bg-surface border border-border rounded-md px-4 py-3 focus:border-blue-500 outline-none transition-colors text-sm font-bold"
                      value={newJob.country}
                      onChange={(e) => setNewJob({...newJob, country: e.target.value})}
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-slate-500 ml-1">{t('jobDescription')}</label>
                    <textarea 
                      required
                      rows={6}
                      placeholder={t('jobDescPlaceholder')}
                      className="w-full bg-surface border border-border rounded-md px-4 py-3 focus:border-blue-500 outline-none transition-colors resize-none text-sm font-medium"
                      value={newJob.description}
                      onChange={(e) => setNewJob({...newJob, description: e.target.value})}
                    />
                  </div>

                  <button 
                    type="submit"
                    disabled={isPosting}
                    className="w-full bg-blue-600 text-black font-semibold text-sm py-4 rounded-md hover:bg-blue-700 transition-all flex items-center justify-center gap-2 disabled:opacity-50 active:scale-95"
                  >
                    {isPosting ? <Loader2 className="animate-spin" size={20} /> : <CheckCircle2 size={20} />}
                    {isPosting ? t('publishing') : t('publish')}
                  </button>
                </form>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
