import React from 'react';
import { defaultShouldDehydrateQuery, type Query } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { queryClient, localStoragePersister } from '../lib/queryClient';

// Query keys whose results must never be written to localStorage. The persisted
// cache is plain text on the visitor's disk and readable by any script on the
// origin — fine for public feed content, not for community management data.
// Member rosters, incident descriptions and audit history are restricted
// precisely because they should not be lying around after the tab is closed, so
// those queries stay in memory only.
const NEVER_PERSIST = ['community-management'];

function shouldDehydrateQuery(query: Query): boolean {
  const root = query.queryKey?.[0];
  if (typeof root === 'string' && NEVER_PERSIST.includes(root)) return false;
  return defaultShouldDehydrateQuery(query);
}

export function QueryProvider({ children }: { children: React.ReactNode }) {
  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister: localStoragePersister,
        buster: __BUILD_ID__,
        dehydrateOptions: { shouldDehydrateQuery },
      }}
    >
      {children}
      <ReactQueryDevtools initialIsOpen={false} />
    </PersistQueryClientProvider>
  );
}
