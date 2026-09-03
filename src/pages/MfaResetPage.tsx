import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ShieldOff, ShieldAlert, Loader2, LogIn, Settings as SettingsIcon } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';

/**
 * Landing page for the two-factor recovery link emailed to the account address.
 *
 * Public by design: the recovery mail is very often opened on a phone where the person is not
 * signed in. The single-use 256-bit token in the URL is the only credential — `redeem_mfa_reset`
 * validates it server-side and answers the same way for expired, already-used and never-existed,
 * so this page cannot be used to probe tokens.
 */
export function MfaResetPage() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [state, setState] = useState<'working' | 'done' | 'invalid'>('working');
  // React 18 StrictMode double-invokes effects in dev; the token is single-use, so guard it.
  const redeemed = useRef(false);

  useEffect(() => {
    if (redeemed.current) return;
    redeemed.current = true;
    (async () => {
      if (!token) { setState('invalid'); return; }
      try {
        const { data, error } = await supabase.rpc('redeem_mfa_reset', { p_token: token });
        setState(!error && (data as any)?.ok === true ? 'done' : 'invalid');
      } catch {
        setState('invalid');
      }
    })();
  }, [token]);

  return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center px-4">
      <div className="w-full max-w-sm bg-surface border border-border rounded-lg p-8 text-center">
        {state === 'working' && (
          <>
            <Loader2 size={28} className="animate-spin text-accent mx-auto" />
            <p className="text-sm text-muted-foreground mt-4">{t('mfaResetVerifying')}</p>
          </>
        )}

        {state === 'done' && (
          <>
            <div className="w-12 h-12 rounded-md bg-accent/10 border border-accent/20 flex items-center justify-center mx-auto">
              <ShieldOff size={24} className="text-accent" />
            </div>
            <h1 className="text-base font-semibold text-foreground mt-4">{t('mfaResetSuccessTitle')}</h1>
            <p className="text-sm text-muted-foreground mt-2 leading-relaxed">{t('mfaResetSuccessDesc')}</p>
            <button
              type="button"
              onClick={() => navigate('/auth')}
              className="w-full flex items-center justify-center gap-2 mt-6 px-4 py-3 bg-accent text-accent-foreground rounded-md text-sm font-medium transition-all hover:opacity-90"
            >
              <LogIn size={16} />
              {t('mfaResetGoToLogin')}
            </button>
            <p className="text-xs text-muted-foreground mt-4 flex items-center justify-center gap-1.5">
              <SettingsIcon size={12} />
              {t('mfaResetReenableHint')}
            </p>
          </>
        )}

        {state === 'invalid' && (
          <>
            <div className="w-12 h-12 rounded-md bg-danger/10 border border-danger/20 flex items-center justify-center mx-auto">
              <ShieldAlert size={24} className="text-danger" />
            </div>
            <h1 className="text-base font-semibold text-foreground mt-4">{t('mfaResetInvalidTitle')}</h1>
            <p className="text-sm text-muted-foreground mt-2 leading-relaxed">{t('mfaResetInvalidDesc')}</p>
            <button
              type="button"
              onClick={() => navigate('/auth')}
              className="w-full flex items-center justify-center gap-2 mt-6 px-4 py-3 bg-accent text-accent-foreground rounded-md text-sm font-medium transition-all hover:opacity-90"
            >
              <LogIn size={16} />
              {t('mfaResetGoToLogin')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
