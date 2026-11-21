import { useEffect, useRef, useState } from 'react';
import {
  BedDouble, Briefcase, Eye, GraduationCap, Landmark, Map as MapIcon, Plane, ShieldCheck, Wallet,
} from 'lucide-react';
import { AdsLogo } from '../Brand';
import { useAdsTheme } from '../theme';
import { nextTheme } from '../../lib/themeModes';
import { ThemeIcon } from '../ThemeIcon';
import { useAdsT } from '../i18n';
import { LanguageSwitcher } from '../LanguageSwitcher';
import {
  ADS_SSO_STATE_KEY, ADS_SSO_VERIFIER_KEY, navigateToTrustedOrigin, pkceChallengeFor, randomUrlToken, socialOrigin,
} from '../../lib/adsHandoff';
import { LandingAirportScene } from '../LandingAirportScene';
import { landingSkyNow, msUntilNextLandingSkyChange, type LandingSky } from '../../lib/landing/sky';

const FEATURES = [
  { icon: Plane, key: 'travel' },
  { icon: Landmark, key: 'immigration' },
  { icon: GraduationCap, key: 'education' },
  { icon: MapIcon, key: 'tourism' },
  { icon: BedDouble, key: 'accommodation' },
  { icon: Briefcase, key: 'professional' },
] as const;

const PRINCIPLES = [
  { icon: ShieldCheck, key: 'reviewed' },
  { icon: Eye, key: 'contextual' },
  { icon: Wallet, key: 'prepaid' },
] as const;

const SECTIONS = [
  { id: 'ads-hero', index: '01', labelKey: 'landing.section.hero' as const },
  { id: 'ads-features', index: '02', labelKey: 'landing.section.features' as const },
  { id: 'ads-contact', index: '03', labelKey: 'landing.section.contact' as const },
] as const;

type SlideDir = 'next' | 'prev';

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

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function easeOutQuint(t: number): number {
  return 1 - (1 - t) ** 5;
}

function smoothScrollToId(id: string, durationMs = 820): Promise<void> {
  const el = document.getElementById(id);
  if (!el) return Promise.resolve();

  const header = document.querySelector('.him-landing-bar') as HTMLElement | null;
  const offset = header?.offsetHeight ?? 0;
  const start = window.scrollY;
  const target = Math.max(0, el.getBoundingClientRect().top + start - offset * 0.15);
  const distance = target - start;

  if (Math.abs(distance) < 2 || prefersReducedMotion()) {
    window.scrollTo(0, target);
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    let startTime: number | null = null;
    const step = (now: number) => {
      if (startTime == null) startTime = now;
      const t = Math.min(1, (now - startTime) / durationMs);
      window.scrollTo(0, start + distance * easeOutQuint(t));
      if (t < 1) {
        requestAnimationFrame(step);
      } else {
        resolve();
      }
    };
    requestAnimationFrame(step);
  });
}

