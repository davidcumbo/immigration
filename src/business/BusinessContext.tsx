import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BusinessApiError, SIGNED_OUT_EVENT, loadSession, rpc } from './api';
import { roleAllows, type BusinessPermission } from './permissions';
import type { BusinessBootstrap, OrganizationSummary } from './types';
import { t } from './i18n/runtime';
import { LANGUAGE_PICKED_EVENT, useBusinessT } from './i18n';
import { onThemePicked, setBusinessTheme } from './theme';

type Phase = 'loading' | 'signed-out' | 'ready' | 'error';

interface BusinessContextValue {
  phase: Phase;
  error: string | null;
  bootstrap: BusinessBootstrap | null;
  /** The organization being worked in; null when the user belongs to none. */
  organization: OrganizationSummary | null;
  selectOrganization(id: string): void;
  refresh(): Promise<void>;
  markSignedOut(): void;
  /** Whether to OFFER an action. The database re-authorizes every action regardless. */
  can(permission: BusinessPermission): boolean;
}

const BusinessContext = createContext<BusinessContextValue | null>(null);
const ORG_KEY = 'himmih-business-organization';

function readStoredOrganization(): string | null {
  try {
    return window.localStorage.getItem(ORG_KEY);
  } catch {
    return null;
  }
}

function storeOrganization(id: string): void {
  try {
    window.localStorage.setItem(ORG_KEY, id);
  } catch {
    // A viewer convenience only.
  }
}

export function BusinessProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState<string | null>(null);
  const [bootstrap, setBootstrap] = useState<BusinessBootstrap | null>(null);
  // Only ever a preference: the id is checked against the caller's own memberships below, and the
  // database treats every id it receives as a lookup key it re-authorizes.
  const [organizationId, setOrganizationId] = useState<string | null>(readStoredOrganization);
  const loadedOnce = useRef(false);
  const { adoptLanguage } = useBusinessT();
  const signedIn = phase === 'ready';

  const refresh = useCallback(async () => {
    try {
      const data = await rpc<BusinessBootstrap>('business_bootstrap');
      setBootstrap(data);
      setPhase('ready');
      setError(null);
    } catch (err) {
      if (err instanceof BusinessApiError && err.status === 401) {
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

  // The HIMMIH account decides the theme and language Business opens in (same as immitrip.com).
  const preferences = bootstrap?.preferences;
  useEffect(() => {
    if (!preferences) return;
    if (preferences.theme) setBusinessTheme(preferences.theme);
    if (preferences.language) adoptLanguage(preferences.language);
  }, [preferences?.theme, preferences?.language, adoptLanguage]); // eslint-disable-line react-hooks/exhaustive-deps

  // A theme or language the reader picks in Business is saved to the account, once signed in.
  useEffect(() => {
    if (!signedIn) return undefined;
    return onThemePicked((theme) => { void rpc('business_set_preferences', { p_theme: theme }).catch(() => undefined); });
  }, [signedIn]);
  useEffect(() => {
    if (!signedIn) return undefined;
    const onPicked = (event: Event) => {
      void rpc('business_set_preferences', { p_language: (event as CustomEvent<string>).detail }).catch(() => undefined);
    };
    window.addEventListener(LANGUAGE_PICKED_EVENT, onPicked);
    return () => window.removeEventListener(LANGUAGE_PICKED_EVENT, onPicked);
  }, [signedIn]);

  const organization = useMemo(() => {
    const organizations = bootstrap?.organizations ?? [];
    return organizations.find((o) => o.id === organizationId) ?? organizations[0] ?? null;
  }, [bootstrap, organizationId]);

  const value = useMemo<BusinessContextValue>(() => ({
    phase,
    error,
    bootstrap,
    organization,
    selectOrganization(id: string) {
      setOrganizationId(id);
      storeOrganization(id);
    },
    refresh,
    markSignedOut() {
      setBootstrap(null);
      setPhase('signed-out');
    },
    can: (permission: BusinessPermission) => roleAllows(organization?.role, permission),
  }), [phase, error, bootstrap, organization, refresh]);

  return <BusinessContext.Provider value={value}>{children}</BusinessContext.Provider>;
}

export function useBusiness(): BusinessContextValue {
  const value = useContext(BusinessContext);
  if (!value) throw new Error('useBusiness must be used inside BusinessProvider');
  return value;
}

/**
 * Loads one read RPC. Stale responses (arguments changed while a request was in flight) are
 * discarded, so a fast organization switch never shows one organization's data under another.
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
