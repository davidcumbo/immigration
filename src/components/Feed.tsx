import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Heart, MessageCircle, Share2, Bookmark, CheckCircle2, Check, Image as ImageIcon, Send, User, Volume2, VolumeX, X, Loader2, Video, MapPin, Smile, ShoppingBag, Briefcase, Globe, Calendar, Rss, ArrowRight, Shield, Star, Plus, Bed, Home, ChevronRight } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { Session } from '@supabase/supabase-js';
import { useNavigate, Link } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { useBooking } from '../lib/BookingContext';
import { PostCard, PostProps } from './PostCard';
import { Stories } from './Stories';
import { TurismoFeedCard } from './TurismoFeedCard';
import { TurismoJourneyFeedCard } from './TurismoJourneyFeedCard';
import { EventFeedCard } from './EventFeedCard';
import { CommentSection } from './CommentSection';
import { ShareMenu } from './ShareMenu';
import { RichTextEditor, RichTextToolbar } from './RichTextEditor';
import { mapSlideRows, POST_SLIDES_SELECT } from '../lib/postSlides';
import { FEED_QUERY_KEY, FEED_FRESHNESS } from '../lib/feedQuery';
import { Editor } from '@tiptap/react';
import { formatDistanceToNow } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { PostSkeleton } from './ui/Skeleton';
import { Avatar } from './Avatar';
import { DEFAULT_BLOG_POSTS, DEFAULT_NEWS_POSTS } from '../pages/BlogPage';

import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';