/** Signed-out Ads host — same N'djili cinema + TURA panels as Business. */
export function Landing() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [featureIndex, setFeatureIndex] = useState(0);
  const [slideDir, setSlideDir] = useState<SlideDir>('next');
  const [slideKey, setSlideKey] = useState(0);
  const [activeSection, setActiveSection] = useState<string>('ads-hero');
  const [sky, setSky] = useState<LandingSky>(() => landingSkyNow());
  const [cinemaDone, setCinemaDone] = useState(false);
  const [theme, setTheme] = useAdsTheme();
  const { t } = useAdsT();
  const scrollingRef = useRef(false);

  const active = FEATURES[featureIndex]!;
  const ActiveIcon = active.icon;
  const prevFeature = FEATURES[(featureIndex - 1 + FEATURES.length) % FEATURES.length]!;
  const nextFeature = FEATURES[(featureIndex + 1) % FEATURES.length]!;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sync = () => {
      setSky(landingSkyNow());
      timer = setTimeout(sync, msUntilNextLandingSkyChange());
    };
    sync();
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const nodes = SECTIONS
      .map((s) => document.getElementById(s.id))
      .filter((el): el is HTMLElement => Boolean(el));
    if (nodes.length === 0) return;

    const ratios = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        if (scrollingRef.current) return;
        for (const entry of entries) {
          ratios.set(entry.target.id, entry.isIntersecting ? entry.intersectionRatio : 0);
        }
        let bestId = 'ads-hero';
        let bestRatio = -1;
        for (const section of SECTIONS) {
          const ratio = ratios.get(section.id) ?? 0;
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestId = section.id;
          }
        }
        setActiveSection(bestId);
      },
      { root: null, threshold: [0.2, 0.35, 0.5, 0.65], rootMargin: '-12% 0px -28% 0px' },
    );

    for (const node of nodes) observer.observe(node);
    return () => observer.disconnect();
  }, []);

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

  function goFeature(nextIndex: number, dir: SlideDir) {
    if (nextIndex === featureIndex) return;
    setSlideDir(dir);
    setFeatureIndex(nextIndex);
    setSlideKey((k) => k + 1);
  }

  function shiftFeature(delta: number) {
    const next = (featureIndex + delta + FEATURES.length) % FEATURES.length;
    goFeature(next, delta >= 0 ? 'next' : 'prev');
  }

  async function goToSection(id: string) {
    setActiveSection(id);
    scrollingRef.current = true;
    await smoothScrollToId(id);
    scrollingRef.current = false;
  }

  return (
    <div
      className={`ads-root ads-landing him-landing${cinemaDone ? ' is-after-cinema' : ' is-cinema-intro'}`}
      data-testid="ads-landing"
      aria-busy={cinemaDone ? undefined : true}
    >
      <LandingAirportScene sky={sky} onIntroDone={() => setCinemaDone(true)} />

      <nav className="him-landing-rail" aria-label={t('landing.railLabel')} aria-hidden={cinemaDone ? undefined : true}>
        <div className="him-landing-rail-track" aria-hidden="true" />
        {SECTIONS.map((section) => {
          const isActive = activeSection === section.id;
          return (
            <button
              key={section.id}
              type="button"
              className={`him-landing-rail-item${isActive ? ' is-active' : ''}`}
              aria-current={isActive ? 'true' : undefined}
              aria-label={`${section.index} — ${t(section.labelKey)}`}
              title={t(section.labelKey)}
              onClick={() => void goToSection(section.id)}
            >
              <span className="him-landing-rail-index">{section.index}</span>
              <span className="him-landing-rail-label">{t(section.labelKey)}</span>
            </button>
          );
        })}
      </nav>

      <header className="him-landing-bar">
        <div className="him-landing-bar-inner">
          <a href="#ads-hero" className="him-landing-mark" onClick={(e) => { e.preventDefault(); void goToSection('ads-hero'); }}>
            <AdsLogo />
          </a>
          <nav className="him-landing-nav" aria-label={t('landing.navLabel')}>
            <button type="button" className="him-landing-nav-link" onClick={() => void goToSection('ads-features')}>
              {t('landing.nav.features')}
            </button>
            <button type="button" className="him-landing-nav-link" onClick={() => void goToSection('ads-contact')}>
              {t('landing.nav.contact')}
            </button>
            <LanguageSwitcher />
            <button type="button" className="ads-icon-btn him-landing-icon-btn him-landing-glass-chip" onClick={() => setTheme(nextTheme(theme))}
              aria-label={`${t('looks.appearance')}: ${t(`looks.${theme}`)}`} title={t(`looks.${theme}`)}>
              <ThemeIcon theme={theme} className="h-4 w-4" />
            </button>
            <button type="button" className="him-landing-nav-cta" onClick={signIn} disabled={busy}>
              {t('landing.signIn')}
            </button>
          </nav>
        </div>
      </header>

      <main className="him-landing-main">
        <section
          id="ads-hero"
          className={`him-landing-panel him-landing-hero${activeSection === 'ads-hero' ? ' is-current' : ''}`}
          aria-labelledby="ads-hero-title"
        >
          <div className="him-landing-reveal">
            <p className="him-landing-kicker">{t('landing.hero.above')}</p>
            <h1 id="ads-hero-title" className="him-landing-hero-title">
              <span className="him-landing-hero-brand">HIMMIH</span>
              <span className="him-landing-hero-product">ADS</span>
            </h1>
            <p className="him-landing-hero-role">{t('landing.hero.below')}</p>
            <p className="him-landing-hero-intro">{t('landing.intro')}</p>
            <div className="him-landing-hero-actions">
              <button type="button" className="ads-btn-primary h-11 px-8 text-base" onClick={signIn} disabled={busy}>
                {t('landing.start')}
              </button>
            </div>
            {error && <p role="alert" className="him-landing-error">{error}</p>}
          </div>
          <button
            type="button"
            className="him-landing-scroll"
            onClick={() => void goToSection('ads-features')}
            aria-label={t('landing.scroll')}
          >
            <span>{t('landing.scroll')}</span>
            <span className="him-landing-scroll-line" aria-hidden="true" />
          </button>
        </section>

        <section
          id="ads-features"
          className={`him-landing-panel him-landing-features${activeSection === 'ads-features' ? ' is-current' : ''}`}
          aria-labelledby="ads-features-title"
        >
          <h2 id="ads-features-title" className="sr-only">{t('landing.featuresTitle')}</h2>
          <div
            className={`him-landing-reveal him-landing-gallery-stage${activeSection === 'ads-features' ? ' is-live' : ''}`}
            role="group"
            aria-roledescription="carousel"
            aria-label={t('landing.featuresTitle')}
          >
            <div key={`gallery-${slideKey}`} className={`him-landing-gallery him-landing-slide-${slideDir}`}>
              <button
                type="button"
                className="him-landing-gallery-side him-landing-gallery-prev"
                onClick={() => shiftFeature(-1)}
                aria-label={t('landing.gallery.prev')}
              >
                <FeaturePreview feature={prevFeature} muted />
              </button>

              <article className="him-landing-gallery-focus">
                <div className="him-landing-preview">
                  <div className="him-landing-preview-chrome" aria-hidden="true">
                    <span /><span /><span />
                  </div>
                  <div className="him-landing-preview-body">
                    <ActiveIcon className="him-landing-preview-icon" aria-hidden="true" />
                    <p className="him-landing-preview-label">{t(`landing.feature.${active.key}.title`)}</p>
                  </div>
                </div>
                <h3 className="him-landing-gallery-title">{t(`landing.feature.${active.key}.title`)}</h3>
                <p className="him-landing-gallery-body">{t(`landing.feature.${active.key}.body`)}</p>
                <button type="button" className="him-landing-soft-btn" onClick={signIn} disabled={busy}>
                  {t('landing.viewFeature')}
                </button>
              </article>

              <button
                type="button"
                className="him-landing-gallery-side him-landing-gallery-next"
                onClick={() => shiftFeature(1)}
                aria-label={t('landing.gallery.next')}
              >
                <FeaturePreview feature={nextFeature} muted />
              </button>
            </div>
          </div>
          <div className="him-landing-dots" role="tablist" aria-label={t('landing.featuresTitle')}>
            {FEATURES.map((f, i) => (
              <button
                key={f.key}
                type="button"
                role="tab"
                aria-selected={i === featureIndex}
                className={`him-landing-dot${i === featureIndex ? ' is-active' : ''}`}
                onClick={() => goFeature(i, i > featureIndex ? 'next' : 'prev')}
                aria-label={t(`landing.feature.${f.key}.title`)}
              />
            ))}
          </div>
        </section>

        <section
          id="ads-contact"
          className={`him-landing-panel him-landing-contact${activeSection === 'ads-contact' ? ' is-current' : ''}`}
          aria-labelledby="ads-contact-title"
        >
          <div className="him-landing-reveal him-landing-contact-grid">
            <div className="him-landing-contact-copy">
              <h2 id="ads-contact-title" className="him-landing-contact-heading">{t('landing.contact.title')}</h2>
              <p className="him-landing-contact-lead">{t('landing.contact.lead')}</p>
              <dl className="him-landing-contact-list">
                {PRINCIPLES.map(({ icon: Icon, key }) => (
                  <div key={key} className="him-landing-contact-row">
                    <dt>
                      <Icon className="h-4 w-4 shrink-0 text-ads-accent-text" aria-hidden="true" />
                      <span>{t(`landing.principle.${key}.title`)}</span>
                    </dt>
                    <dd>{t(`landing.principle.${key}.body`)}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="him-landing-form-card">
              <h3 className="him-landing-form-title">{t('landing.contact.formTitle')}</h3>
              <p className="him-landing-form-note">{t('landing.signInNote')}</p>
              <ul className="him-landing-form-lines" aria-hidden="true">
                <li><span>{t('landing.contact.lineAccount')}</span></li>
                <li><span>{t('landing.contact.lineCampaign')}</span></li>
                <li><span>{t('landing.contact.lineBudget')}</span></li>
              </ul>
              {error && <p role="alert" className="him-landing-error">{error}</p>}
              <button type="button" className="him-landing-send" onClick={signIn} disabled={busy}>
                {t('landing.contact.send')}
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="him-landing-footer">
        <div className="him-landing-footer-inner">
          <span>© HIMMIH TRIP</span>
          <button type="button" onClick={() => navigateToTrustedOrigin(`${socialOrigin()}/terms`)}>{t('landing.terms')}</button>
          <button type="button" onClick={() => navigateToTrustedOrigin(`${socialOrigin()}/privacy`)}>{t('landing.privacy')}</button>
          <button type="button" onClick={() => navigateToTrustedOrigin(`${socialOrigin()}/`)}>immitrip.com</button>
        </div>
      </footer>
    </div>
  );
}

function FeaturePreview({
  feature,
  muted = false,
}: {
  feature: (typeof FEATURES)[number];
  muted?: boolean;
}) {
  const { t } = useAdsT();
  const Icon = feature.icon;
  return (
    <div className={`him-landing-preview him-landing-preview-side${muted ? ' is-muted' : ''}`}>
      <div className="him-landing-preview-chrome" aria-hidden="true">
        <span /><span /><span />
      </div>
      <div className="him-landing-preview-body">
        <Icon className="him-landing-preview-icon" aria-hidden="true" />
        <p className="him-landing-preview-label">{t(`landing.feature.${feature.key}.title`)}</p>
      </div>
    </div>
  );
}
