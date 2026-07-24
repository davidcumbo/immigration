import React, { useState, useEffect } from 'react';
import { Search, MapPin, Briefcase, PlusCircle, Loader2, Globe, Building2, Clock, X, CheckCircle2, ArrowRight, ExternalLink, Bookmark, Filter } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';
import { motion, AnimatePresence } from 'motion/react';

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
import { useParams } from 'react-router-dom';
import { JobCardSkeleton, Skeleton } from '../components/ui/Skeleton';

export function JobsPage() {
  const { id: jobId } = useParams();
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [locationTerm, setLocationTerm] = useState('');
  const [showPostModal, setShowPostModal] = useState(false);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [isPosting, setIsPosting] = useState(false);
  const [session, setSession] = useState<any>(null);
  const [savedJobIds, setSavedJobIds] = useState<Set<string>>(new Set());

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
        setLoading(true);
        const { data: { session } } = await supabase.auth.getSession();
        setSession(session);

        const promises = [
          supabase
            .from('jobs')
            .select(`
              *,
              author:profiles(full_name, avatar_url)
            `)
            .order('created_at', { ascending: false })
        ];

        if (session) {
          promises.push(
            supabase
              .from('saved_items')
              .select('job_id')
              .eq('user_id', session.user.id)
              .eq('item_type', 'job')
          );
        }

        const [jobsRes, savedRes] = await Promise.all(promises as any[]);

        if (jobsRes.error) throw jobsRes.error;
        setJobs(jobsRes.data || []);
        
        // Don't auto-set selectedJob for modal, unless from URL
        if (jobId && jobsRes.data) {
          const job = jobsRes.data.find((j: any) => j.id === jobId);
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
  }, [jobId]);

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
      setLoading(true);
      const { data, error } = await supabase
        .from('jobs')
        .select(`
          *,
          author:profiles(full_name, avatar_url)
        `)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setJobs(data || []);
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
    <div className="min-h-screen bg-[#0a0a0b] text-white">
      <div className="max-w-7xl mx-auto px-4 relative z-10">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-12 py-8 border-b border-[#343536]">
          <div className="flex items-center gap-6">
            <div className="w-16 h-16 bg-[#1d9bf0]/10 rounded-sm flex items-center justify-center border border-[#1d9bf0]/20">
              <Briefcase size={32} className="text-[#1d9bf0]" />
            </div>
            <div>
              <h1 className="text-[15px] font-black uppercase tracking-widest text-white mb-2 italic">
                {t('jobPortal')}
              </h1>
              <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest italic leading-relaxed">
                {t('careerOpportunitiesDesc')}
              </p>
            </div>
          </div>
          
          <button 
            onClick={() => session ? setShowPostModal(true) : (window.location.href = '/auth')}
            className="px-8 py-4 bg-milk text-slate-900 font-black uppercase tracking-widest text-[10px] rounded-sm hover:opacity-90 transition-all shadow-lg italic flex items-center gap-3"
          >
            <PlusCircle size={18} />
            {t('postJob')}
          </button>
        </div>

        {/* Search */}
        <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-4 flex flex-col md:flex-row gap-4 items-center justify-between shadow-md mb-12">
          <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
            <span className="text-gray-400 text-xs font-bold flex items-center gap-1.5 bg-[#272729] px-3 py-1.5 rounded-sm border border-[#343536]">
              <Filter size={13} className="text-[#1d9bf0]" />
              {t('filters') || 'Filtrar por:'}
            </span>
            
            {/* Location Filter Input */}
            <div className="relative">
              <MapPin size={12} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
              <input 
                type="text" 
                value={locationTerm}
                onChange={(e) => setLocationTerm(e.target.value)}
                placeholder={t('location') || 'Localização'}
                className="bg-[#1a1a1b] border border-[#343536] hover:border-gray-500 rounded-sm text-xs pl-8 pr-3 py-1.5 text-white focus:outline-none focus:ring-1 focus:ring-[#1d9bf0] transition-all placeholder:text-gray-500 w-44"
              />
              {locationTerm && (
                <button onClick={() => setLocationTerm('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white">
                  <X size={10} />
                </button>
              )}
            </div>
          </div>

          {/* Search Bar */}
          <div className="relative w-full md:w-72">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input 
              type="text" 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('searchJobs') || 'Pesquisar empregos...'}
              className="w-full bg-[#1a1a1b] border border-[#343536] hover:border-gray-500 focus:border-[#1d9bf0] focus:outline-none rounded-sm text-xs pl-9 pr-3 py-1.5 text-white transition-all placeholder:text-gray-500"
            />
            {searchTerm && (
              <button onClick={() => setSearchTerm('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white">
                <X size={12} />
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-8">
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <JobCardSkeleton key={i} />
            ))}
          </div>
        ) : filteredJobs.length === 0 ? (
          <div className="py-32 text-center flex flex-col items-center justify-center bg-[#1a1a1b] rounded-sm border border-dashed border-[#343536] shadow-sm">
            <div className="w-24 h-24 rounded-sm bg-[#272729] flex items-center justify-center text-[#818384] mb-8 opacity-40 border border-[#343536]">
              <Briefcase size={64} />
            </div>
            <h3 className="text-xl font-black text-white mb-2 uppercase tracking-widest italic">{t('noJobsFound')}</h3>
            <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest opacity-70 italic">{t('tryDifferentSearchDesc')}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredJobs.map((job) => (
              <motion.div
                key={job.id}
                layout
                onClick={() => {
                  setSelectedJob(job);
                  setShowDetailModal(true);
                }}
                className={cn(
                  "p-8 rounded-sm border transition-all cursor-pointer group relative overflow-hidden shadow-sm flex flex-col",
                  "bg-[#1a1a1b] border-[#343536] hover:border-[#1d9bf0]/50 hover:bg-[#272729]"
                )}
              >
                <div className="flex gap-6 mb-6">
                  <div className="w-16 h-16 rounded-sm bg-[#1a1a1b] border border-[#343536] flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform duration-500 shadow-sm">
                    <Building2 size={32} className="text-[#1d9bf0]" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-[12px] font-black mb-1 group-hover:text-[#1d9bf0] transition-colors uppercase tracking-widest italic text-white">
                      {job.title}
                    </h3>
                    <div className="flex items-center gap-2 text-[#1d9bf0] text-[9px] font-black uppercase tracking-[0.2em] italic">
                      <MapPin size={12} />
                      <span>{job.location}, {job.country}</span>
                    </div>
                  </div>
                </div>
                
                <div className="mt-auto flex items-center gap-4 text-[8px] text-[#818384] uppercase tracking-widest font-black opacity-90 italic">
                  <span className="flex items-center gap-1.5 px-3 py-1.5 bg-[#1a1a1b] border border-[#343536] rounded-sm">
                    <Clock size={12} />
                    {new Date(job.created_at).toLocaleDateString()}
                  </span>
                  <span className="flex items-center gap-1.5 px-3 py-1.5 bg-[#1d9bf0]/10 text-[#1d9bf0] rounded-sm border border-[#1d9bf0]/20">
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
              className="bg-[#1a1a1b] w-full max-w-4xl max-h-[90vh] rounded-sm border border-[#343536] overflow-hidden flex flex-col shadow-2xl relative z-[1000]"
            >
              <div className="p-6 border-b border-[#343536] flex items-center justify-between bg-[#1a1a1b] shrink-0">
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 rounded-sm bg-[#272729] border border-[#343536] flex items-center justify-center shrink-0">
                    <Building2 size={24} className="text-[#1d9bf0]" />
                  </div>
                  <h3 className="text-[12px] font-black uppercase tracking-widest text-white truncate max-w-[200px] md:max-w-md italic">
                    {selectedJob.title}
                  </h3>
                </div>
                <button 
                  onClick={() => setShowDetailModal(false)}
                  className="p-2 hover:bg-white/5 rounded-sm transition-all text-[#818384] hover:text-white border border-transparent hover:border-[#343536]"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto bg-[#1a1a1b] custom-scrollbar">
                <div className="p-8 md:p-12">
                  <div className="flex flex-col md:flex-row justify-between items-start gap-8 mb-12">
                    <div className="flex gap-8">
                      <div className="w-24 h-24 rounded-sm bg-[#272729] border border-[#343536] flex items-center justify-center shadow-sm shrink-0">
                        <Building2 size={48} className="text-[#1d9bf0]" />
                      </div>
                      <div>
                        <h2 className="text-2xl md:text-3xl font-black tracking-widest uppercase mb-4 text-white italic leading-snug">{selectedJob.title}</h2>
                        <div className="flex flex-wrap gap-6 text-[#818384] font-black text-[9px] uppercase tracking-widest italic">
                          <span className="flex items-center gap-2 text-[#1d9bf0]">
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
                    <button className="bg-[#1d9bf0] hover:opacity-90 text-black font-black uppercase tracking-widest text-[9px] px-10 py-4 rounded-sm transition-all flex items-center justify-center gap-2 group shadow-sm active:scale-95 italic border border-[#1d9bf0]/20">
                      {t('applyNow') || 'CANDIDATAR AGORA'}
                      <ArrowRight size={16} className="group-hover:translate-x-1.5 transition-transform" />
                    </button>
                    <button 
                      onClick={() => handleToggleSaveJob(selectedJob.id)}
                      className={cn(
                        "px-4 py-4 border rounded-sm transition-all shadow-sm active:scale-95",
                        savedJobIds.has(selectedJob.id) 
                          ? "bg-[#1d9bf0]/10 border-[#1d9bf0] text-[#1d9bf0]" 
                          : "bg-[#1a1a1b] border-[#343536] hover:bg-[#272729] text-white"
                      )}
                    >
                      <Bookmark size={18} className={cn(savedJobIds.has(selectedJob.id) && "fill-current text-[#1d9bf0]")} />
                    </button>
                  </div>

                  <div className="space-y-12">
                    <div>
                      <div className="flex items-center gap-3 mb-6 border-b border-[#343536] pb-4">
                         <div className="w-1.5 h-6 bg-[#1d9bf0] rounded-sm" />
                         <h3 className="text-[12px] font-black uppercase tracking-widest text-[#1d9bf0] italic">{t('jobDescription')}</h3>
                      </div>
                      <div className="text-[#818384] leading-relaxed whitespace-pre-wrap text-[11px] font-black uppercase tracking-widest bg-[#272729] p-8 rounded-sm border border-[#343536] italic opacity-90 shadow-sm">
                        {selectedJob.description}
                      </div>
                    </div>

                    <div className="pt-10 border-t border-[#343536] flex items-center justify-between bg-[#272729]/40 -mx-12 px-12 py-8 mt-12">
                      <div className="flex items-center gap-4">
                        <div className="w-14 h-14 rounded-sm overflow-hidden border border-[#343536] p-0.5 shadow-sm bg-[#1a1a1b]">
                          <Avatar 
                            src={selectedJob.author?.avatar_url} 
                            className="w-full h-full rounded-sm"
                          />
                        </div>
                        <div>
                          <p className="text-[8px] text-[#818384] uppercase tracking-widest font-black mb-1 italic">{t('postedBy')}</p>
                          <p className="text-[11px] font-black text-white uppercase tracking-widest italic">{selectedJob.author?.full_name || t('recruiterEDX')}</p>
                        </div>
                      </div>
                      <button className="px-5 py-3 bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] text-white text-[9px] font-black uppercase tracking-widest rounded-sm transition-all flex items-center gap-2 active:scale-95 italic">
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
              className="relative w-full max-w-2xl bg-[#242526] border border-white/10 rounded-md overflow-hidden shadow-2xl"
            >
              <div className="p-8">
                <div className="flex items-center justify-between mb-8">
                  <h2 className="text-xl font-black uppercase tracking-tighter flex items-center gap-3">
                    <PlusCircle className="text-blue-500" size={24} />
                    {t('postJob')}
                  </h2>
                  <button onClick={() => setShowPostModal(false)} className="p-2 hover:bg-white/5 rounded-md transition-colors">
                    <X size={24} />
                  </button>
                </div>

                <form onSubmit={handlePostJob} className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <label className="text-[9px] font-black uppercase tracking-widest text-slate-500 ml-1">{t('jobTitle')}</label>
                      <input 
                        required
                        type="text" 
                        placeholder={t('jobTitlePlaceholder')}
                        className="w-full bg-[#18191a] border border-white/10 rounded-md px-4 py-3 focus:border-blue-500 outline-none transition-colors text-[11px] font-bold uppercase tracking-widest"
                        value={newJob.title}
                        onChange={(e) => setNewJob({...newJob, title: e.target.value})}
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-[9px] font-black uppercase tracking-widest text-slate-500 ml-1">{t('jobLocation')}</label>
                      <input 
                        required
                        type="text" 
                        placeholder={t('jobLocationPlaceholder')}
                        className="w-full bg-[#18191a] border border-white/10 rounded-md px-4 py-3 focus:border-blue-500 outline-none transition-colors text-[11px] font-bold uppercase tracking-widest"
                        value={newJob.location}
                        onChange={(e) => setNewJob({...newJob, location: e.target.value})}
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-[9px] font-black uppercase tracking-widest text-slate-500 ml-1">{t('country')}</label>
                    <input 
                      required
                      type="text" 
                      placeholder={t('countryPlaceholder')}
                      className="w-full bg-[#18191a] border border-white/10 rounded-md px-4 py-3 focus:border-blue-500 outline-none transition-colors text-[11px] font-bold uppercase tracking-widest"
                      value={newJob.country}
                      onChange={(e) => setNewJob({...newJob, country: e.target.value})}
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-[9px] font-black uppercase tracking-widest text-slate-500 ml-1">{t('jobDescription')}</label>
                    <textarea 
                      required
                      rows={6}
                      placeholder={t('jobDescPlaceholder')}
                      className="w-full bg-[#18191a] border border-white/10 rounded-md px-4 py-3 focus:border-blue-500 outline-none transition-colors resize-none text-[11px] font-medium"
                      value={newJob.description}
                      onChange={(e) => setNewJob({...newJob, description: e.target.value})}
                    />
                  </div>

                  <button 
                    type="submit"
                    disabled={isPosting}
                    className="w-full bg-blue-600 text-black font-black uppercase tracking-widest text-[10px] py-4 rounded-md hover:bg-blue-700 transition-all flex items-center justify-center gap-2 disabled:opacity-50 shadow-lg active:scale-95"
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
