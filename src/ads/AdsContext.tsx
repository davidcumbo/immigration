import { isTheme } from '../lib/themeModes';
import { onThemePicked, setAdsTheme } from './theme';
import { onAccessibilityPicked, settleAccountAccessibility } from '../lib/accountAccessibility';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AdsApiError, SIGNED_OUT_EVENT, loadSession, rpc } from './api';
import { accountAllows, type AdsPermission } from './permissions';
import type { AccountSummary } from './types';
import { t } from './i18n/runtime';

export interface AdsAccountSummary {
  id: string;
  name: string;
  tier: 'basic' | 'business' | 'enterprise';
  advertiser_type: string;
  verification_level: string;
  status: string;
  role: string;
  currency: string;
}

export interface AdsBootstrap {
  access: {
    signed_in: boolean;
    user_id: string;
    display_name: string | null;
    is_staff: boolean;
    is_ads_admin: boolean;
    ads_enabled: boolean;
    can_open_manager: boolean;
    can_create_account: boolean;
    eligible_pages: Array<{ id: string; name: string | null }>;
  };
  config: {
    settings: Record<string, unknown>;
    placements: Array<{ code: string; label: string; formats: string[]; bookable: boolean }>;
    contexts: Array<{ code: string; label: string; high_risk: boolean }>;
  };
  accounts: AdsAccountSummary[];
  invitations: Array<{ id: string; account_name: string; role: string; expires_at: string; invited_by: string | null }>;
}

type Phase = 'loading' | 'signed-out' | 'ready' | 'error';

interface AdsContextValue {
  phase: Phase;
  error: string | null;
  bootstrap: AdsBootstrap | null;
  account: AdsAccountSummary | null;
  selectAccount(id: string): void;
  refresh(): Promise<void>;
  markSignedOut(): void;
  /** Current account's summary (balances, counts, 30-day totals), loaded once per account. */
  summary: AccountSummary | null;
  summaryError: string | null;
  refreshSummary(): void;
  /** Whether to OFFER an action. The database re-authorizes every action regardless. */
  can(permission: AdsPermission): boolean;
}

const AdsContext = createContext<AdsContextValue | null>(null);
const ACCOUNT_KEY = 'himmih-ads-account';

function readStoredAccount(): string | null {
  try {
    return window.localStorage.getItem(ACCOUNT_KEY);
  } catch {
    return null;
  }
}

function storeAccount(id: string): void {
  try {
    window.localStorage.setItem(ACCOUNT_KEY, id);
  } catch {
    // A viewer convenience only; nothing depends on it persisting.
  }
}

/** How often, at most, a tab coming back into view re-reads the account's look. */
const ACCOUNT_LOOK_EVERY_MS = 15_000;

