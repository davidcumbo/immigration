import React, { useState, useEffect } from 'react';
import { Search as SearchIcon, Globe, Users, Briefcase, ArrowRight, ArrowLeft, Filter, X, FileText, GraduationCap, Home, User, MessageSquare, Star, MapPin, Bed, Bath, Building2, CheckCircle2, Clock, Zap, ShoppingBag, Calendar } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { cn } from '../lib/utils';
import { Avatar } from '../components/Avatar';
import { useBooking } from '../lib/BookingContext';
import { SearchResultSkeleton, Skeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';

interface SearchResult {
  id: string;
  type: 'post' | 'community' | 'profile' | 'business' | 'service' | 'accommodation' | 'scholarship' | 'job' | 'country' | 'event';
  title: string;
  subtitle?: string;
  image?: string;
  link: string;
  data?: any;
}

export function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQuery = searchParams.get('q') || '';
  const [query, setQuery] = useState(initialQuery);
  const [activeCategory, setActiveCategory] = useState('all');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [sortBy, setSortBy] = useState('relevance');
  const [timeFilter, setTimeFilter] = useState('all');
  const [selectedResult, setSelectedResult] = useState<SearchResult | null>(null);
  const { t } = useLanguage();
  const { openBooking } = useBooking();
  const navigate = useNavigate();

  const CATEGORIES = [
    { id: 'all', label: t('all') },
    { id: 'posts', label: t('posts'), icon: FileText },
    { id: 'communities', label: t('communities'), icon: Users },
    { id: 'businesses', label: t('businesses'), icon: Briefcase },
    { id: 'services', label: t('services'), icon: Briefcase },
  ];

  const SORT_OPTIONS = [
    { id: 'relevance', label: t('relevance') },
    { id: 'new', label: t('new') },
    { id: 'top', label: t('top') },
  ];

  const TIME_OPTIONS = [
    { id: 'all', label: t('allTime') },
    { id: 'day', label: t('past24h') },
    { id: 'week', label: t('pastWeek') },
    { id: 'month', label: t('pastMonth') },
    { id: 'year', label: t('pastYear') },
  ];

  useEffect(() => {
    if (initialQuery) {
      handleSearch(initialQuery);
    }
  }, [initialQuery]);

  const handleSearch = async (searchQuery: string) => {
    if (!searchQuery.trim()) return;
    
    // Check for direct public_id match
    if (searchQuery.trim().toUpperCase().startsWith('EDXIMMIG-USR-')) {
      const { data } = await supabase
        .from('business_profiles')
        .select('id')
        .eq('public_id', searchQuery.trim().toUpperCase())
        .maybeSingle();
      
      if (data) {
        navigate(`/specialists/${data.id}`);
        return;
      }
    }

    setLoading(true);
    setSearchParams({ q: searchQuery });

    // Expand query for multilingual support
    const expandQuery = (q: string) => {
      const lowerQ = q.toLowerCase().trim();
      const synonyms: Record<string, string[]> = {
        // Visa/Legal/Immigration
        'visa': ['visto', 'visa', 'visas'],
        'visto': ['visa', 'vistos'],
        'lawyer': ['advogado', 'avocat', 'jurudico', 'juridique'],
        'advogado': ['lawyer', 'avocat', 'defensor'],
        'avocat': ['lawyer', 'advogado'],
        'immigration': ['imigração', 'immigration', 'imigrar'],
        'imigração': ['immigration', 'emigração', 'estrangeiros'],
        'citizenship': ['cidadania', 'nationalité', 'citoyenneté'],
        'cidadania': ['citizenship', 'nationalité', 'citoyenneté', 'nacionalidade'],
        'nationalité': ['citizenship', 'cidadania', 'citoyenneté'],
        'passport': ['passaporte', 'passeport'],
        'passaporte': ['passport', 'passeport'],
        'passeport': ['passport', 'passaporte'],
        'legal': ['jurídico', 'legal', 'juridique', 'lei'],
        'juridique': ['legal', 'jurídico'],
        
        // Jobs/Work/Business
        'service': ['serviço', 'service', 'prestations', 'serviços', 'services'],
        'services': ['serviços', 'services', 'prestations', 'serviço', 'service'],
        'serviço': ['service', 'prestations', 'serviços', 'services'],
        'serviços': ['services', 'prestations', 'serviço', 'service'],
        'vagas': ['jobs', 'emplois', 'oportunidades', 'work', 'travail', 'vaga'],
        'vaga': ['job', 'emploi', 'poste', 'vagas'],
        'job': ['emprego', 'vaga', 'emploi', 'travail', 'work', 'job', 'jobs'],
        'jobs': ['empregos', 'vagas', 'emplois', 'job'],
        'emprego': ['job', 'emploi', 'vaga', 'trabalho', 'trabalhar'],
        'work': ['trabalho', 'travail', 'job', 'emprego'],
        'trabalho': ['work', 'travail', 'emprego', 'profissão'],
        'travail': ['work', 'trabalho', 'emploi'],
        'business': ['negócio', 'empresa', 'entreprise', 'affaire', 'business'],
        'negócio': ['business', 'entreprise', 'affaire'],
        'empresa': ['business', 'entreprise', 'société', 'corporação'],
        'entreprise': ['business', 'empresa', 'société'],
        'specialist': ['especialista', 'spécialiste', 'perito', 'expert'],
        'especialista': ['specialist', 'spécialiste', 'expert'],
        'spécialiste': ['specialist', 'especialista'],
        'hiring': ['contratando', 'recrutement', 'recherche', 'contratar'],
        'salario': ['salary', 'salaire', 'remuneração', 'rendimento'],
        'salary': ['salário', 'salaire'],
        'salaire': ['salary', 'salário'],
        
        // Housing/Accommodation
        'accommodation': ['alojamento', 'moradia', 'logement', 'hébergement', 'housing', 'quarto'],
        'housing': ['moradia', 'alojamento', 'logement', 'hébergement', 'habitat'],
        'alojamento': ['accommodation', 'logement', 'housing'],
        'moradia': ['accommodation', 'logement', 'housing', 'casa', 'residência'],
        'logement': ['accommodation', 'alojamento', 'moradia', 'hébergement'],
        'rent': ['aluguel', 'aluguer', 'loyer', 'louer', 'alugar'],
        'aluguel': ['rent', 'loyer', 'aluguer'],
        'aluguer': ['rent', 'loyer', 'aluguel'],
        'loyer': ['rent', 'aluguel', 'aluguer'],
        'apartment': ['apartamento', 'appartement', 'flat', 'studio'],
        'apartamento': ['apartment', 'appartement'],
        'appartement': ['apartment', 'apartamento'],
        'house': ['casa', 'maison'],
        'casa': ['house', 'maison', 'logement'],
        'maison': ['house', 'casa'],
        
        // Education/Scholarship
        'scholarship': ['bolsa', 'bourse', 'subsídio'],
        'bolsa': ['scholarship', 'bourse', 'auxílio'],
        'bourse': ['scholarship', 'bolsa'],
        'study': ['estudo', 'estudar', 'études', 'aprender'],
        'estudo': ['study', 'études', 'académico'],
        'études': ['study', 'estudo'],
        'university': ['universidade', 'université', 'faculdade', 'ensino superior'],
        'universidade': ['university', 'université', 'faculdade'],
        'université': ['university', 'universidade'],
        'education': ['educação', 'éducation', 'ensino', 'formação'],
        'educação': ['education', 'éducation'],
        'éducation': ['education', 'educação'],

        // General/Travel
        'travel': ['viagem', 'voyage', 'turismo', 'visitar'],
        'viagem': ['travel', 'voyage', 'turismo'],
        'voyage': ['travel', 'viagem', 'tourisme'],
        'help': ['ajuda', 'aide', 'suporte', 'assistance', 'ajudar'],
        'ajuda': ['help', 'aide', 'assistência'],
        'aide': ['help', 'ajuda', 'assistance'],
        'guide': ['guia', 'guide', 'orientação'],
        'guia': ['guide', 'manuel', 'roteiro'],
        'news': ['notícias', 'nouvelles', 'actualités', 'notícia'],
        'notícias': ['news', 'nouvelles'],
        'nouvelles': ['news', 'notícias', 'actualités'],
        'contact': ['contato', 'contact', 'fale conosco'],
        'contato': ['contact', 'message', 'contacto'],
        'information': ['informação', 'information', 'dados', 'info'],
        'informação': ['information', 'info'],
        'countries': ['países', 'pays', 'destino'],
        'países': ['countries', 'pays'],
        'pays': ['countries', 'países'],
      };
      
      let expanded = [lowerQ];
      // Multi-word expansion attempts
      const parts = lowerQ.split(/\s+/);
      if (parts.length > 1) {
        // Try to translate each part and combine
        const translatedParts = parts.map(p => synonyms[p] ? [p, ...synonyms[p]] : [p]);
        // Cartesian product is too expensive/complex for a simple frontend, 
        // so we'll just add individual translated words to the searchPatterns later
      }

      if (synonyms[lowerQ]) {
        expanded = [...expanded, ...synonyms[lowerQ]];
      }
      return [...new Set(expanded)];
    };

    const expandedQueries = expandQuery(searchQuery);
    const words = searchQuery.trim().split(/\s+/).filter(w => w.length > 2);
    // Expand each word separately too
    const expandedWords = words.flatMap(w => expandQuery(w));
    
    // Use all expanded terms for ILIKE pattern matching
    const searchPatterns = [...new Set([...expandedQueries, ...expandedWords])].map(eq => `%${eq}%`);

    try {
      // Build filters based on sortBy and timeFilter
      const applyFilters = (queryBuilder: any) => {
        let qb = queryBuilder;
        
        // Time Filter
        if (timeFilter !== 'all') {
          const now = new Date();
          let startDate: Date;
          if (timeFilter === 'day') startDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
          else if (timeFilter === 'week') startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
          else if (timeFilter === 'month') startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
          else if (timeFilter === 'year') startDate = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
          else startDate = new Date(0);
          
          qb = qb.gte('created_at', startDate.toISOString());
        }

        // Sort Filter
        if (sortBy === 'new') {
          qb = qb.order('created_at', { ascending: false });
        } else if (sortBy === 'top') {
          // Fallback to relevance if top logic not available on all tables
        }
        
        return qb;
      };

      // Helper to build fuzzy-like filter
      const buildFilter = (queryBuilder: any, columns: string[]) => {
        let filters: string[] = [];
        
        searchPatterns.forEach(pattern => {
          columns.forEach(col => {
            filters.push(`${col}.ilike.${pattern}`);
          });
        });

        if (words.length > 0) {
          words.forEach(word => {
            columns.forEach(col => {
              filters.push(`${col}.ilike.%${word}%`);
            });
          });
        }
        
        return applyFilters(queryBuilder.or(filters.join(',')));
      };

      const searchTasks = [
        // Search Posts
        buildFilter(supabase.from('posts').select('*'), ['content']).limit(15),
        // Search Communities
        buildFilter(supabase.from('community_groups').select('*'), ['name', 'description']).limit(15),
        // Search Profiles
        buildFilter(supabase.from('profiles').select('*'), ['full_name', 'username']).limit(15),
        // Search Businesses
        buildFilter(supabase.from('business_profiles').select('*'), ['business_name', 'category', 'bio', 'public_id']).limit(15),
        // Search Services
        buildFilter(supabase.from('services').select('*'), ['title', 'description']).limit(15),
        // Search Accommodations
        buildFilter(supabase.from('accommodations').select('*'), ['title', 'description', 'location']).limit(15),
        // Search Scholarships
        buildFilter(supabase.from('scholarships').select('*'), ['title', 'description', 'institution']).limit(15),
        // Search Jobs
        buildFilter(supabase.from('jobs').select('*'), ['title', 'description', 'company']).limit(15),
        // Search Countries
        buildFilter(supabase.from('countries').select('*'), ['name']).limit(15),
        // Search Events
        buildFilter(supabase.from('events').select('*'), ['title', 'description', 'city']).limit(15),
      ];

      const responses = await Promise.all(searchTasks);
      
      const allResults: SearchResult[] = [];

      // Process Posts
      if (responses[0].data) {
        responses[0].data.forEach(item => {
          allResults.push({
            id: item.id,
            type: 'post',
            title: item.content?.substring(0, 100) + (item.content?.length > 100 ? '...' : ''),
            subtitle: t('post'),
            link: `/post/${item.id}`,
            data: item
          });
        });
      }

      // Process Communities
      if (responses[1].data) {
        responses[1].data.forEach(item => {
          allResults.push({
            id: item.id,
            type: 'community',
            title: item.name,
            subtitle: `${t('community')} • ${item.members_count || 0} ${t('members')}`,
            image: item.image_url,
            link: `/chat-group/${item.id}`,
            data: item
          });
        });
      }

      // Process Profiles
      if (responses[2].data) {
        responses[2].data.forEach(item => {
          allResults.push({
            id: item.id,
            type: 'profile',
            title: item.full_name,
            subtitle: `${t('person')} • @${item.username || t('user')}`,
            image: item.avatar_url,
            link: `/profile/${item.id}`,
            data: item
          });
        });
      }

      // Process Businesses
      if (responses[3].data) {
        responses[3].data.forEach(item => {
          if (allResults.some(r => r.id === item.id)) return;
          allResults.push({
            id: item.id,
            type: 'business',
            title: item.business_name,
            subtitle: `${t('business')} • ${item.public_id || item.category || t('specialist')}`,
            image: item.logo_url,
            link: `/specialists/${item.id}`,
            data: item
          });
        });
      }

      // Process Services
      if (responses[4].data) {
        responses[4].data.forEach(item => {
          allResults.push({
            id: item.id,
            type: 'service',
            title: item.title,
            subtitle: `${t('service')} • ${item.price} ${item.currency}`,
            link: `/specialists/${item.business_id}`,
            data: item
          });
        });
      }

      // Process Accommodations
      if (responses[5].data) {
        responses[5].data.forEach(item => {
          allResults.push({
            id: item.id,
            type: 'accommodation',
            title: item.title,
            subtitle: `${t('accommodation')} • ${item.price} ${item.currency}`,
            link: `/accommodations`,
            data: item
          });
        });
      }

      // Process Scholarships
      if (responses[6].data) {
        responses[6].data.forEach(item => {
          allResults.push({
            id: item.id,
            type: 'scholarship',
            title: item.title,
            subtitle: t('scholarshipLabel'),
            link: `/statistics`,
            data: item
          });
        });
      }

      // Process Jobs
      if (responses[7].data) {
        responses[7].data.forEach(item => {
          allResults.push({
            id: item.id,
            type: 'job',
            title: item.title,
            subtitle: `${t('job')} • ${item.company}`,
            link: `/jobs`,
            data: item
          });
        });
      }

      // Process Countries
      if (responses[8].data) {
        responses[8].data.forEach(item => {
          allResults.push({
            id: item.id,
            type: 'country',
            title: item.name,
            subtitle: t('destination'),
            image: item.flag_url,
            link: `/countries`,
            data: item
          });
        });
      }

      // Process Events
      if (responses[9].data) {
        responses[9].data.forEach(item => {
          allResults.push({
            id: item.id,
            type: 'event',
            title: item.title,
            subtitle: `${t('events')} • ${item.city}`,
            link: `/eventos/${item.id}`,
            data: item
          });
        });
      }

      // Sort results by relevance (enhanced)
      const sortedResults = allResults.sort((a, b) => {
        const aTitle = a.title.toLowerCase();
        const bTitle = b.title.toLowerCase();
        const q = searchQuery.toLowerCase();
        
        // Priority 1: Exact match of the query in title
        const aExactTitle = aTitle.includes(q);
        const bExactTitle = bTitle.includes(q);
        if (aExactTitle && !bExactTitle) return -1;
        if (!aExactTitle && bExactTitle) return 1;

        // Priority 2: One of the words of the query in title
        const aWordMatch = words.some(w => aTitle.includes(w.toLowerCase()));
        const bWordMatch = words.some(w => bTitle.includes(w.toLowerCase()));
        if (aWordMatch && !bWordMatch) return -1;
        if (!aWordMatch && bWordMatch) return 1;

        // Priority 3: Expanded terms match (which means it's a translation match)
        const expandedTerms = [...new Set([...expandedQueries, ...expandedWords])].map(t => t.toLowerCase());
        const aExpandedMatch = expandedTerms.some(t => aTitle.includes(t));
        const bExpandedMatch = expandedTerms.some(t => bTitle.includes(t));
        if (aExpandedMatch && !bExpandedMatch) return -1;
        if (!aExpandedMatch && bExpandedMatch) return 1;
        
        return 0;
      });

      setResults(sortedResults);
    } catch (err) {
      console.error('Search error:', err);
    } finally {
      setLoading(false);
    }
  };

  const filteredResults = activeCategory === 'all' 
    ? results 
    : results.filter(r => {
        if (activeCategory === 'communities') return r.type === 'community';
        if (activeCategory === 'businesses') return r.type === 'business';
        if (activeCategory === 'posts') return r.type === 'post';
        if (activeCategory === 'services') return r.type === 'service';
        return true;
      });

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-5xl mx-auto px-1 sm:px-4">
        <PageHeader
          backTo="/"
          icon={<SearchIcon className="text-accent shrink-0" size={28} />}
          title={t('search')}
          subtitle={t('searchPlaceholder')}
        />
      </div>
      {/* Search Header */}
      <div className="bg-background border-b border-border z-40">
        <div className="max-w-5xl mx-auto px-4 py-8">
          <div className="flex items-center gap-4 mb-6">
            <div className="relative flex-1 group">
              <div className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground group-focus-within:text-accent transition-colors">
                <SearchIcon size={20} />
              </div>
              <input 
                type="text" 
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSearch(query)}
                placeholder={t('searchPlaceholder')} 
                className="w-full bg-surface border border-border focus:ring-1 focus:ring-accent/50 focus:border-accent rounded-sm py-4 pl-12 pr-12 text-sm font-semibold text-foreground placeholder-muted-foreground outline-none transition-all"
              />
              {query && (
                <button 
                  onClick={() => setQuery('')} 
                  className="absolute right-4 top-1/2 -translate-y-1/2 p-1 hover:bg-foreground/10 rounded-sm text-muted-foreground"
                >
                  <X size={16} />
                </button>
              )}
            </div>
            <button 
              onClick={() => handleSearch(query)}
              className="bg-accent border border-accent/20 text-accent-foreground px-8 py-4 rounded-sm font-semibold text-sm hover:opacity-90 transition-all active:scale-95"
            >
              {t('search')}
            </button>
          </div>

          {/* Categories Tabs */}
          <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide pb-2 mb-2">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                onClick={() => setActiveCategory(cat.id)}
                className={cn(
                  "px-5 py-2.5 rounded-sm text-xs font-semibold whitespace-nowrap transition-all border",
                  activeCategory === cat.id 
                    ? "bg-accent border-accent text-accent-foreground" 
                    : "bg-surface border-border text-muted-foreground hover:bg-surface-2 active:scale-95"
                )}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {/* Sort & Time Filters */}
          <div className="bg-surface border border-border rounded-sm p-4 flex flex-col sm:flex-row gap-4 items-center justify-between mt-4">
            <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
              <span className="text-gray-400 text-xs font-bold flex items-center gap-1.5 bg-surface-2 px-3 py-1.5 rounded-sm border border-border">
                <Filter size={13} className="text-accent" />
                {t('filters') || 'Filtrar por:'}
              </span>

              {/* Sort By Filter */}
              <div className="flex items-center gap-2 bg-surface border border-border hover:border-gray-500 rounded-sm px-3 py-1.5">
                <span className="text-gray-400 text-xs">{t('sortBy') || 'Ordenar:'}</span>
                <select 
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="bg-transparent text-xs text-foreground focus:outline-none cursor-pointer"
                >
                  {SORT_OPTIONS.map(opt => (
                    <option key={opt.id} value={opt.id} className="bg-surface">{opt.label}</option>
                  ))}
                </select>
              </div>

              {/* Time Filter */}
              {activeCategory === 'posts' && (
                <div className="flex items-center gap-2 bg-surface border border-border hover:border-gray-500 rounded-sm px-3 py-1.5">
                  <span className="text-gray-400 text-xs">{t('time') || 'Tempo:'}</span>
                  <select 
                    value={timeFilter}
                    onChange={(e) => setTimeFilter(e.target.value)}
                    className="bg-transparent text-xs text-foreground focus:outline-none cursor-pointer"
                  >
                    {TIME_OPTIONS.map(opt => (
                      <option key={opt.id} value={opt.id} className="bg-surface">{opt.label}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-1 sm:px-4 py-8">
        {loading ? (
          <div className="space-y-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <SearchResultSkeleton key={i} />
            ))}
          </div>
        ) : selectedResult ? (
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            className="space-y-6"
          >
            <button
              onClick={() => setSelectedResult(null)}
              className="flex items-center gap-3 mb-6 group"
            >
              <span className="w-8 h-8 shrink-0 flex items-center justify-center rounded-sm hover:bg-foreground/5 transition-colors text-slate-400 group-hover:text-foreground">
                <ArrowLeft size={24} />
              </span>
              <span className="font-semibold text-sm text-muted-foreground group-hover:text-foreground transition-colors">{t('back')}</span>
            </button>

            <FullResultView result={selectedResult} />
          </motion.div>
        ) : filteredResults.length > 0 ? (
          <div className="grid grid-cols-1 gap-4">
            {filteredResults.map((result, i) => (
              <motion.div
                key={`${result.type}-${result.id}-${i}`}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.03 }}
              >
                <div
                  onClick={() => {
                    if (result.type === 'post') {
                      navigate(result.link);
                    } else {
                      setSelectedResult(result);
                    }
                  }}
                  className="block p-4 bg-surface-2 border border-border rounded-xl hover:border-blue-500/30 transition-all group cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 bg-border rounded-lg flex items-center justify-center overflow-hidden border border-border">
                        {result.image ? (
                          <img src={result.image} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                        ) : (
                          <ResultIcon type={result.type} />
                        )}
                      </div>
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-sm font-semibold text-blue-500 bg-blue-500/10 px-1.5 py-0.5 rounded">
                            {result.type === 'post' ? t('post') :
                             result.type === 'community' ? t('community') :
                             result.type === 'business' ? t('business') :
                             result.type === 'service' ? t('service') :
                             result.type}
                          </span>
                          <span className="text-sm text-slate-500 font-bold">• {result.subtitle}</span>
                        </div>
                        <h4 className="text-sm font-bold text-foreground group-hover:text-blue-500 transition-colors line-clamp-1">
                          {result.title}
                        </h4>
                      </div>
                    </div>
                    <ArrowRight size={18} className="text-slate-600 group-hover:text-foreground transition-all transform group-hover:translate-x-1" />
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        ) : query ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="w-16 h-16 bg-surface-2 rounded-full flex items-center justify-center mb-4 border border-border">
              <SearchIcon size={32} className="text-slate-600" />
            </div>
            <h3 className="text-lg font-bold text-foreground mb-2">
              {t('noResultsFor')} "{query}"
            </h3>
            <p className="text-sm text-slate-400 max-w-md">
              {t('tryDifferentKeywords')}
            </p>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="w-16 h-16 bg-surface-2 rounded-full flex items-center justify-center mb-4 border border-border">
              <SearchIcon size={32} className="text-slate-600" />
            </div>
            <h3 className="text-lg font-bold text-foreground mb-2">
              {t('startSearching')}
            </h3>
            <p className="text-sm text-slate-400">
              {t('searchEverythingDesc')}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function FullResultView({ result }: { result: SearchResult }) {
  const { t } = useLanguage();
  const { openBooking } = useBooking();
  
  switch (result.type) {
    case 'service':
      return (
        <div className="bg-surface border border-border rounded-xl overflow-hidden group hover:border-accent/40 transition-all p-5">
          <div className="flex flex-col gap-6">
            <div className="flex-1">
              <div className="flex flex-wrap items-center gap-3 mb-4">
                <div className="flex items-center gap-2 mr-2">
                  <button 
                    onClick={() => openBooking(result.data?.business_id, result.id)}
                    className="px-2.5 md:px-4 py-2 bg-milk text-slate-900 border border-white/10 rounded-lg text-sm font-semibold hover:opacity-90 transition-all flex items-center justify-center gap-2"
                  >
                    <Calendar size={14} className="shrink-0" />
                    <span className="hidden md:inline">{t('bookNow')}</span>
                    <ArrowRight size={14} className="hidden md:inline" />
                  </button>
                  <Link 
                    to={`/specialists/${result.data?.business_id}?tab=menu`}
                    className="px-4 py-2 bg-white text-black border border-white/10 rounded-lg text-sm font-bold hover:bg-white/90 transition-all flex items-center justify-center gap-2"
                  >
                    <Zap size={14} className="text-accent" /> {t('viewServiceMenu') || 'Ver Menu de Serviços'}
                  </Link>
                </div>

                <div className="text-sm font-bold text-accent">
                  {result.data?.category || t('service')}
                </div>
                <div className="px-2 py-0.5 bg-black/40 backdrop-blur-md rounded text-sm font-bold flex items-center gap-1 border border-white/5">
                  <Star size={10} className="fill-accent text-accent" /> 
                  {result.data?.business_profiles?.rating || '5.0'}
                </div>
              </div>
              
              <h3 className="text-2xl font-bold mb-1 text-foreground">{result.title}</h3>
              <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <span>{t('by')} {result.data?.business_profiles?.business_name}</span>
                {result.data?.business_profiles?.is_verified && <CheckCircle2 size={14} className="text-blue-500" />}
              </div>

              <p className="mt-6 text-slate-300 text-lg leading-relaxed whitespace-pre-wrap">
                {result.data?.description}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-8 pt-6 border-t border-white/5">
              <div className="flex items-center gap-2 text-slate-400">
                <Clock size={18} className="text-blue-400" />
                <span className="text-sm font-bold">{t('duration')}:</span>
                <span className="text-lg font-bold text-foreground">{result.data?.duration}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-slate-400">{t('price')}:</span>
                <span className="text-3xl font-semibold text-accent">
                  {result.data?.currency === 'Euro' ? '€' : result.data?.currency === 'Kwanza' ? 'Kz' : '$'}
                  {result.data?.price}
                </span>
              </div>
            </div>
          </div>
        </div>
      );

    case 'job':
      return (
        <div className="bg-surface border border-border rounded-xl overflow-hidden p-8 relative">
          <div className="absolute top-0 left-0 right-0 h-1 bg-accent" />
          
          <div className="flex justify-between items-start mb-8">
            <div className="flex gap-6">
              <div className="w-20 h-20 rounded-2xl bg-surface-2 border border-border flex items-center justify-center">
                <Briefcase size={40} className="text-accent" />
              </div>
              <div>
                <h2 className="text-3xl font-bold text-foreground mb-2">{result.title}</h2>
                <div className="flex flex-wrap gap-4 text-slate-400">
                  <span className="flex items-center gap-1.5 text-accent font-bold">
                    <Globe size={18} />
                    {result.data?.company}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <ArrowRight size={18} className="text-slate-600" />
                    {result.data?.location}, {result.data?.country}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-8">
            <div>
              <h3 className="text-lg font-bold text-foreground mb-4 flex items-center gap-2">
                <div className="w-1.5 h-6 bg-accent rounded-full" />
                {t('jobDescription')}
              </h3>
              <div className="text-slate-300 leading-relaxed whitespace-pre-wrap text-lg font-sans tracking-wide bg-surface-2/50 p-6 rounded-xl border border-border">
                {result.data?.description}
              </div>
            </div>

            <div className="flex gap-4">
              <Link
                to={result.link}
                className="flex-1 bg-accent text-accent-foreground font-semibold py-4 rounded-xl hover:bg-emerald-400 transition-all flex items-center justify-center gap-2"
              >
                {t('apply') || 'Candidatar-se'}
                <ArrowRight size={20} />
              </Link>
              <button className="p-4 bg-surface-2 border border-border rounded-xl hover:bg-border transition-colors text-foreground">
                <Star size={24} />
              </button>
            </div>
          </div>
        </div>
      );

    case 'accommodation':
      return (
        <div className="bg-surface border border-border rounded-xl overflow-hidden">
          <div className="flex flex-col md:flex-row">
            <div className="w-full md:w-1/2 aspect-video md:aspect-auto relative bg-black">
              <img 
                src={result.image || 'https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&q=80&w=800'} 
                alt="" 
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
              <div className="absolute top-4 left-4">
                <span className="bg-blue-600 text-black text-sm font-semibold px-3 py-1 rounded-full">
                  {result.data?.property_type}
                </span>
              </div>
            </div>
            <div className="w-full md:w-1/2 p-8 flex flex-col">
              <div className="flex items-center gap-2 text-blue-500 text-xs font-bold mb-4">
                <MapPin size={14} />
                <span>{result.data?.location_city}, {result.data?.location_country}</span>
              </div>
              
              <h2 className="text-3xl font-bold text-foreground mb-4 tracking-tight">{result.title}</h2>
              
              <div className="flex items-baseline gap-2 mb-8">
                <span className="text-4xl font-semibold text-foreground">{result.data?.currency} {result.data?.price}</span>
                <span className="text-slate-500">/ {t('month')}</span>
              </div>

              <div className="grid grid-cols-2 gap-4 mb-8">
                <div className="p-4 bg-surface-2 rounded-xl border border-border flex flex-col items-center text-center">
                  <Bed className="text-blue-500 mb-2" size={24} />
                  <span className="text-sm font-bold text-foreground">{result.data?.rooms} {t('rooms')}</span>
                </div>
                <div className="p-4 bg-surface-2 rounded-xl border border-border flex flex-col items-center text-center">
                  <Bath className="text-blue-500 mb-2" size={24} />
                  <span className="text-sm font-bold text-foreground">{result.data?.bathrooms} {t('bathrooms')}</span>
                </div>
              </div>

              <p className="text-slate-400 text-sm leading-relaxed mb-8 line-clamp-4">
                {result.data?.description}
              </p>

              <div className="mt-auto pt-6 border-t border-border flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full border border-border overflow-hidden">
                    <Avatar 
                      src={result.data?.profiles?.avatar_url} 
                      className="w-full h-full"
                    />
                  </div>
                  <span className="text-xs font-bold text-slate-400">{result.data?.profiles?.full_name}</span>
                </div>
                <Link 
                  to={result.link}
                  className="px-6 py-3 bg-blue-600 text-black font-semibold rounded-xl hover:bg-blue-700 transition-all text-xs"
                >
                  {t('viewDetails')}
                </Link>
              </div>
            </div>
          </div>
        </div>
      );

    case 'scholarship':
      return (
        <div className="bg-surface border border-border rounded-xl overflow-hidden p-8 relative">
          <div className="absolute top-0 left-0 right-0 h-1 bg-accent" />
          
          <div className="flex gap-6 mb-8">
            <div className="w-20 h-20 rounded-2xl bg-surface-2 border border-border flex items-center justify-center">
              <GraduationCap size={40} className="text-accent" />
            </div>
            <div>
              <h2 className="text-3xl font-bold text-foreground mb-2">{result.title}</h2>
              <div className="flex items-center gap-2 text-accent font-bold">
                <Building2 size={18} />
                <span>{result.data?.institution}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-8">
            <div className="space-y-6">
              <div>
                <h3 className="text-sm font-semibold text-slate-500 mb-3">{t('description')}</h3>
                <p className="text-slate-300 leading-relaxed">{result.data?.description}</p>
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-500 mb-3">{t('requirements')}</h3>
                <div className="p-4 bg-surface-2 rounded-xl border border-border text-slate-300 text-sm">
                  {result.data?.requirements}
                </div>
              </div>
            </div>
            <div className="space-y-6">
              <div className="p-6 bg-accent/5 border border-accent/10 rounded-2xl">
                <h3 className="text-sm font-semibold text-accent mb-4">{t('benefits')}</h3>
                <ul className="space-y-2">
                  <li className="flex items-center gap-2 text-sm text-slate-300">
                    <CheckCircle2 size={16} className="text-accent" /> {t('fullTuitionCoverage')}
                  </li>
                  <li className="flex items-center gap-2 text-sm text-slate-300">
                    <CheckCircle2 size={16} className="text-accent" /> {t('accommodationAllowance')}
                  </li>
                  <li className="flex items-center gap-2 text-sm text-slate-300">
                    <CheckCircle2 size={16} className="text-accent" /> {t('healthInsuranceIncluded')}
                  </li>
                </ul>
              </div>
              <Link 
                to={result.link}
                className="w-full py-4 bg-accent text-accent-foreground font-semibold rounded-xl hover:bg-accent transition-all flex items-center justify-center gap-2"
              >
                {t('applyNowBtn')} <ArrowRight size={20} />
              </Link>
            </div>
          </div>
        </div>
      );

    case 'community':
      return (
        <div className="bg-surface border border-border rounded-xl overflow-hidden">
          <div className="h-32 bg-accent relative">
            <div className="absolute -bottom-12 left-8">
              <div className="w-24 h-24 rounded-2xl bg-surface p-1 border-4 border-surface overflow-hidden">
                <div className="w-full h-full bg-surface-2 rounded-xl flex items-center justify-center">
                  {result.image ? (
                    <img src={result.image} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <Users size={40} className="text-blue-500" />
                  )}
                </div>
              </div>
            </div>
          </div>
          <div className="pt-16 p-8">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-8">
              <div>
                <h2 className="text-3xl font-bold text-foreground mb-2">{result.title}</h2>
                <div className="flex items-center gap-4 text-slate-400 font-bold text-sm">
                  <span className="flex items-center gap-1.5 text-blue-400">
                    <Users size={18} />
                    {result.data?.members_count || 0} membros
                  </span>
                  <span>•</span>
                  <span>{result.subtitle}</span>
                </div>
              </div>
              <Link 
                to={result.link}
                className="px-8 py-3 bg-white text-black font-semibold rounded-full hover:bg-slate-200 transition-all text-sm"
              >
                {t('joinCommunityPt')}
              </Link>
            </div>
            <p className="text-slate-300 text-lg leading-relaxed max-w-3xl">
              {result.data?.description}
            </p>
          </div>
        </div>
      );

    case 'profile':
      return (
        <div className="bg-surface border border-border rounded-xl overflow-hidden p-8">
          <div className="flex flex-col md:flex-row gap-8 items-start">
            <div className="w-32 h-32 rounded-full border-4 border-border overflow-hidden shrink-0">
              <Avatar 
                src={result.image} 
                className="w-full h-full"
              />
            </div>
            <div className="flex-1">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
                <div>
                  <h2 className="text-3xl font-bold text-foreground mb-1">{result.title}</h2>
                  <p className="text-accent font-bold">@{result.data?.username}</p>
                </div>
                <div className="flex gap-3">
                  <Link 
                    to={result.link}
                    className="px-6 py-2 bg-blue-500 text-black font-semibold rounded-full hover:bg-blue-600 transition-all text-sm"
                  >
                    {t('followBtn')}
                  </Link>
                  <Link 
                    to={result.link}
                    className="px-6 py-2 bg-surface-2 text-foreground font-semibold rounded-full hover:bg-border transition-all text-sm border border-border"
                  >
                    {t('messageBtn')}
                  </Link>
                </div>
              </div>
              
              <div className="flex gap-8 mb-8">
                <div className="text-center">
                  <p className="text-xl font-semibold text-foreground">0</p>
                  <p className="text-sm font-bold text-slate-500">{t('followers')}</p>
                </div>
                <div className="text-center">
                  <p className="text-xl font-semibold text-foreground">0</p>
                  <p className="text-sm font-bold text-slate-500">{t('following')}</p>
                </div>
                <div className="text-center">
                  <p className="text-xl font-semibold text-foreground">0</p>
                  <p className="text-sm font-bold text-slate-500">{t('postsLabel')}</p>
                </div>
              </div>

              <div className="flex items-center gap-2 text-slate-400 text-sm mb-4">
                <Globe size={16} />
                <span>Baseado em {result.data?.country || 'N/A'}</span>
              </div>
            </div>
          </div>
        </div>
      );

    case 'post':
      return (
        <div className="bg-surface border border-border rounded-xl overflow-hidden p-6">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-10 h-10 rounded-full border border-border overflow-hidden">
              <Avatar 
                src={result.image} 
                className="w-full h-full"
              />
            </div>
            <div>
              <h4 className="font-bold text-foreground">{result.subtitle}</h4>
              <p className="text-sm text-slate-500 font-bold">{t('recentlyPublished')}</p>
            </div>
          </div>
          
          <div className="text-slate-200 text-lg leading-relaxed mb-6 whitespace-pre-wrap">
            {result.data?.content}
          </div>

          {result.image && (
            <div className="rounded-xl overflow-hidden border border-border mb-6">
              <img src={result.image} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
            </div>
          )}

          <div className="flex items-center gap-4 pt-6 border-t border-border">
            <Link to={result.link} className="text-blue-500 font-bold text-sm hover:underline flex items-center gap-1">
              {t('viewFullDiscussion')} <ArrowRight size={16} />
            </Link>
          </div>
        </div>
      );

    case 'business':
      return (
        <div className="bg-surface border border-border rounded-xl overflow-hidden p-8">
          <div className="flex items-center gap-6 mb-8">
            <div className="w-24 h-24 bg-surface-2 rounded-2xl flex items-center justify-center border border-border overflow-hidden">
              {result.image ? (
                <img src={result.image} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
              ) : (
                <ResultIcon type="business" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="text-sm font-semibold text-[#D4AF37] bg-[#D4AF37]/10 px-2 py-1 rounded">
                  {t('business')}
                </span>
                <span className="text-sm text-slate-500 font-bold">• {result.subtitle}</span>
              </div>
              <h2 className="text-3xl font-bold text-foreground">{result.title}</h2>
            </div>
          </div>

          <div className="flex gap-4">
            <Link
              to={`${result.link}?tab=menu`}
              className="px-8 py-3 bg-accent text-accent-foreground font-semibold rounded-full hover:bg-accent transition-all text-sm flex items-center gap-2"
            >
              <Zap size={18} /> {t('viewServiceMenu')}
            </Link>
            <Link
              to={result.link}
              className="px-8 py-3 bg-white/5 border border-white/10 text-foreground font-bold rounded-full hover:bg-foreground/10 transition-all text-sm"
            >
              {t('viewProfile')}
            </Link>
          </div>
        </div>
      );

    default:
      return (
        <div className="bg-surface border border-border rounded-xl overflow-hidden p-8">
          <div className="flex items-center gap-6 mb-8">
            <div className="w-24 h-24 bg-surface-2 rounded-2xl flex items-center justify-center border border-border overflow-hidden">
              {result.image ? (
                <img src={result.image} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
              ) : (
                <ResultIcon type={result.type} />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="text-sm font-semibold text-blue-500 bg-blue-500/10 px-2 py-1 rounded">
                  {result.type}
                </span>
                <span className="text-sm text-slate-500 font-bold">• {result.subtitle}</span>
              </div>
              <h2 className="text-3xl font-bold text-foreground">{result.title}</h2>
            </div>
          </div>

          <div className="flex gap-4">
            <Link
              to={result.link}
              className="px-8 py-3 bg-blue-500 text-black font-semibold rounded-full hover:bg-blue-600 transition-all text-sm"
            >
              {t('viewFullPage')}
            </Link>
          </div>
        </div>
      );
  }
}

function ResultIcon({ type }: { type: string }) {
  switch (type) {
    case 'post': return <FileText size={20} className="text-slate-400" />;
    case 'community': return <Users size={20} className="text-blue-500" />;
    case 'profile': return <User size={20} className="text-accent" />;
    case 'business': return <Briefcase size={20} className="text-amber-500" />;
    case 'service': return <Briefcase size={20} className="text-accent" />;
    case 'accommodation': return <Home size={20} className="text-rose-500" />;
    case 'scholarship': return <GraduationCap size={20} className="text-accent" />;
    case 'job': return <Briefcase size={20} className="text-accent" />;
    case 'country': return <Globe size={20} className="text-blue-400" />;
    case 'event': return <Calendar size={20} className="text-accent" />;
    default: return <SearchIcon size={20} className="text-slate-400" />;
  }
}
