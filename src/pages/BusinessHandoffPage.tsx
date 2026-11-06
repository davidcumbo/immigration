import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Building2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { useTheme } from '../lib/ThemeContext';
import { baseTheme } from '../lib/themeModes';
import { isNativeApp } from '../lib/platform';
import { openSafeExternalUrl } from '../lib/openSafeExternalUrl';
import {
  PKCE_CHALLENGE_PATTERN,
  SSO_STATE_PATTERN,
  buildHandoffDestination,
  businessOrigin,
  isTrustedBusinessHandoffUrl,
  navigateToTrustedBusinessOrigin,
} from '../lib/businessHandoff';

/**
 * immitrip.com/business-sso — the HIMMIH side of the sign-in handoff to business.immitrip.com,
 * the same design as /ads-sso (src/pages/AdsHandoffPage.tsx).
 *
 * The signed-in user explicitly confirms before anything is issued, so a page that merely links
 * here cannot silently sign someone into Business. The HIMMIH session never leaves this origin:
 * the Worker returns a one-time code bound to the Business tab's PKCE challenge and to the
 * "business" audience, and only that code travels (in a URL fragment) to the fixed callback.
 *
 * Opened without a challenge — from a HIMMIH notification such as a team invitation — it offers a
 * plain link to business.immitrip.com, which starts a proper handoff from its own tab.
 */
export function BusinessHandoffPage() {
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
    // The Business cookie session is the web's alone (worker/appCors.ts never grants it across
    // origins): the native app opens the Business site in the phone's browser, where the member signs in.
    if (isNativeApp()) {
      openSafeExternalUrl(`${businessOrigin()}/`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('no-session');
      const response = await fetch('/api/biz/sso/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ challenge }),
      });
      const body = await response.json().catch(() => ({})) as { callback_url?: string; code?: string; error?: string };
      if (!response.ok || !body.callback_url || !body.code) {
        setError(body.error || t('businessHandoffError'));
        return;
      }
      const destination = buildHandoffDestination(body.callback_url, body.code, state, language, baseTheme(theme));
      if (!body.callback_url.startsWith(businessOrigin()) || !isTrustedBusinessHandoffUrl(destination) || !navigateToTrustedBusinessOrigin(destination)) {
        setError(t('businessHandoffError'));
      }
    } catch {
      setError(t('businessHandoffError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 sm:p-8 text-foreground">
        <div className="flex items-center gap-3 mb-5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-black">
            <Building2 className="h-5 w-5" aria-hidden="true" />
          </span>
          <h1 className="text-xl font-bold">{t('businessHandoffTitle')}</h1>
        </div>

        {!valid ? (
          <>
            <p className="text-muted-foreground mb-6">{t('businessHandoffOpenBody')}</p>
            <button
              type="button"
              onClick={() => navigateToTrustedBusinessOrigin(`${businessOrigin()}/`)}
              className="w-full rounded-full bg-accent hover:bg-accent-hover px-5 py-3 font-bold text-black"
            >
              {t('businessHandoffOpen')}
            </button>
          </>
        ) : !session ? (
          <>
            <p className="text-muted-foreground mb-6">{t('businessHandoffSignIn')}</p>
            <Link to="/auth" className="inline-flex w-full justify-center rounded-full bg-accent hover:bg-accent-hover px-5 py-3 font-bold text-black">
              {t('adsHandoffSignInButton')}
            </Link>
          </>
        ) : (
          <>
            <p className="text-muted-foreground mb-2">{t('businessHandoffBody')}</p>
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
                {busy ? '…' : t('businessHandoffContinue')}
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
