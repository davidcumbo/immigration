import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, ShieldAlert, ShieldCheck, UserX } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { MfaChallengeGate } from '../components/auth/MfaChallengeGate';
import { TwoFactorSettings } from '../components/settings/TwoFactorSettings';
import { consoleStage, type ConsoleFacts } from './consoleStage';
import { CONSOLE_IDLE_MINUTES, endConsoleSession, fetchConsoleIdentity } from './consoleSession';
import { ConsoleScreen } from './ConsoleScreen';
import { ConsoleSignIn } from './ConsoleSignIn';
import { useIdleTimeout } from './useIdleTimeout';

/**
 * Everything between Cloudflare Access and the staff dashboard (see consoleStage.ts for the
 * order). Every check here is also made by a server — Access at the edge, the console's Worker,
 * the sign-in gateway and the database — so this component decides only what to SHOW.
 */
export function ConsoleGate({ children }: { children: React.ReactNode }) {
  const { t } = useLanguage();
  const { session, sessionLoading, loading, worker } = useAuth();
  const [identity, setIdentity] = useState<string | null | undefined>(undefined);
  const [assurance, setAssurance] = useState<ConsoleFacts['assurance']>(undefined);
  const [staff, setStaff] = useState<boolean | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    void fetchConsoleIdentity().then((email) => alive && setIdentity(email));
    return () => { alive = false; };
  }, []);

  // Read from the session itself (the token's aal claim and the account's verified factors). The
  // previous answer stays on screen while a refreshed token is re-read, so an hourly refresh never
  // unmounts the dashboard; signing out clears it.
  const readAssurance = useCallback(async () => {
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    setAssurance(data ? { current: data.currentLevel, next: data.nextLevel } : { current: null, next: null });
  }, []);
  useEffect(() => {
    if (!session) {
      setAssurance(undefined);
      return;
    }
    void readAssurance();
  }, [session, readAssurance]);

  // Staff = an active worker, or admin/financial staff (fin_can_view() is is_admin() or a financial
  // role). Asked only once the second factor is verified.
  const userId = session?.user?.id ?? null;
  const verified = assurance?.current === 'aal2';
  useEffect(() => {
    if (!userId || !verified || loading) {
      if (!userId) setStaff(undefined);
      return;
    }
    if (worker) {
      setStaff(true);
      return;
    }
    let alive = true;
    void supabase.rpc('fin_can_view').then(({ data, error }) => alive && setStaff(!error && data === true));
    return () => { alive = false; };
  }, [userId, verified, loading, worker]);

  const stage = consoleStage({
    identity,
    sessionLoading,
    sessionEmail: session?.user?.email ?? null,
    assurance,
    staff,
  });

  // A session for anyone but the identified person is ended, here and only here (scope "local").
  useEffect(() => {
    if (stage === 'wrong-account') void supabase.auth.signOut({ scope: 'local' });
  }, [stage]);

  useIdleTimeout(CONSOLE_IDLE_MINUTES, endConsoleSession, Boolean(session));

  switch (stage) {
    case 'ready':
      return <>{children}</>;
    case 'sign-in':
      return <ConsoleSignIn email={identity as string} />;
    case 'mfa-verify':
      return <MfaChallengeGate onVerified={() => void readAssurance()} />;
    case 'mfa-enrol':
      return (
        <ConsoleScreen
          icon={ShieldCheck}
          card={false}
          title={t('consoleMfaRequiredTitle') || 'Ative a verificação em dois passos'}
          description={
            t('consoleMfaRequiredDesc') ||
            'A consola da equipa só abre com uma app de autenticação (Google Authenticator, Microsoft Authenticator ou 1Password). Ative-a uma vez; a partir daí, cada entrada pede o código de 6 dígitos.'
          }
        >
          <TwoFactorSettings />
        </ConsoleScreen>
      );
    case 'no-access':
      return (
        <ConsoleScreen
          icon={UserX}
          title={t('accessDenied') || 'Acesso negado'}
          description={t('consoleNoAccessDesc') || 'Esta conta não faz parte da equipa HIMMIH.'}
        />
      );
    case 'no-identity':
      return (
        <ConsoleScreen
          icon={ShieldAlert}
          title={t('consoleNoIdentityTitle') || 'Não foi possível confirmar a sua identidade'}
          description={t('consoleNoIdentityDesc') || 'Recarregue a página. Se continuar, termine a sessão e entre de novo.'}
        />
      );
    default:
      return (
        <main className="min-h-screen bg-background flex items-center justify-center" aria-busy="true">
          <Loader2 size={20} className="animate-spin text-muted-foreground" />
        </main>
      );
  }
}
