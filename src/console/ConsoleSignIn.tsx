import React, { useState } from 'react';
import { KeyRound, Loader2, Lock } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { authErrorMessage, callAuthGateway, type AuthGatewayError, type AuthSession } from '../lib/authGateway';
import { ConsoleScreen } from './ConsoleScreen';

/**
 * The console's password step. The e-mail is not typed: it is the person Cloudflare Access just
 * identified, shown read-only, and the console's Worker signs that same address into the request
 * — the platform refuses any other (worker/auth/gateway.ts). The same wrong-password waits as the
 * public sign-in apply.
 */
export function ConsoleSignIn({ email }: { email: string }) {
  const { t, language } = useLanguage();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The console has no recovery form: the platform's "Forgot password?" lives on immitrip.com.
  const consoleT = (key: string) => (key === 'forgot' ? `immitrip.com → ${t('forgot')}` : t(key));
  const fail = (failure: AuthGatewayError) => {
    setError(authErrorMessage(failure, consoleT, language));
    setBusy(false);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!password) return fail({ code: 'password_required' });
    setBusy(true);
    setError(null);
    const result = await callAuthGateway<{ session?: AuthSession }>('console-signin', { email, password, website: '' });
    setPassword('');
    if ('error' in result) return fail(result.error);
    const session = result.data.session;
    if (!session?.access_token || !session.refresh_token) return fail({ code: 'auth_unavailable' });
    const { error: sessionError } = await supabase.auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token });
    if (sessionError) return fail({ code: 'auth_unavailable' });
    // AuthContext hears SIGNED_IN and the gate moves on to the second factor.
    setBusy(false);
  };

  return (
    <ConsoleScreen
      icon={Lock}
      title={t('consoleSignInTitle') || 'Consola da equipa HIMMIH'}
      description={t('consoleSignInDesc') || 'Acesso restrito. Confirme a sua palavra-passe para continuar.'}
    >
      <form className="mt-6 space-y-4" onSubmit={submit} noValidate>
        <div>
          <label htmlFor="console-email" className="block text-xs font-medium text-muted-foreground mb-1.5">
            {t('email') || 'Email'}
          </label>
          <input
            id="console-email"
            type="email"
            value={email}
            readOnly
            autoComplete="username"
            className="w-full bg-surface-2 border border-border rounded-md px-3.5 py-2.5 text-sm text-muted-foreground"
          />
        </div>
        <div>
          <label htmlFor="console-password" className="block text-xs font-medium text-muted-foreground mb-1.5">
            {t('password') || 'Palavra-passe'}
          </label>
          <input
            id="console-password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            autoFocus
            maxLength={128}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'console-signin-error' : undefined}
            className="w-full bg-surface-2 border border-border focus:border-accent focus:outline-none rounded-md px-3.5 py-2.5 text-sm text-foreground transition-all"
          />
        </div>

        {error && (
          <p id="console-signin-error" role="alert" className="text-xs text-error text-center">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-cta text-cta-foreground rounded-md text-sm font-bold transition-all hover:opacity-90 disabled:opacity-50"
        >
          {busy ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={16} />}
          {t('signIn') || 'Entrar'}
        </button>
      </form>
    </ConsoleScreen>
  );
}
