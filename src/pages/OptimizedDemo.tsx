import React, { useMemo, useCallback, useState, Suspense, lazy } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../lib/api';
import { Skeleton, PostSkeleton } from '../components/ui/Skeleton';
import { motion, AnimatePresence } from 'motion/react';
import { RefreshCw, Search, UserPlus, Filter } from 'lucide-react';
import debounce from 'lodash.debounce';
import { useLanguage } from '../lib/LanguageContext';

// 1. Lazy Loading for complex sub-components
const UserDetailsModal = lazy(() => import('../components/UserDetailsModal'));

// 2. Constants for Cache Keys
const KEYS = {
  users: (search: string) => ['users', { search }] as const,
};

// 3. React.memo for list items to prevent unnecessary re-renders
const UserItem = React.memo(({ user, onUpdate }: { user: any, onUpdate: (id: string) => void }) => {
  console.log(`Rendering user: ${user.id}`);
  return (
    <motion.div 
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="p-4 bg-surface border border-white/5 rounded-xl hover:border-accent/30 transition-all flex items-center justify-between"
    >
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-full bg-surface-2 flex items-center justify-center font-bold text-accent">
          {user.name?.[0]}
        </div>
        <div>
          <h3 className="text-foreground font-bold">{user.name}</h3>
          <p className="text-muted-foreground text-xs font-bold">{user.role}</p>
        </div>
      </div>
      <button 
        onClick={() => onUpdate(user.id)}
        className="px-4 py-2 bg-surface-2 hover:bg-[#333335] text-foreground text-xs font-bold rounded-full transition-colors"
      >
        EDIT
      </button>
    </motion.div>
  );
});

export function OptimizedUsersPage() {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);

  // 4. Debounced Search to reduce API calls
  const debouncedSearch = useMemo(
    () => debounce((value: string) => setSearch(value), 300),
    []
  );

  // 5. useQuery with optimized settings
  const { data: users, isLoading, isError, refetch } = useQuery({
    queryKey: KEYS.users(search),
    queryFn: async () => {
      const { data } = await api.get('/users', { params: { q: search } });
      return data;
    },
    // We already have global defaults, but we can override:
    staleTime: 1000 * 60 * 5, 
  });

  // 6. mutation with cache invalidation
  const updateMutation = useMutation({
    mutationFn: (id: string) => api.patch(`/users/${id}`, { status: 'updated' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: KEYS.users(search) });
    }
  });

  // 7. useCallback for event handlers passed to memoized components
  const handleUpdate = useCallback((id: string) => {
    setSelectedUserId(id);
    setIsModalOpen(true);
  }, []);

  // 8. useMemo for derived data
  const userCount = useMemo(() => users?.length || 0, [users]);

  if (isError) return <div>{t('errorLoadingUsers')}</div>;

  return (
    <div className="max-w-4xl mx-auto p-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground tracking-tighter">{t('optimizedLabel')} <span className="text-accent">{t('networkLabel')}</span></h1>
          <p className="text-muted-foreground text-xs font-bold mt-1">Found {userCount} members in cache</p>
        </div>
        
        <div className="flex items-center gap-2">
          <button 
            onClick={() => refetch()}
            className="p-3 bg-surface-2 hover:bg-[#333335] text-foreground rounded-full transition-all active:rotate-180"
          >
            <RefreshCw size={18} />
          </button>
          <button className="px-6 py-3 bg-accent text-accent-foreground font-bold rounded-full hover:bg-accent transition-colors flex items-center gap-2 text-xs shadow-lg">
            <UserPlus size={16} /> {t('newUser')}
          </button>
        </div>
      </div>

      <div className="relative group">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground group-focus-within:text-accent transition-colors" size={18} />
        <input 
          type="text"
          placeholder={t('searchMembersPlaceholder')}
          onChange={(e) => debouncedSearch(e.target.value)}
          className="w-full pl-12 pr-6 py-4 bg-surface-2 border border-transparent rounded-full focus:outline-none focus:border-accent focus:bg-surface transition-all text-xs font-bold text-foreground placeholder-muted-foreground"
        />
      </div>

      <div className="grid gap-3">
        <AnimatePresence mode="popLayout">
          {isLoading ? (
            Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 p-4 bg-surface rounded-xl">
                <Skeleton className="h-10 w-10 rounded-full" />
                <div className="space-y-2">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3 w-20" />
                </div>
              </div>
            ))
          ) : (
            users?.map((user: any) => (
              <UserItem key={user.id} user={user} onUpdate={handleUpdate} />
            ))
          )}
        </AnimatePresence>
      </div>

      {/* 9. Suspense for Lazy Loaded Components */}
      <Suspense fallback={null}>
        {isModalOpen && selectedUserId && (
          <UserDetailsModal 
            userId={selectedUserId} 
            onClose={() => setIsModalOpen(false)} 
          />
        )}
      </Suspense>
    </div>
  );
}
