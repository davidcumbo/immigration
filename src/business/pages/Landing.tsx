import { useState } from 'react';
import { BadgeCheck, Briefcase, Building2, Handshake, KeyRound, Lock, Moon, Store, Sun, Users } from 'lucide-react';
import { BusinessLogo } from '../Brand';
import { useBusinessTheme } from '../theme';
import { useBusinessT } from '../i18n';
import { LanguageSwitcher } from '../LanguageSwitcher';
import {
  BUSINESS_SSO_STATE_KEY, BUSINESS_SSO_VERIFIER_KEY, navigateToTrustedBusinessOrigin, pkceChallengeFor, randomUrlToken, socialOrigin,
} from '../../lib/businessHandoff';

const FEATURES = [
  { icon: Building2, key: 'organizations' },
  { icon: Users, key: 'team' },
  { icon: Briefcase, key: 'talent' },
  { icon: Store, key: 'market' },
  { icon: Handshake, key: 'partners' },
];

const PRINCIPLES = [
  { icon: KeyRound, key: 'identity' },
  { icon: BadgeCheck, key: 'verified' },
  { icon: Lock, key: 'private' },
];

/** Starts the sign-in handoff: PKCE verifier + state stay in this tab only. */
export async function startBusinessSignIn(): Promise<void> {
  const verifier = randomUrlToken(32);
  const state = randomUrlToken(16);
  const challenge = await pkceChallengeFor(verifier);
  window.sessionStorage.setItem(BUSINESS_SSO_VERIFIER_KEY, verifier);
  window.sessionStorage.setItem(BUSINESS_SSO_STATE_KEY, state);
  const params = new URLSearchParams({ challenge, state });
  navigateToTrustedBusinessOrigin(`${socialOrigin()}/business-sso?${params.toString()}`);
}

export function Landing() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [theme, setTheme] = useBusinessTheme();
  const { t } = useBusinessT();

  async function signIn() {
    setBusy(true);
    setError(null);
    try {
      await startBusinessSignIn();
    } catch {
      setError(t('landing.signInBlocked'));
      setBusy(false);
    }
  }

  return (
    <div className="biz-root" data-testid="business-landing">
      <header className="border-b border-biz-border bg-biz-bg">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <BusinessLogo />
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <button type="button" className="biz-icon-btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label={theme === 'dark' ? t('account.useLight') : t('account.useDark')}>
              {theme === 'dark' ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
            </button>
            <button type="button" className="biz-btn" onClick={signIn} disabled={busy}>{t('landing.signIn')}</button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 sm:px-6">
        <section className="py-16 sm:py-24" aria-labelledby="biz-hero">
          <p className="mb-4 text-xs font-bold uppercase tracking-[0.18em] text-biz-accent-text">{t('landing.eyebrow')}</p>
          <h1 id="biz-hero" className="max-w-3xl text-4xl font-extrabold leading-[1.1] tracking-tight text-biz-text sm:text-[3.25rem]">
            {t('landing.hero')}
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-biz-text-2">{t('landing.intro')}</p>
          <div className="mt-10 flex flex-wrap gap-3">
            <button type="button" className="biz-btn-primary h-11 px-6 text-base" onClick={signIn} disabled={busy}>{t('landing.start')}</button>
          </div>
          {error && <p role="alert" className="mt-4 text-sm font-semibold text-biz-danger">{error}</p>}
          <p className="mt-4 text-sm text-biz-muted">{t('landing.signInNote')}</p>
        </section>

        <section aria-labelledby="biz-features" className="border-t border-biz-border py-14">
          <h2 id="biz-features" className="text-xl font-extrabold text-biz-text">{t('landing.featuresTitle')}</h2>
          <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map(({ icon: Icon, key }) => (
              <li key={key} className="biz-card p-5">
                <Icon className="h-5 w-5 text-biz-accent-text" aria-hidden="true" />
                <h3 className="mt-4 font-bold text-biz-text">{t(`landing.feature.${key}.title`)}</h3>
                <p className="mt-1 text-sm leading-relaxed text-biz-muted">{t(`landing.feature.${key}.body`)}</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="biz-principles" className="border-t border-biz-border py-14">
          <h2 id="biz-principles" className="sr-only">{t('landing.principlesTitle')}</h2>
          <div className="grid gap-8 md:grid-cols-3">
            {PRINCIPLES.map(({ icon: Icon, key }) => (
              <div key={key}>
                <Icon className="h-5 w-5 text-biz-accent-text" aria-hidden="true" />
                <h3 className="mt-3 font-bold text-biz-text">{t(`landing.principle.${key}.title`)}</h3>
                <p className="mt-1 text-sm leading-relaxed text-biz-muted">{t(`landing.principle.${key}.body`)}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-biz-border">
        <div className="mx-auto flex max-w-6xl flex-wrap gap-4 px-4 py-8 text-sm text-biz-muted sm:px-6">
          <span>© HIMMIH TRIP</span>
          <button type="button" className="hover:text-biz-text" onClick={() => navigateToTrustedBusinessOrigin(`${socialOrigin()}/terms`)}>{t('landing.terms')}</button>
          <button type="button" className="hover:text-biz-text" onClick={() => navigateToTrustedBusinessOrigin(`${socialOrigin()}/privacy`)}>{t('landing.privacy')}</button>
          <button type="button" className="hover:text-biz-text" onClick={() => navigateToTrustedBusinessOrigin(`${socialOrigin()}/`)}>immitrip.com</button>
        </div>
      </footer>
    </div>
  );
}
