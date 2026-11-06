import { useState } from 'react';
import {
  BedDouble, Briefcase, GraduationCap, Landmark, Plane, ShieldCheck, Map, Wallet, Eye, Moon, Sun, Target, ClipboardCheck, BarChart3,
} from 'lucide-react';
import { AdsLogo } from '../Brand';
import { StatusBadge } from '../ui';
import { useAdsTheme } from '../theme';
import { useAdsT } from '../i18n';
import { LanguageSwitcher } from '../LanguageSwitcher';
import {
  ADS_SSO_STATE_KEY, ADS_SSO_VERIFIER_KEY, navigateToTrustedOrigin, pkceChallengeFor, randomUrlToken, socialOrigin,
} from '../../lib/adsHandoff';

// Dictionary keys, not text: the labels are read through t() at render so a language switch
// re-labels the page in place.
const CATEGORIES = [
  { icon: Plane, key: 'travel' },
  { icon: Landmark, key: 'immigration' },
  { icon: GraduationCap, key: 'education' },
  { icon: Map, key: 'tourism' },
  { icon: BedDouble, key: 'accommodation' },
  { icon: Briefcase, key: 'professional' },
];

const STEPS = [
  { icon: Target, key: 'build' },
  { icon: ClipboardCheck, key: 'review' },
  { icon: Wallet, key: 'prepaid' },
  { icon: BarChart3, key: 'measure' },
];

const PRINCIPLES = [
  { icon: ShieldCheck, key: 'reviewed' },
  { icon: Eye, key: 'contextual' },
  { icon: Wallet, key: 'prepaid' },
];

/** Starts the sign-in handoff: PKCE verifier + state stay in this tab only. */
export async function startAdsSignIn(): Promise<void> {
  const verifier = randomUrlToken(32);
  const state = randomUrlToken(16);
  const challenge = await pkceChallengeFor(verifier);
  window.sessionStorage.setItem(ADS_SSO_VERIFIER_KEY, verifier);
  window.sessionStorage.setItem(ADS_SSO_STATE_KEY, state);
  const params = new URLSearchParams({ challenge, state });
  navigateToTrustedOrigin(`${socialOrigin()}/ads-sso?${params.toString()}`);
}

/** An illustration of the campaign summary, with no figures: nothing here is real account data. */
function ProductPreview() {
  const { t } = useAdsT();
  const rows = ['objective', 'audience', 'context', 'placement', 'budget'].map((key) => [
    t(`landing.preview.${key}`), t(`landing.preview.${key}Value`),
  ]);
  return (
    <div className="ads-card hidden p-5 lg:block" aria-hidden="true">
      <div className="flex items-center justify-between gap-3 border-b border-ads-border pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-ads-muted">{t('landing.preview.campaign')}</p>
          <p className="mt-1 font-bold text-ads-text">{t('landing.preview.campaignName')}</p>
        </div>
        <StatusBadge status="PENDING_REVIEW" />
      </div>
      <dl className="divide-y divide-ads-border">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 py-3 text-sm">
            <dt className="text-ads-muted">{label}</dt>
            <dd className="text-right font-semibold text-ads-text">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-2 flex items-center gap-2 rounded-lg bg-ads-surface-2 px-3 py-2.5 text-xs text-ads-text-2">
        <ShieldCheck className="h-4 w-4 shrink-0 text-ads-accent-text" />
        {t('landing.preview.reviewed')}
      </div>
    </div>
  );
}