export function AdsProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState<string | null>(null);
  const [bootstrap, setBootstrap] = useState<AdsBootstrap | null>(null);
  const [accountId, setAccountId] = useState<string | null>(readStoredAccount);
  const loadedOnce = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const data = await rpc<AdsBootstrap>('ads_bootstrap');
      setBootstrap(data);
      setPhase('ready');
      setError(null);
    } catch (err) {
      if (err instanceof AdsApiError && err.status === 401) {
        setPhase('signed-out');
        return;
      }
      setError(err instanceof Error ? err.message : t('error.title'));
      setPhase('error');
    }
  }, []);

  useEffect(() => {
    if (loadedOnce.current) return;
    loadedOnce.current = true;
    (async () => {
      try {
        const session = await loadSession();
        if (!session.authenticated) {
          setPhase('signed-out');
          return;
        }
        await refresh();
      } catch {
        setError(t('error.unreachable'));
        setPhase('error');
      }
    })();
  }, [refresh]);

  useEffect(() => {
    const onSignedOut = () => {
      setBootstrap(null);
      setPhase('signed-out');
    };
    window.addEventListener(SIGNED_OUT_EVENT, onSignedOut);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, onSignedOut);
  }, []);

  // Ads Manager always follows the HIMMIH account's look (the owner, 2026-11-07): read at every load
  // and whenever the tab comes back into view; a look chosen here is saved to the account.
  const signedIn = phase === 'ready';
  useEffect(() => {
    if (!signedIn) return undefined;
    let last = 0;
    const follow = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < ACCOUNT_LOOK_EVERY_MS) return;
      last = Date.now();
      void rpc<{ theme?: unknown; accessibility?: unknown }>('ads_account_preferences')
        .then((preferences) => {
          if (isTheme(preferences?.theme)) setAdsTheme(preferences.theme);
          // Acessibilidade follows the account too (src/lib/accountAccessibility.ts): adopted from it, or — the
          // account never saved any — this device's choices saved to it.
          const deviceChoices = settleAccountAccessibility(preferences?.accessibility);
          if (deviceChoices) void rpc('ads_set_account_accessibility', { p_prefs: deviceChoices }).catch(() => undefined);
        })
        .catch(() => undefined);
    };
    follow();
    document.addEventListener('visibilitychange', follow);
    const stopSaving = onThemePicked((theme) => { void rpc('ads_set_account_theme', { p_theme: theme }).catch(() => undefined); });
    const stopSavingAccess = onAccessibilityPicked((choices) => { void rpc('ads_set_account_accessibility', { p_prefs: choices }).catch(() => undefined); });
    return () => {
      document.removeEventListener('visibilitychange', follow);
      stopSaving();
      stopSavingAccess();
    };
  }, [signedIn]);

  // `?account=<id>` (from HIMMIH Business "Open Ads") selects that advertiser account — only if the
  // server listed it in this person's own accounts; anything else is ignored.
  const accountFromUrl = useRef(false);
  useEffect(() => {
    if (!bootstrap || accountFromUrl.current) return;
    accountFromUrl.current = true;
    const wanted = new URLSearchParams(window.location.search).get('account');
    if (wanted && bootstrap.accounts.some((a) => a.id === wanted)) {
      setAccountId(wanted);
      storeAccount(wanted);
    }
  }, [bootstrap]);

  const account = useMemo(() => {
    const accounts = bootstrap?.accounts ?? [];
    return accounts.find((a) => a.id === accountId) ?? accounts[0] ?? null;
  }, [bootstrap, accountId]);

  const summaryState = useRpc<AccountSummary>('ads_account_summary', account ? { p_account_id: account.id } : null);

  const value = useMemo<AdsContextValue>(() => ({
    phase,
    error,
    bootstrap,
    account,
    selectAccount(id: string) {
      setAccountId(id);
      storeAccount(id);
    },
    refresh,
    markSignedOut() {
      setBootstrap(null);
      setPhase('signed-out');
    },
    summary: summaryState.data,
    summaryError: summaryState.error,
    refreshSummary: summaryState.reload,
    can: (permission: AdsPermission) => accountAllows(account, permission),
  }), [phase, error, bootstrap, account, refresh, summaryState.data, summaryState.error, summaryState.reload]);

  return <AdsContext.Provider value={value}>{children}</AdsContext.Provider>;
}

export function useAds(): AdsContextValue {
  const value = useContext(AdsContext);
  if (!value) throw new Error('useAds must be used inside AdsProvider');
  return value;
}

/**
 * Loads one read RPC. Stale responses (arguments changed while a request was in flight) are
 * discarded so a fast account switch can never show one account's data under another.
 */
export function useRpc<T>(name: string, args: Record<string, unknown> | null) {
  const key = args ? JSON.stringify(args) : null;
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: Boolean(key) });
  const [nonce, setNonce] = useState(0);
  const lastKey = useRef<string | null>(null);

  useEffect(() => {
    if (!key) {
      lastKey.current = null;
      setState({ data: null, error: null, loading: false });
      return;
    }
    let active = true;
    // Keep showing data only while re-loading the SAME query; a different account or filter
    // must never display the previous one's numbers while its own request is in flight.
    const sameQuery = lastKey.current === key;
    lastKey.current = key;
    setState((s) => ({ data: sameQuery ? s.data : null, error: null, loading: true }));
    rpc<T>(name, JSON.parse(key))
      .then((data) => { if (active) setState({ data, error: null, loading: false }); })
      .catch((err) => { if (active) setState({ data: null, error: err instanceof Error ? err.message : t('error.loadFailed'), loading: false }); });
    return () => { active = false; };
  }, [name, key, nonce]);

  return { ...state, reload: useCallback(() => setNonce((n) => n + 1), []) };
}
