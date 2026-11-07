import { useTheme } from '../lib/ThemeContext';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Megaphone } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { isNativeApp } from '../lib/platform';
import { openSafeExternalUrl } from '../lib/openSafeExternalUrl';
import {
  PKCE_CHALLENGE_PATTERN,
  SSO_STATE_PATTERN,
  adsOrigin,
  buildHandoffDestination,
  isTrustedHandoffUrl,
  navigateToTrustedOrigin,
} from '../lib/adsHandoff';

/**
 * immitrip.com/ads-sso — the HIMMIH side of the sign-in handoff to ads.immitrip.com.
 *
 * The signed-in user explicitly confirms before anything is issued, so a page that merely
 * links here cannot silently sign someone into Ads. The HIMMIH session itself never leaves
 * this origin: the Worker returns a one-time code bound to the Ads tab's PKCE challenge, and
 * only that code travels (in a URL fragment) to the fixed Ads callback.
 */
export function AdsHandoffPage() {
  const { t, language } = useLanguage();
  const { theme } = useTheme();
  const { session, profile } = useAuth() as { session: unknown; profile?: { full_name?: string | null } | null };
  const [params] = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const challenge = params.get('challenge') || '';
  const state = params.get('state') || '';
  const valid = PKCE_CHALLENGE_PATTERN.test(challenge) && SSO_STATE_PATTERN.test(state);

  async function handleContinue() {
    // The Ads cookie session is the web's alone (worker/appCors.ts never grants it across origins):
    // the native app opens the Ads site in the phone's browser, where the member signs in.
    if (isNativeApp()) {
      openSafeExternalUrl(`${adsOrigin()}/`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('no-session');
      const response = await fetch('/api/ads/sso/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ challenge }),
      });
      const body = await response.json().catch(() => ({})) as { callback_url?: string; code?: string; error?: string };
      if (!response.ok || !body.callback_url || !body.code) {
        setError(body.error || t('adsHandoffError'));
        return;
      }
      // Carries HIMMIH's language and the account's look into Ads (see buildHandoffDestination).
      const destination = buildHandoffDestination(body.callback_url, body.code, state, language, theme);
      if (!body.callback_url.startsWith(adsOrigin()) || !isTrustedHandoffUrl(destination) || !navigateToTrustedOrigin(destination)) {
        setError(t('adsHandoffError'));
      }
    } catch {
      setError(t('adsHandoffError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 sm:p-8 text-foreground">
        <div className="flex items-center gap-3 mb-5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-black">
            <Megaphone className="h-5 w-5" aria-hidden="true" />
          </span>
          <h1 className="text-xl font-bold">{t('adsHandoffTitle')}</h1>
        </div>

        {!valid ? (
          <p className="text-muted-foreground">{t('adsHandoffInvalid')}</p>
        ) : !session ? (
          <>
            <p className="text-muted-foreground mb-6">{t('adsHandoffSignIn')}</p>
            <Link to="/auth" className="inline-flex w-full justify-center rounded-full bg-accent hover:bg-accent-hover px-5 py-3 font-bold text-black">
              {t('adsHandoffSignInButton')}
            </Link>
          </>
        ) : (
          <>
            <p className="text-muted-foreground mb-2">{t('adsHandoffBody')}</p>
            {profile?.full_name ? (
              <p className="mb-6 text-sm text-muted-foreground">
                {t('adsHandoffSignedInAs')} <span className="font-bold text-foreground">{profile.full_name}</span>
              </p>
            ) : <div className="mb-6" />}
            {error && <p role="alert" className="mb-4 rounded-lg border border-error px-3 py-2 text-sm font-semibold text-error">{error}</p>}
            <div className="flex flex-col gap-3">
              <button
                type="button"
                onClick={handleContinue}
                disabled={busy}
                className="w-full rounded-full bg-accent hover:bg-accent-hover disabled:opacity-60 px-5 py-3 font-bold text-black"
              >
                {busy ? '…' : t('adsHandoffContinue')}
              </button>
              <Link to="/" className="w-full text-center rounded-full border border-border px-5 py-3 font-bold">
                {t('adsHandoffCancel')}
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