export function Landing() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [theme, setTheme] = useAdsTheme();
  const { t } = useAdsT();

  async function signIn() {
    setBusy(true);
    setError(null);
    try {
      await startAdsSignIn();
    } catch {
      setError(t('landing.signInBlocked'));
      setBusy(false);
    }
  }

  return (
    <div className="ads-root" data-testid="ads-landing">
      <header className="border-b border-ads-border bg-ads-bg">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <AdsLogo />
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <button type="button" className="ads-icon-btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label={theme === 'dark' ? t('landing.useLight') : t('landing.useDark')}>
              {theme === 'dark' ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
            </button>
            <button type="button" className="ads-btn" onClick={signIn} disabled={busy}>{t('landing.signIn')}</button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 sm:px-6">
        <section className="grid items-center gap-12 py-16 sm:py-24 lg:grid-cols-[minmax(0,1fr)_24rem]" aria-labelledby="ads-hero">
          <div>
            <p className="mb-4 text-xs font-bold uppercase tracking-[0.18em] text-ads-accent-text">{t('landing.eyebrow')}</p>
            <h1 id="ads-hero" className="max-w-3xl text-4xl font-extrabold leading-[1.1] tracking-tight text-ads-text sm:text-[3.5rem]">
              {t('landing.hero')}
            </h1>
            <p className="mt-6 max-w-2xl text-lg leading-relaxed text-ads-text-2">{t('landing.intro')}</p>
            <div className="mt-10 flex flex-wrap gap-3">
              <button type="button" className="ads-btn-primary h-11 px-6 text-base" onClick={signIn} disabled={busy}>{t('landing.start')}</button>
              <button type="button" className="ads-btn h-11 px-6 text-base" onClick={signIn} disabled={busy}>{t('landing.signIn')}</button>
            </div>
            {error && <p role="alert" className="mt-4 text-sm font-semibold text-ads-danger">{error}</p>}
            <p className="mt-4 text-sm text-ads-muted">{t('landing.signInNote')}</p>
          </div>
          <ProductPreview />
        </section>

        <section aria-labelledby="ads-categories" className="border-t border-ads-border py-14">
          <h2 id="ads-categories" className="text-xl font-extrabold text-ads-text">{t('landing.categoriesTitle')}</h2>
          <ul className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {CATEGORIES.map(({ icon: Icon, key }) => (
              <li key={key} className="ads-card flex flex-col items-start gap-3 p-4">
                <Icon className="h-5 w-5 text-ads-accent-text" aria-hidden="true" />
                <span className="text-sm font-bold text-ads-text">{t(`landing.category.${key}`)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="ads-how" className="border-t border-ads-border py-14">
          <h2 id="ads-how" className="text-xl font-extrabold text-ads-text">{t('landing.howTitle')}</h2>
          <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map(({ icon: Icon, key }, index) => (
              <li key={key} className="ads-card p-5">
                <div className="flex items-center gap-3">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full border border-ads-border text-xs font-bold text-ads-text-2">{index + 1}</span>
                  <Icon className="h-5 w-5 text-ads-accent-text" aria-hidden="true" />
                </div>
                <h3 className="mt-4 font-bold text-ads-text">{t(`landing.step.${key}.title`)}</h3>
                <p className="mt-1 text-sm leading-relaxed text-ads-muted">{t(`landing.step.${key}.body`)}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="ads-principles" className="border-t border-ads-border py-14">
          <h2 id="ads-principles" className="sr-only">{t('landing.principlesTitle')}</h2>
          <div className="grid gap-8 md:grid-cols-3">
            {PRINCIPLES.map(({ icon: Icon, key }) => (
              <div key={key}>
                <Icon className="h-5 w-5 text-ads-accent-text" aria-hidden="true" />
                <h3 className="mt-3 font-bold text-ads-text">{t(`landing.principle.${key}.title`)}</h3>
                <p className="mt-1 text-sm leading-relaxed text-ads-muted">{t(`landing.principle.${key}.body`)}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-ads-border">
        <div className="mx-auto flex max-w-6xl flex-wrap gap-4 px-4 py-8 text-sm text-ads-muted sm:px-6">
          <span>© HIMMIH TRIP</span>
          <button type="button" className="hover:text-ads-text" onClick={() => navigateToTrustedOrigin(`${socialOrigin()}/terms`)}>{t('landing.terms')}</button>
          <button type="button" className="hover:text-ads-text" onClick={() => navigateToTrustedOrigin(`${socialOrigin()}/privacy`)}>{t('landing.privacy')}</button>
          <button type="button" className="hover:text-ads-text" onClick={() => navigateToTrustedOrigin(`${socialOrigin()}/`)}>immitrip.com</button>
        </div>
      </footer>
    </div>
  );
}
