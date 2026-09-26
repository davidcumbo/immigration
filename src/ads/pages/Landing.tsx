import { useState } from 'react';
import {
  BedDouble, Briefcase, GraduationCap, Landmark, Plane, ShieldCheck, Map, Wallet, Eye, Moon, Sun, Target, ClipboardCheck, BarChart3,
} from 'lucide-react';
import { AdsLogo } from '../Brand';
import { StatusBadge } from '../ui';
import { useAdsTheme } from '../theme';
import {
  ADS_SSO_STATE_KEY, ADS_SSO_VERIFIER_KEY, navigateToTrustedOrigin, pkceChallengeFor, randomUrlToken, socialOrigin,
} from '../../lib/adsHandoff';

const CATEGORIES = [
  { icon: Plane, label: 'Travel' },
  { icon: Landmark, label: 'Immigration' },
  { icon: GraduationCap, label: 'Education' },
  { icon: Map, label: 'Tourism' },
  { icon: BedDouble, label: 'Accommodation' },
  { icon: Briefcase, label: 'Professional services' },
];

const STEPS = [
  { icon: Target, title: 'Build a campaign', body: 'Choose an objective, the destinations and languages you serve, a budget and a schedule.' },
  { icon: ClipboardCheck, title: 'HIMMIH reviews it', body: 'People check every ad and landing page against the advertising policy before anything is shown.' },
  { icon: Wallet, title: 'Prepaid budget', body: 'Add funds with Stripe. Submitted campaigns reserve their budget and can never spend more.' },
  { icon: BarChart3, title: 'Measure results', body: 'Impressions, clicks, CTR and cost — aggregated, de-duplicated and exportable.' },
];

const PRINCIPLES = [
  { icon: ShieldCheck, title: 'Every ad is reviewed by people', body: 'Campaigns go live only after HIMMIH review. Paying never approves an ad.' },
  { icon: Eye, title: 'Contextual, privacy-first targeting', body: 'Reach people by destination, language and context — never by sensitive personal data.' },
  { icon: Wallet, title: 'Prepaid and predictable', body: 'Your campaigns can never spend more than the balance you added.' },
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
  const rows: Array<[string, string]> = [
    ['Objective', 'Traffic to your website'],
    ['Audience', 'Destination Portugal · Portuguese, English'],
    ['Context', 'Study abroad, language courses'],
    ['Placement', 'HIMMIH feed'],
    ['Budget', 'Prepaid, reserved on submission'],
  ];
  return (
    <div className="ads-card hidden p-5 lg:block" aria-hidden="true">
      <div className="flex items-center justify-between gap-3 border-b border-ads-border pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-ads-muted">Campaign</p>
          <p className="mt-1 font-bold text-ads-text">Spring intake — Lisbon</p>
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
        Reviewed by HIMMIH before it can be shown.
      </div>
    </div>
  );
}

export function Landing() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [theme, setTheme] = useAdsTheme();

  async function signIn() {
    setBusy(true);
    setError(null);
    try {
      await startAdsSignIn();
    } catch {
      setError('Sign-in could not start in this browser. Allow site storage and try again.');
      setBusy(false);
    }
  }

  return (
    <div className="ads-root" data-testid="ads-landing">
      <header className="border-b border-ads-border bg-ads-bg">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <AdsLogo />
          <div className="flex items-center gap-2">
            <button type="button" className="ads-icon-btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label={theme === 'dark' ? 'Use light appearance' : 'Use dark appearance'}>
              {theme === 'dark' ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
            </button>
            <button type="button" className="ads-btn" onClick={signIn} disabled={busy}>Sign in</button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 sm:px-6">
        <section className="grid items-center gap-12 py-16 sm:py-24 lg:grid-cols-[minmax(0,1fr)_24rem]" aria-labelledby="ads-hero">
          <div>
            <p className="mb-4 text-xs font-bold uppercase tracking-[0.18em] text-ads-accent-text">HIMMIH Ads Manager</p>
            <h1 id="ads-hero" className="max-w-3xl text-4xl font-extrabold leading-[1.1] tracking-tight text-ads-text sm:text-[3.5rem]">
              Reach people planning where to travel, study, live and build their future.
            </h1>
            <p className="mt-6 max-w-2xl text-lg leading-relaxed text-ads-text-2">
              Plan, review and measure campaigns for the HIMMIH community in a professional Ads Manager built for travel,
              education, immigration and accommodation businesses.
            </p>
            <div className="mt-10 flex flex-wrap gap-3">
              <button type="button" className="ads-btn-primary h-11 px-6 text-base" onClick={signIn} disabled={busy}>Start advertising</button>
              <button type="button" className="ads-btn h-11 px-6 text-base" onClick={signIn} disabled={busy}>Sign in</button>
            </div>
            {error && <p role="alert" className="mt-4 text-sm text-ads-text">{error}</p>}
            <p className="mt-4 text-sm text-ads-muted">
              Sign in with your HIMMIH account — no new password. Ads Manager is available to HIMMIH professional pages, and ad
              delivery on HIMMIH is opening gradually.
            </p>
          </div>
          <ProductPreview />
        </section>

        <section aria-labelledby="ads-categories" className="border-t border-ads-border py-14">
          <h2 id="ads-categories" className="text-xl font-extrabold text-ads-text">Built for the businesses our community needs</h2>
          <ul className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {CATEGORIES.map(({ icon: Icon, label }) => (
              <li key={label} className="ads-card flex flex-col items-start gap-3 p-4">
                <Icon className="h-5 w-5 text-ads-accent-text" aria-hidden="true" />
                <span className="text-sm font-bold text-ads-text">{label}</span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="ads-how" className="border-t border-ads-border py-14">
          <h2 id="ads-how" className="text-xl font-extrabold text-ads-text">How it works</h2>
          <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map(({ icon: Icon, title, body }, index) => (
              <li key={title} className="ads-card p-5">
                <div className="flex items-center gap-3">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full border border-ads-border text-xs font-bold text-ads-text-2">{index + 1}</span>
                  <Icon className="h-5 w-5 text-ads-accent-text" aria-hidden="true" />
                </div>
                <h3 className="mt-4 font-bold text-ads-text">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-ads-muted">{body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="ads-principles" className="border-t border-ads-border py-14">
          <h2 id="ads-principles" className="sr-only">Our advertising principles</h2>
          <div className="grid gap-8 md:grid-cols-3">
            {PRINCIPLES.map(({ icon: Icon, title, body }) => (
              <div key={title}>
                <Icon className="h-5 w-5 text-ads-accent-text" aria-hidden="true" />
                <h3 className="mt-3 font-bold text-ads-text">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-ads-muted">{body}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-ads-border">
        <div className="mx-auto flex max-w-6xl flex-wrap gap-4 px-4 py-8 text-sm text-ads-muted sm:px-6">
          <span>© HIMMIH</span>
          <button type="button" className="hover:text-ads-text" onClick={() => navigateToTrustedOrigin(`${socialOrigin()}/terms`)}>Terms</button>
          <button type="button" className="hover:text-ads-text" onClick={() => navigateToTrustedOrigin(`${socialOrigin()}/privacy`)}>Privacy</button>
          <button type="button" className="hover:text-ads-text" onClick={() => navigateToTrustedOrigin(`${socialOrigin()}/`)}>immitrip.com</button>
        </div>
      </footer>
    </div>
  );
}
