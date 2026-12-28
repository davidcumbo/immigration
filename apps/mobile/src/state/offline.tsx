/**
 * Connectivity state + outbox flush trigger.
 *
 * - `online` is probed against the API base (see offline/sync.ts).
 * - When the phone comes back online, the outbox flushes automatically.
 * - Screens read `pendingCount` to show "a enviar…" instead of failing.
 */

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useSQLiteContext } from 'expo-sqlite';
import { countPending } from '../offline/outbox';
import { flushOutbox, isOnline } from '../offline/sync';
import { getAccessToken } from '../lib/supabase';
import { API_BASE_URL } from '../config';

interface OfflineState {
  online: boolean;
  pendingCount: number;
  refresh: () => Promise<void>;
}

const OfflineContext = createContext<OfflineState | null>(null);

export function OfflineProvider({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const [online, setOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);

  async function refresh() {
    const isUp = await isOnline();
    setOnline(isUp);
    if (isUp) {
      await flushOutbox(db, async (item) => {
        const token = await getAccessToken();
        const res = await fetch(`${API_BASE_URL}/api/outbox`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ id: item.id, kind: item.kind, payload: JSON.parse(item.payload) }),
        });
        return res.ok;
      }).catch(() => undefined);
    }
    setPendingCount(await countPending(db).catch(() => 0));
  }

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 30_000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <OfflineContext.Provider value={{ online, pendingCount, refresh }}>
      {children}
    </OfflineContext.Provider>
  );
}

export function useOffline(): OfflineState {
  const ctx = useContext(OfflineContext);
  if (!ctx) throw new Error('useOffline must be used inside OfflineProvider');
  return ctx;
}
