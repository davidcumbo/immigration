/**
 * Auth state. The session comes from Supabase Auth and lives in
 * SecureStore (see lib/supabase.ts). This provider only mirrors it into
 * React state so screens can react to sign-in / sign-out.
 */

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { getSupabase } from '../lib/supabase';

interface AuthState {
  session: Session | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<string | null>;
  signUp: (email: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) {
      setLoading(false);
      return;
    }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  async function signIn(email: string, password: string): Promise<string | null> {
    const supabase = getSupabase();
    if (!supabase) return 'A conta ainda não está configurada neste telemóvel.';
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return error ? 'Email ou palavra-passe errados.' : null;
  }

  async function signUp(email: string, password: string): Promise<string | null> {
    const supabase = getSupabase();
    if (!supabase) return 'A conta ainda não está configurada neste telemóvel.';
    const { error } = await supabase.auth.signUp({ email, password });
    return error ? 'Não foi possível criar a conta. Tenta outro email.' : null;
  }

  async function signOut(): Promise<void> {
    const supabase = getSupabase();
    if (supabase) await supabase.auth.signOut();
    setSession(null);
  }

  return (
    <AuthContext.Provider value={{ session, loading, signIn, signUp, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
