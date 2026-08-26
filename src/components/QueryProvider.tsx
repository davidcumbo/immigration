import React, { Suspense, lazy } from 'react';
import { defaultShouldDehydrateQuery, type Query } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { queryClient, localStoragePersister } from '../lib/queryClient';
import { isPersistablePublicQueryKey } from '../lib/queryPolicy';

// Development tooling must never increase the production download. Keeping the
// import behind DEV also prevents Vite from wiring this chunk into production.
const ReactQueryDevtools = import.meta.env.DEV
  ? lazy(() => import('@tanstack/react-query-devtools').then(module => ({
      default: module.ReactQueryDevtools,
    })))
  : null;

// localStorage is readable by every script on the origin. The central policy
// permits only explicitly reviewed public data to survive a browser restart.
function shouldDehydrateQuery(query: Query): boolean {
  return (
    isPersistablePublicQueryKey(query.queryKey)
    && defaultShouldDehydrateQuery(query)
  );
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
      {ReactQueryDevtools && (
        <Suspense fallback={null}>
          <ReactQueryDevtools initialIsOpen={false} />
        </Suspense>
      )}
    </PersistQueryClientProvider>
  );
}
