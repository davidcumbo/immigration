import React, { useMemo, useCallback, useState, Suspense, lazy } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../lib/api';
import { Skeleton, PostSkeleton } from '../components/ui/Skeleton';
import { motion, AnimatePresence } from 'motion/react';
import { RefreshCw, Search, UserPlus, Filter } from 'lucide-react';
import debounce from 'lodash.debounce';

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
      className="p-4 bg-[#1A1A1B] border border-white/5 rounded-xl hover:border-[#D93A00]/30 transition-all flex items-center justify-between"
    >
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-full bg-[#272729] flex items-center justify-center font-bold text-[#D93A00]">
          {user.name?.[0]}
        </div>
        <div>
          <h3 className="text-white font-bold">{user.name}</h3>
          <p className="text-[#818384] text-xs uppercase tracking-widest font-bold">{user.role}</p>
        </div>
      </div>
      <button 
        onClick={() => onUpdate(user.id)}
        className="px-4 py-2 bg-[#272729] hover:bg-[#333335] text-white text-xs font-bold rounded-full transition-colors"
      >
        EDIT
      </button>
    </motion.div>
  );
});

export function OptimizedUsersPage() {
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

  if (isError) return <div>Error loading users.</div>;

  return (
    <div className="max-w-4xl mx-auto p-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-white uppercase tracking-tighter italic">Optimized <span className="text-[#D93A00]">Network</span></h1>
          <p className="text-[#818384] text-xs font-bold tracking-widest uppercase mt-1">Found {userCount} members in cache</p>
        </div>
        
        <div className="flex items-center gap-2">
          <button 
            onClick={() => refetch()}
            className="p-3 bg-[#272729] hover:bg-[#333335] text-white rounded-full transition-all active:rotate-180"
          >
            <RefreshCw size={18} />
          </button>
          <button className="px-6 py-3 bg-[#D93A00] text-white font-bold rounded-full hover:bg-[#FF4500] transition-colors flex items-center gap-2 text-xs uppercase tracking-widest shadow-lg">
            <UserPlus size={16} /> New User
          </button>
        </div>
      </div>

      <div className="relative group">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-[#818384] group-focus-within:text-[#D93A00] transition-colors" size={18} />
        <input 
          type="text"
          placeholder="SEARCH MEMBERS..."
          onChange={(e) => debouncedSearch(e.target.value)}
          className="w-full pl-12 pr-6 py-4 bg-[#272729] border border-transparent rounded-full focus:outline-none focus:border-[#D93A00] focus:bg-[#1A1A1B] transition-all text-xs font-bold uppercase tracking-widest text-white placeholder-[#818384]"
        />
      </div>

      <div className="grid gap-3">
        <AnimatePresence mode="popLayout">
          {isLoading ? (
            Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 p-4 bg-[#1A1A1B] rounded-xl">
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
