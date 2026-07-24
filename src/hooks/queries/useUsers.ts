import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../../lib/api';

// REUSABLE QUERY KEYS (Module-based)
export const USER_KEYS = {
  all: ['users'] as const,
  lists: () => [...USER_KEYS.all, 'list'] as const,
  list: (filters: string) => [...USER_KEYS.lists(), { filters }] as const,
  details: () => [...USER_KEYS.all, 'detail'] as const,
  detail: (id: string) => [...USER_KEYS.details(), id] as const,
};

// --- HOOKS ---

// Fetch all users with pagination and intelligent caching
export function useUsers(page = 1, limit = 10) {
  return useQuery({
    queryKey: USER_KEYS.list(`${page}-${limit}`),
    queryFn: async () => {
      const { data } = await api.get('/users', { params: { page, limit } });
      return data;
    },
    // Options are already inherited from global QueryClient but can be overridden
    // staleTime: 1000 * 60 * 5, 
  });
}

// Fetch a single user
export function useUser(id: string) {
  return useQuery({
    queryKey: USER_KEYS.detail(id),
    queryFn: async () => {
      const { data } = await api.get(`/users/${id}`);
      return data;
    },
    enabled: !!id, // Only run if ID is provided
  });
}

// Mutation: Update User with automatic cache invalidations
export function useUpdateUser() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, ...data }: any) => {
      const response = await api.patch(`/users/${id}`, data);
      return response.data;
    },
    // Optimistic Update can be implemented here
    onSuccess: (data, variables) => {
      // Invalidate specific user cache
      queryClient.invalidateQueries({ queryKey: USER_KEYS.detail(variables.id) });
      // Invalidate lists to show updated data
      queryClient.invalidateQueries({ queryKey: USER_KEYS.lists() });
    },
  });
}
