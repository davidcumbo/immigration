import { useState } from 'react';
import { BedDouble, Briefcase, GraduationCap, Landmark, Plane, ShieldCheck, Map, Wallet, Eye } from 'lucide-react';
import { AdsLogo } from '../Shell';
import {
  ADS_SSO_STATE_KEY, ADS_SSO_VERIFIER_KEY, navigateToTrustedOrigin, pkceChallengeFor, randomUrlToken, socialOrigin,
} from '../../lib/adsHandoff';

const AUDIENCES = [
  { icon: Plane, label: 'Travel' },
  { icon: Landmark, label: 'Immigration' },
  { icon: GraduationCap, label: 'Education' },
  { icon: Map, label: 'Tourism' },
  { icon: BedDouble, label: 'Accommodation' },
  { icon: Briefcase, label: 'Professional services' },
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

export function Landing() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    <div className="ads-root">
      <header className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <AdsLogo />
        <button type="button" className="ads-btn" onClick={signIn} disabled={busy}>Sign in</button>
      </header>

      <main className="mx-auto max-w-6xl px-4 sm:px-6">
        <section className="py-16 sm:py-24">
          <p className="mb-4 text-sm font-bold uppercase tracking-widest text-[#1d9bf0]">HIMMIH Ads</p>
          <h1 className="max-w-3xl text-4xl font-extrabold leading-tight tracking-tight text-white sm:text-6xl">
            Reach people planning their next journey, study or migration.
          </h1>
          <p className="mt-6 max-w-2xl text-lg text-[#d7dadc]">
            Advertise to the HIMMIH community at the moment they are choosing where to study, fly, stay and settle — in a
            professional Ads Manager built for travel, education and immigration businesses.
          </p>
          <div className="mt-10 flex flex-wrap gap-3">
            <button type="button" className="ads-btn-primary px-6 py-3 text-base" onClick={signIn} disabled={busy}>Start advertising</button>
            <button type="button" className="ads-btn px-6 py-3 text-base" onClick={signIn} disabled={busy}>Sign in</button>
          </div>
          {error && <p role="alert" className="mt-4 text-sm text-white">{error}</p>}
          <p className="mt-4 text-sm text-[#818384]">Use your HIMMIH account. Ads Manager is available to HIMMIH professional pages.</p>
        </section>

        <section aria-labelledby="audiences" className="border-t border-[#343536] py-14">
          <h2 id="audiences" className="text-xl font-extrabold text-white">Built for the businesses our community needs</h2>
          <ul className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {AUDIENCES.map(({ icon: Icon, label }) => (
              <li key={label} className="ads-card flex flex-col items-start gap-3 p-4">
                <Icon className="h-6 w-6 text-[#1d9bf0]" aria-hidden="true" />
                <span className="font-bold text-white">{label}</span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="principles" className="border-t border-[#343536] py-14">
          <h2 id="principles" className="sr-only">How HIMMIH Ads works</h2>
          <div className="grid gap-6 md:grid-cols-3">
            {PRINCIPLES.map(({ icon: Icon, title, body }) => (
              <div key={title}>
                <Icon className="h-6 w-6 text-[#1d9bf0]" aria-hidden="true" />
                <h3 className="mt-3 font-bold text-white">{title}</h3>
                <p className="mt-1 text-sm text-[#818384]">{body}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-6xl flex-wrap gap-4 border-t border-[#343536] px-4 py-8 text-sm text-[#818384] sm:px-6">
        <span>© HIMMIH</span>
        <button type="button" className="hover:text-white" onClick={() => navigateToTrustedOrigin(`${socialOrigin()}/terms`)}>Terms</button>
        <button type="button" className="hover:text-white" onClick={() => navigateToTrustedOrigin(`${socialOrigin()}/privacy`)}>Privacy</button>
        <button type="button" className="hover:text-white" onClick={() => navigateToTrustedOrigin(`${socialOrigin()}/`)}>immitrip.com</button>
      </footer>
    </div>
  );
}
