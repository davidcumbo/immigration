import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BUSINESS_SSO_STATE_KEY, BUSINESS_SSO_VERIFIER_KEY, parseHandoffFragment } from '../../lib/businessHandoff';
import { exchangeHandoff, loadSession } from '../api';
import { useBusiness } from '../BusinessContext';
import { BusinessLogo, OpeningBusiness } from '../Brand';
import { startBusinessSignIn } from './Landing';
import { useBusinessT } from '../i18n';

/**
 * business.immitrip.com/auth/callback#handoff=…&state=…
 *
 * The state must match the one THIS tab stored before leaving, and the verifier must be present,
 * so a link crafted by someone else (login CSRF / session fixation) is refused before any request
 * is made. The fragment is removed from history immediately.
 */
export function Callback() {
  const navigate = useNavigate();
  const { refresh } = useBusiness();
  const { t } = useBusinessT();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const fragment = parseHandoffFragment(window.location.hash);
    window.history.replaceState(null, '', '/auth/callback');
    let expectedState: string | null = null;
    let verifier: string | null = null;
    try {
      expectedState = window.sessionStorage.getItem(BUSINESS_SSO_STATE_KEY);
      verifier = window.sessionStorage.getItem(BUSINESS_SSO_VERIFIER_KEY);
      window.sessionStorage.removeItem(BUSINESS_SSO_STATE_KEY);
      window.sessionStorage.removeItem(BUSINESS_SSO_VERIFIER_KEY);
    } catch {
      // Storage unavailable: treated as a missing verifier below.
    }
    if (!fragment || !verifier || !expectedState || fragment.state !== expectedState) {
      setError(t('callback.invalidLink'));
      return;
    }
    (async () => {
      try {
        await exchangeHandoff(fragment.code, verifier as string);
        await loadSession();
        await refresh();
        navigate('/', { replace: true });
      } catch (err) {
        setError(err instanceof Error ? err.message : t('error.signInFailed'));
      }
    })();
  }, [navigate, refresh, t]);

  if (!error) return <OpeningBusiness />;
  return (
    <div className="biz-root flex flex-col items-center justify-center px-4">
      <div className="biz-card w-full max-w-md p-6 text-center">
        <div className="mb-6 flex justify-center"><BusinessLogo /></div>
        <p role="alert" className="font-semibold text-biz-danger">{error}</p>
        <button type="button" className="biz-btn-primary mt-6" onClick={() => startBusinessSignIn()}>{t('callback.signInAgain')}</button>
      </div>
    </div>
  );
}
