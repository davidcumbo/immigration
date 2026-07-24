import { QueryClient } from '@tanstack/react-query';
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister';

// 1. Initial configuration with performance-extreme defaults
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Data is considered fresh for 10 minutes
      staleTime: 1000 * 60 * 10,
      // Cache is kept for 30 minutes before being garbage collected
      gcTime: 1000 * 60 * 30,
      // Retry failed requests only once to avoid blocking the UI
      retry: 1,
      // Disable automatic refetches to prevent unnecessary API consumption
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      refetchOnMount: false,
    },
    mutations: {
      retry: 1,
    },
  },
});

// 2. Persistent Cache Setup (Optional but requested)
// This will save the cache to localStorage
export const localStoragePersister = createSyncStoragePersister({
  storage: window.localStorage,
  key: 'EDX_PLATFORM_CACHE',
});

// 3. Helper for invalidating entire modules (e.g., all user-related queries)
export const invalidateQueries = (key: any[]) => {
  queryClient.invalidateQueries({ queryKey: key });
};