export function Feed() {
  const { session } = useAuth();
  const { t } = useLanguage();
  const loaderRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  const { translateValue } = useLanguage();

  const [sidebarJobs, setSidebarJobs] = useState<any[]>([]);
  const [sidebarAccommodations, setSidebarAccommodations] = useState<any[]>([]);
  const [sidebarSpecialists, setSidebarSpecialists] = useState<any[]>([]);
  const [sidebarNews, setSidebarNews] = useState<any[]>([]);
  const [sidebarArticles, setSidebarArticles] = useState<any[]>([]);
  const [loadingSidebar, setLoadingSidebar] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    const fetchSidebarData = async () => {
      try {
        setLoadingSidebar(true);

        // 1. Fetch News & Blog Articles from blog_posts table
        const { data: dbPosts } = await supabase
          .from('blog_posts')
          .select('*')
          .eq('is_published', true)
          .order('created_at', { ascending: false });

        let newsList = DEFAULT_NEWS_POSTS;
        let blogList = DEFAULT_BLOG_POSTS;

        if (dbPosts && dbPosts.length > 0) {
          const fetchedNews = dbPosts.filter(post => post.id.startsWith('news-') || post.category === 'Notícias');
          const fetchedBlog = dbPosts.filter(post => !(post.id.startsWith('news-') || post.category === 'Notícias'));
          
          if (fetchedNews.length > 0) {
            const uniqueNews = fetchedNews.filter(
              dbNews => !DEFAULT_NEWS_POSTS.some(defNews => defNews.slug === dbNews.slug)
            );
            newsList = [...uniqueNews, ...DEFAULT_NEWS_POSTS];
          }
          if (fetchedBlog.length > 0) {
            const uniqueBlog = fetchedBlog.filter(
              dbBlog => !DEFAULT_BLOG_POSTS.some(defBlog => defBlog.slug === dbBlog.slug)
            );
            blogList = [...uniqueBlog, ...DEFAULT_BLOG_POSTS];
          }
        }
        setSidebarNews(newsList.slice(0, 3));
        setSidebarArticles(blogList.slice(0, 3));

        // 2. Fetch Jobs
        const { data: jobsData } = await supabase
          .from('jobs')
          .select(`
            *,
            author:profiles(full_name, avatar_url)
          `)
          .order('created_at', { ascending: false })
          .limit(3);

        const fallbackJobs = [
          {
            id: 'job-default-1',
            title: 'Consultor de Imigração Júnior',
            location: 'Lisboa, Portugal',
            country: 'Portugal',
            description: 'Auxílio em processos de solicitação de visto e residência para cidadãos estrangeiros.',
            created_at: new Date().toISOString(),
            author: {
              full_name: 'IMMIH Team'
            }
          },
          {
            id: 'job-default-2',
            title: 'Analista de Relocação',
            location: 'Porto, Portugal',
            country: 'Portugal',
            description: 'Auxílio em integração de novos residentes, busca de moradia e serviços locais.',
            created_at: new Date().toISOString(),
            author: {
              full_name: 'EDX Group'
            }
          }
        ];

        setSidebarJobs(jobsData && jobsData.length > 0 ? jobsData : fallbackJobs);

        // 3. Fetch Accommodations
        const { data: accData } = await supabase
          .from('accommodations')
          .select(`
            *,
            profiles:owner_id(full_name, avatar_url)
          `)
          .eq('status', 'active')
          .order('created_at', { ascending: false })
          .limit(3);

        const fallbackAccommodations = [
          {
            id: 'acc-default-1',
            title: 'Estúdio Moderno no Centro de Lisboa',
            price: 850,
            currency: 'EUR',
            location_city: 'Lisboa',
            location_country: 'Portugal',
            property_type: 'Estúdio',
            rooms: 1,
            bathrooms: 1,
            images: ['https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?q=80&w=600'],
            expenses_included: true
          },
          {
            id: 'acc-default-2',
            title: 'Quarto em Apartamento Compartilhado - Porto',
            price: 450,
            currency: 'EUR',
            location_city: 'Porto',
            location_country: 'Portugal',
            property_type: 'Quarto',
            rooms: 3,
            bathrooms: 2,
            images: ['https://images.unsplash.com/photo-1598928506311-c55ded91a20c?q=80&w=600'],
            expenses_included: false
          }
        ];

        setSidebarAccommodations(accData && accData.length > 0 ? accData : fallbackAccommodations);

        // 4. Fetch Specialists
        const { data: specsData } = await supabase
          .from('business_profiles')
          .select('*')
          .limit(3);

        const fallbackSpecialists = [
          {
            id: 'spec-default-1',
            business_name: 'Dra. Sandra Ramos',
            categories: ['Vistos'],
            logo_url: '',
            location: 'Lisboa, Portugal',
            is_verified: true
          },
          {
            id: 'spec-default-2',
            business_name: 'Global Relocation Services',
            categories: ['Relocação'],
            logo_url: '',
            location: 'Porto, Portugal',
            is_verified: true
          }
        ];

        setSidebarSpecialists(specsData && specsData.length > 0 ? specsData : fallbackSpecialists);

      } catch (err) {
        console.error('Error fetching sidebar data for Feed:', err);
      } finally {
        setLoadingSidebar(false);
      }
    };

    fetchSidebarData();
  }, []);

  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading,
    isRefetching,
  } = useInfiniteQuery({
    queryKey: FEED_QUERY_KEY,
    queryFn: async ({ pageParam = 0 }: { pageParam?: number }) => {
      // Fetch posts
      const PAGE_SIZE_POSTS = 20;
      const { data: postsData, error: postsError } = await supabase
        .from('posts')
        .select(`
          *,
          author:profiles(name:full_name, avatar:avatar_url, role),
          business:business_profiles(id, name:business_name, avatar:logo_url, is_verified, public_id),
          stamps:stamps(author_id),
          comments:comments(id),
          ${POST_SLIDES_SELECT}
        `)
        .order('created_at', { ascending: false })
        .range(pageParam * PAGE_SIZE_POSTS, (pageParam + 1) * PAGE_SIZE_POSTS - 1);

      if (postsError) throw postsError;

      // Extract formatted items (same logic as before)
      const formattedPosts = postsData.map((post: any) => {
        const isBusinessPost = !!post.business_id && !!post.business;
        const authorName = isBusinessPost ? post.business.name : (post.author?.name || t('anonymous'));
        const handle = `@${(authorName || 'anonymous').toLowerCase().replace(/\s+/g, '')}`;
        const isStamped = session ? post.stamps?.some((s: any) => s.author_id === session.user.id) : false;
        
        return {
          id: post.id,
          type: 'post',
          author: {
            id: isBusinessPost ? post.business.id : post.author_id,
            name: authorName,
            handle: handle,
            avatar: isBusinessPost ? post.business.avatar : (post.author?.avatar || ''),
            isVerified: isBusinessPost ? post.business.is_verified : (post.author?.role === 'admin'),
            isBusiness: isBusinessPost,
            public_id: isBusinessPost ? post.business.public_id : null,
          },
          content: post.content,
          title: post.title,
          image: post.image_url,
          youtube_url: post.youtube_url,
          slides: mapSlideRows(post.slides),
          likes: post.stamps?.length || 0,
          comments: post.comments?.length || 0,
          timestamp: post.created_at,
          isStamped: isStamped,
        };
      });

      // Fetch turismo (Simplified for demonstration, ideally this would also be optimized)
      const { data: turismoData } = await supabase.rpc('get_paginated_turismo_posts', { 
        p_limit: 10,
        p_cursor: pageParam === 0 ? null : null // Add real cursor logic if possible
      });

      // Fetch turismo journeys from database
      const { data: journeysData } = await supabase
        .from('turismo_journeys')
        .select(`
          *,
          profiles:user_id (
            full_name,
            avatar_url,
            role
          )
        `)
        .or('status.eq.published,status.is.null')
        .order('created_at', { ascending: false })
        .range(pageParam * 5, (pageParam + 1) * 5 - 1);

      const formattedJourneys = (journeysData || []).map((j: any) => {
        const authorName = j.profiles?.full_name || t('anonymous') || t('userSingular');
        const handle = `@${(authorName || 'anonymous').toLowerCase().replace(/\s+/g, '')}`;
        return {
          id: j.id,
          type: 'turismo_journey',
          author: {
            id: j.user_id,
            name: authorName,
            handle: handle,
            avatar: j.profiles?.avatar_url || '',
            isVerified: j.profiles?.role === 'admin',
          },
          title: j.title,
          description: j.description,
          objective: j.objective,
          image: j.media_url,
          timestamp: j.created_at,
        };
      });

      // Fetch newly created community events
      const { data: eventsData } = await supabase
        .from('events')
        .select('id, title, description, category, city, event_date, start_time, max_participants, participant_count, created_at, countries(name)')
        .order('created_at', { ascending: false })
        .range(pageParam * 5, (pageParam + 1) * 5 - 1);

      const formattedEvents = (eventsData || []).map((e: any) => ({
        id: e.id,
        type: 'event',
        title: e.title,
        description: e.description,
        category: e.category,
        city: e.city,
        country_name: e.countries?.name,
        event_date: e.event_date,
        start_time: e.start_time,
        participant_count: e.participant_count,
        max_participants: e.max_participants,
        timestamp: e.created_at,
      }));

      // Merge and sort posts, journeys and events chronologically by timestamp —
      // each item stands on its own in the feed, independent of who else posted alongside it.
      const mergedItems = [
        ...formattedPosts,
        ...formattedJourneys,
        ...formattedEvents
      ];

      // Sort DESC by timestamp to ensure newer items appear at the top
      mergedItems.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

      // Interleave Turismo Post Group (Historias) every 5 items
      let interleaved: any[] = [];
      let tIdx = 0;
      const tData = turismoData || [];

      for (let i = 0; i < mergedItems.length; i++) {
        interleaved.push(mergedItems[i]);

        // Interleave Turismo Post Group (Historias) every 5 items
        if ((interleaved.length % 5 === 0) && tIdx < tData.length) {
          const chunk = tData.slice(tIdx, tIdx + 3);
          if (chunk.length > 0) {
            interleaved.push({
              id: `turismo-group-${pageParam}-${tIdx}`,
              type: 'turismo_group',
              posts: chunk
            });
            tIdx += chunk.length;
          }
        }
      }

      return {
        items: interleaved,
        nextPage: postsData.length === PAGE_SIZE_POSTS ? pageParam + 1 : undefined,
      };
    },
    initialPageParam: 0,
    getNextPageParam: (lastPage) => lastPage.nextPage,
    // Without these the persisted snapshot is never revalidated — see feedQuery.ts.
    ...FEED_FRESHNESS,
  });

  // Flattened items for rendering
  const feedItems = useMemo(() => data?.pages.flatMap(page => page.items) || [], [data]);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasNextPage && !isFetchingNextPage) {
          fetchNextPage();
        }
      },
      { threshold: 0.1 }
    );
    if (loaderRef.current) observer.observe(loaderRef.current);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  if (isLoading) {
    return (
      <div className="max-w-7xl mx-auto px-1 sm:px-4 lg:px-8 py-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-4">
            <PostSkeleton />
            <PostSkeleton />
            <PostSkeleton />
          </div>
          <div className="lg:col-span-4 space-y-6 hidden lg:block">
            <div className="bg-surface border border-border/50 rounded-sm p-5 h-64 animate-pulse" />
            <div className="bg-surface border border-border/50 rounded-sm p-5 h-64 animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div 
      className="max-w-7xl mx-auto px-1 sm:px-4 lg:px-8 py-4 relative min-h-screen" 
      data-loading={isLoading}
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Left Column: Feed and Stories */}
        <div className="lg:col-span-8 space-y-6 max-w-2xl w-full mx-auto">
          <div className="relative z-10">
            {/* Stories Section */}
            <Stories />

            <div 
              className="flex flex-col gap-[10px] relative overflow-hidden"
            >
              <div className="relative z-10 flex flex-col gap-[10px]">
                {feedItems.map(item => {
                  // Match each type explicitly. A catch-all `else` here is what made a
                  // stale cached item render as the wrong card entirely — an unknown
                  // shape must render nothing, never fall through to another card.
                  if (item.type === 'post') {
                    return (
                      <PostCard key={item.id} post={item} session={session} className="mb-0" />
                    );
                  }
                  if (item.type === 'turismo_journey') {
                    return (
                      <TurismoJourneyFeedCard key={item.id} journey={item} session={session} className="mb-0" />
                    );
                  }
                  if (item.type === 'turismo_group' && item.posts?.length > 0) {
                    return (
                      <div key={item.id} className="mb-0">
                        <TurismoFeedCard posts={item.posts} session={session} className="mb-0" />
                      </div>
                    );
                  }
                  if (item.type === 'event') {
                    return (
                      <EventFeedCard key={item.id} event={item} session={session} className="mb-0" />
                    );
                  }
                  return null;
                })}
              </div>
            </div>

            {/* Infinite Scroll Loader */}
            <div ref={loaderRef} className="py-8 flex justify-center w-full">
              {isFetchingNextPage && (
                <div className="w-full space-y-4">
                  <PostSkeleton />
                </div>
              )}
              {!hasNextPage && feedItems.length > 0 && (
                <p className="text-muted-foreground text-sm">{t('noMorePosts') || 'Você chegou ao fim do feed.'}</p>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: News, Jobs, Accommodations, Blog Articles & Specialists */}
        <div className="lg:col-span-4 space-y-6 hidden lg:block">
          
          {/* 1. PLANTÃO DE NOTÍCIAS (News Section) */}
          <div className="bg-surface border border-border/50 rounded-sm p-5">
            <div className="flex items-center justify-between gap-2 mb-4 border-b border-border/50 pb-3">
              <div className="flex items-center gap-2">
                <Rss size={16} className="text-accent animate-pulse" />
                <h3 className="text-xs font-semibold text-foreground">{t('breakingNews')}</h3>
              </div>
              <Link to="/blog" className="text-sm font-semibold text-accent hover:underline flex items-center gap-0.5">
                {t('viewAllFem')} <ChevronRight size={10} />
              </Link>
            </div>
            
            {loadingSidebar ? (
              <div className="space-y-4 animate-pulse">
                {[1, 2].map(i => (
                  <div key={i} className="h-16 bg-surface-2 rounded-sm" />
                ))}
              </div>
            ) : sidebarNews.length === 0 ? (
              <p className="text-sm text-muted-foreground font-semibold">{t('noNewsAvailable')}</p>
            ) : (
              <div className="space-y-4">
                {sidebarNews.map((news) => (
                  <div 
                    key={news.id} 
                    onClick={() => navigate(`/blog?slug=${news.slug}`)}
                    className="group cursor-pointer bg-surface-2/30 p-3 rounded-sm border border-border/50 hover:border-accent/30 transition-all flex gap-3"
                  >
                    {news.cover_image && (
                      <div className="w-14 h-14 rounded-sm overflow-hidden shrink-0 bg-surface-2 border border-border/50">
                        <img src={news.cover_image} alt={news.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" referrerPolicy="no-referrer" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center gap-1.5 mb-1">
                          <span className={cn(
                            "text-xs font-semibold px-1.5 py-0.5 rounded-sm",
                            news.urgency === 'alta' ? "bg-accent/20 text-accent" : "bg-surface-2 text-muted-foreground"
                          )}>
                            {news.urgency === 'alta' ? 'Urgente' : 'Notícia'}
                          </span>
                          <span className="text-xs font-semibold text-muted-foreground">{news.category}</span>
                        </div>
                        <h4 className="text-sm font-semibold text-foreground tracking-tight line-clamp-2 group-hover:text-accent transition-colors">{news.title}</h4>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 2. OPORTUNIDADES DE TRABALHO (Jobs Section) */}
          <div className="bg-surface border border-border/50 rounded-sm p-5">
            <div className="flex items-center justify-between gap-2 mb-4 border-b border-border/50 pb-3">
              <div className="flex items-center gap-2">
                <Briefcase size={16} className="text-accent" />
                <h3 className="text-xs font-semibold text-foreground">{t('recentJobs')}</h3>
              </div>
              <Link to="/jobs" className="text-sm font-semibold text-accent hover:underline flex items-center gap-0.5">
                {t('viewAllPlural')} <ChevronRight size={10} />
              </Link>
            </div>
            
            {loadingSidebar ? (
              <div className="space-y-4 animate-pulse">
                {[1, 2].map(i => (
                  <div key={i} className="h-16 bg-surface-2 rounded-sm" />
                ))}
              </div>
            ) : sidebarJobs.length === 0 ? (
              <p className="text-sm text-muted-foreground font-semibold">{t('noRecentVacancies')}</p>
            ) : (
              <div className="space-y-3">
                {sidebarJobs.map((job) => (
                  <div 
                    key={job.id}
                    onClick={() => navigate(`/jobs/${job.id}`)}
                    className="group cursor-pointer bg-surface-2/30 p-3 rounded-sm border border-border/50 hover:border-accent/30 transition-all flex flex-col justify-between"
                  >
                    <div>
                      <h4 className="text-sm font-semibold text-foreground tracking-tight line-clamp-1 group-hover:text-accent transition-colors">{job.title}</h4>
                      <p className="text-xs text-muted-foreground font-bold mt-0.5 flex items-center gap-1">
                        <MapPin size={10} /> {job.location || job.country}
                      </p>
                    </div>
                    <div className="mt-2.5 pt-2 border-t border-border/30 flex items-center justify-between text-xs text-muted-foreground">
                      <span className="font-bold truncate max-w-[120px]">
                        Por {job.author?.full_name || 'Recrutador'}
                      </span>
                      <span className="text-xs font-semibold bg-accent/10 text-accent px-1.5 py-0.5 rounded-sm group-hover:bg-accent group-hover:text-foreground transition-all">
                        {t('applyBtn')}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 3. ALOJAMIENTOS EM DESTAQUE (Accommodations Section) */}
          <div className="bg-surface border border-border/50 rounded-sm p-5">
            <div className="flex items-center justify-between gap-2 mb-4 border-b border-border/50 pb-3">
              <div className="flex items-center gap-2">
                <Home size={16} className="text-accent" />
                <h3 className="text-xs font-semibold text-foreground">{t('recommendedAccommodations')}</h3>
              </div>
              <Link to="/accommodations" className="text-sm font-semibold text-accent hover:underline flex items-center gap-0.5">
                {t('viewAllPlural')} <ChevronRight size={10} />
              </Link>
            </div>
            
            {loadingSidebar ? (
              <div className="space-y-4 animate-pulse">
                {[1, 2].map(i => (
                  <div key={i} className="h-16 bg-surface-2 rounded-sm" />
                ))}
              </div>
            ) : sidebarAccommodations.length === 0 ? (
              <p className="text-sm text-muted-foreground font-semibold">{t('noAccommodationsAvailable')}</p>
            ) : (
              <div className="space-y-3">
                {sidebarAccommodations.map((acc) => (
                  <div 
                    key={acc.id}
                    onClick={() => navigate(`/accommodations/${acc.id}`)}
                    className="group cursor-pointer bg-surface-2/30 p-3 rounded-sm border border-border/50 hover:border-accent/30 transition-all flex gap-3"
                  >
                    {acc.images && acc.images[0] && (
                      <div className="w-14 h-14 rounded-sm overflow-hidden shrink-0 bg-surface-2 border border-border/50">
                        <img src={acc.images[0]} alt={acc.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" referrerPolicy="no-referrer" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1 flex flex-col justify-between">
                      <div>
                        <h4 className="text-sm font-semibold text-foreground tracking-tight line-clamp-1 group-hover:text-accent transition-colors">{acc.title}</h4>
                        <p className="text-xs text-muted-foreground font-bold flex items-center gap-1 mt-0.5">
                          <MapPin size={10} /> {acc.location_city}, {acc.location_country}
                        </p>
                      </div>
                      <div className="flex items-center justify-between mt-1 text-sm font-semibold text-accent">
                        <span>{acc.price} {acc.currency || 'EUR'}</span>
                        <span className="text-xs font-bold text-muted-foreground bg-surface-2 px-1.5 py-0.5 rounded-sm">
                          {acc.property_type}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 4. ARTIGOS DO BLOG (Blog Section) */}
          <div className="bg-surface border border-border/50 rounded-sm p-5">
            <div className="flex items-center justify-between gap-2 mb-4 border-b border-border/50 pb-3">
              <div className="flex items-center gap-2">
                <Globe size={16} className="text-accent" />
                <h3 className="text-xs font-semibold text-foreground">{t('blogArticles')}</h3>
              </div>
              <Link to="/blog" className="text-sm font-semibold text-accent hover:underline flex items-center gap-0.5">
                {t('viewAllPlural')} <ChevronRight size={10} />
              </Link>
            </div>
            
            {loadingSidebar ? (
              <div className="space-y-4 animate-pulse">
                {[1, 2].map(i => (
                  <div key={i} className="h-16 bg-surface-2 rounded-sm" />
                ))}
              </div>
            ) : sidebarArticles.length === 0 ? (
              <p className="text-sm text-muted-foreground font-semibold">{t('noArticlesAvailable')}</p>
            ) : (
              <div className="space-y-3">
                {sidebarArticles.map((article) => (
                  <div 
                    key={article.id}
                    onClick={() => navigate(`/blog?slug=${article.slug}`)}
                    className="group cursor-pointer bg-surface-2/30 p-3 rounded-sm border border-border/50 hover:border-accent/30 transition-all flex gap-3"
                  >
                    {article.cover_image && (
                      <div className="w-14 h-14 rounded-sm overflow-hidden shrink-0 bg-surface-2 border border-border/50">
                        <img src={article.cover_image} alt={article.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" referrerPolicy="no-referrer" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center gap-1.5 mb-1">
                          <span className="text-xs font-semibold text-accent bg-accent/10 px-1.5 py-0.5 rounded-sm">{article.category}</span>
                          <span className="text-xs font-semibold text-muted-foreground">{article.read_time} min</span>
                        </div>
                        <h4 className="text-sm font-semibold text-foreground tracking-tight line-clamp-2 group-hover:text-accent transition-colors">{article.title}</h4>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 5. ESPECIALISTAS RECOMENDADOS (Specialists Section) */}
          <div className="bg-surface border border-border/50 rounded-sm p-5">
            <div className="flex items-center justify-between gap-2 mb-4 border-b border-border/50 pb-3">
              <div className="flex items-center gap-2">
                <Star className="text-accent fill-accent" size={16} />
                <h3 className="text-xs font-semibold text-foreground">{t('recommendedSpecialists')}</h3>
              </div>
              <Link to="/specialists" className="text-sm font-semibold text-accent hover:underline flex items-center gap-0.5">
                {t('viewAllPlural')} <ChevronRight size={10} />
              </Link>
            </div>
            
            {loadingSidebar ? (
              <div className="space-y-4 animate-pulse">
                {[1, 2].map(i => (
                  <div key={i} className="h-16 bg-surface-2 rounded-sm" />
                ))}
              </div>
            ) : sidebarSpecialists.length === 0 ? (
              <p className="text-sm text-muted-foreground font-semibold">{t('noSpecialistsAvailable')}</p>
            ) : (
              <div className="space-y-3">
                {sidebarSpecialists.map((spec) => (
                  <div 
                    key={spec.id} 
                    onClick={() => navigate(`/specialists/${spec.id}`)}
                    className="flex items-center justify-between gap-3 bg-surface-2/30 p-2.5 rounded-sm border border-border/50 hover:border-accent/30 transition-all cursor-pointer group"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-full overflow-hidden shrink-0 border border-border/50 bg-surface-2">
                        <Avatar src={spec.logo_url || spec.avatar} className="w-full h-full" />
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-sm font-semibold text-foreground truncate tracking-tight flex items-center gap-1.5 group-hover:text-accent transition-colors">
                          {spec.business_name || spec.name}
                          {spec.is_verified && <CheckCircle2 size={10} className="text-accent fill-current" />}
                        </h4>
                        <p className="text-xs text-muted-foreground truncate font-bold mt-0.5">
                          {spec.categories?.[0] ? translateValue(spec.categories[0]) : 'Especialista'}
                        </p>
                      </div>
                    </div>
                    <ChevronRight size={14} className="text-muted-foreground group-hover:text-foreground transition-colors" />
                  </div>
                ))}
              </div>
            )}
          </div>

        </div>

      </div>
    </div>
  );
}

