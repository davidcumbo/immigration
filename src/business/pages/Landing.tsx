import { useEffect, useRef, useState } from 'react';
import { BadgeCheck, Briefcase, Building2, Handshake, KeyRound, Lock, Store, Users } from 'lucide-react';
import { BusinessLogo } from '../Brand';
import { useBusinessTheme } from '../theme';
import { nextTheme } from '../../lib/themeModes';
import { ThemeIcon } from '../ThemeIcon';
import { useBusinessT } from '../i18n';
import { LanguageSwitcher } from '../LanguageSwitcher';
import {
  BUSINESS_SSO_STATE_KEY, BUSINESS_SSO_VERIFIER_KEY, navigateToTrustedBusinessOrigin, pkceChallengeFor, randomUrlToken, socialOrigin,
} from '../../lib/businessHandoff';
import {
  LANDING_AIRPORT_DAY, LANDING_AIRPORT_NIGHT, landingSkyNow, msUntilNextLandingSkyChange, type LandingSky,
} from '../landingSky';

const FEATURES = [
  { icon: Building2, key: 'organizations' },
  { icon: Users, key: 'team' },
  { icon: Briefcase, key: 'talent' },
  { icon: Store, key: 'market' },
  { icon: Handshake, key: 'partners' },
] as const;

const PRINCIPLES = [
  { icon: KeyRound, key: 'identity' },
  { icon: BadgeCheck, key: 'verified' },
  { icon: Lock, key: 'private' },
] as const;

const SECTIONS = [
  { id: 'biz-hero', index: '01', labelKey: 'landing.section.hero' as const },
  { id: 'biz-features', index: '02', labelKey: 'landing.section.features' as const },
  { id: 'biz-contact', index: '03', labelKey: 'landing.section.contact' as const },
] as const;

type SlideDir = 'next' | 'prev';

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

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function easeOutQuint(t: number): number {
  return 1 - (1 - t) ** 5;
}

/** Eased window scroll — smoother than native `scrollIntoView({ behavior: 'smooth' })`. */
function smoothScrollToId(id: string, durationMs = 820): Promise<void> {
  const el = document.getElementById(id);
  if (!el) return Promise.resolve();

  const header = document.querySelector('.biz-landing-bar') as HTMLElement | null;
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

/** Signed-out Business host — TURA-style full-bleed sections (hero → features → contact). */
export function Landing() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [featureIndex, setFeatureIndex] = useState(0);
  const [slideDir, setSlideDir] = useState<SlideDir>('next');
  const [slideKey, setSlideKey] = useState(0);
  const [activeSection, setActiveSection] = useState<string>('biz-hero');
  const [sky, setSky] = useState<LandingSky>(() => landingSkyNow());
  const [theme, setTheme] = useBusinessTheme();
  const { t } = useBusinessT();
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
        let bestId = 'biz-hero';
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
      await startBusinessSignIn();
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
    <div className="biz-root biz-landing" data-testid="business-landing">
      <div className={`biz-landing-scene is-${sky}`} aria-hidden="true">
        <img
          className={`biz-landing-scene-img${sky === 'day' ? ' is-shown' : ''}`}
          src={LANDING_AIRPORT_DAY}
          alt=""
          width={1920}
          height={1080}
          decoding="async"
          fetchPriority={sky === 'day' ? 'high' : 'low'}
        />
        <img
          className={`biz-landing-scene-img${sky === 'night' ? ' is-shown' : ''}`}
          src={LANDING_AIRPORT_NIGHT}
          alt=""
          width={1920}
          height={1080}
          decoding="async"
          fetchPriority={sky === 'night' ? 'high' : 'low'}
        />
        <div className="biz-landing-scene-veil" />
      </div>

      <nav className="biz-landing-rail" aria-label={t('landing.railLabel')}>
        <div className="biz-landing-rail-track" aria-hidden="true" />
        {SECTIONS.map((section) => {
          const isActive = activeSection === section.id;
          return (
            <button
              key={section.id}
              type="button"
              className={`biz-landing-rail-item${isActive ? ' is-active' : ''}`}
              aria-current={isActive ? 'true' : undefined}
              aria-label={`${section.index} — ${t(section.labelKey)}`}
              title={t(section.labelKey)}
              onClick={() => void goToSection(section.id)}
            >
              <span className="biz-landing-rail-index">{section.index}</span>
              <span className="biz-landing-rail-label">{t(section.labelKey)}</span>
            </button>
          );
        })}
      </nav>

      <header className="biz-landing-bar">
        <div className="biz-landing-bar-inner">
          <a href="#biz-hero" className="biz-landing-mark" onClick={(e) => { e.preventDefault(); void goToSection('biz-hero'); }}>
            <BusinessLogo />
          </a>
          <nav className="biz-landing-nav" aria-label={t('landing.navLabel')}>
            <button type="button" className="biz-landing-nav-link" onClick={() => void goToSection('biz-features')}>
              {t('landing.nav.features')}
            </button>
            <button type="button" className="biz-landing-nav-link" onClick={() => void goToSection('biz-contact')}>
              {t('landing.nav.contact')}
            </button>
            <LanguageSwitcher />
            <button type="button" className="biz-icon-btn biz-landing-glass-chip" onClick={() => setTheme(nextTheme(theme))}
              aria-label={`${t('shell.appearance')}: ${t(`looks.${theme}`)}`} title={t(`looks.${theme}`)}>
              <ThemeIcon theme={theme} className="h-4 w-4" />
            </button>
            <button type="button" className="biz-landing-nav-cta" onClick={signIn} disabled={busy}>
              {t('landing.signIn')}
            </button>
          </nav>
        </div>
      </header>

      <main className="biz-landing-main">
        <section
          id="biz-hero"
          className={`biz-landing-panel biz-landing-hero${activeSection === 'biz-hero' ? ' is-current' : ''}`}
          aria-labelledby="biz-hero-title"
        >
          <div className="biz-landing-reveal">
            <p className="biz-landing-kicker">{t('landing.hero.above')}</p>
            <h1 id="biz-hero-title" className="biz-landing-hero-title">
              <span className="biz-landing-hero-brand">HIMMIH</span>
              <span className="biz-landing-hero-product">BUSINESS</span>
            </h1>
            <p className="biz-landing-hero-role">{t('landing.hero.below')}</p>
            <p className="biz-landing-hero-intro">{t('landing.intro')}</p>
            <div className="biz-landing-hero-actions">
              <button type="button" className="biz-btn-primary h-11 px-8 text-base" onClick={signIn} disabled={busy}>
                {t('landing.start')}
              </button>
            </div>
            {error && <p role="alert" className="biz-landing-error">{error}</p>}
          </div>
          <button
            type="button"
            className="biz-landing-scroll"
            onClick={() => void goToSection('biz-features')}
            aria-label={t('landing.scroll')}
          >
            <span>{t('landing.scroll')}</span>
            <span className="biz-landing-scroll-line" aria-hidden="true" />
          </button>
        </section>

        <section
          id="biz-features"
          className={`biz-landing-panel biz-landing-features${activeSection === 'biz-features' ? ' is-current' : ''}`}
          aria-labelledby="biz-features-title"
        >
          <h2 id="biz-features-title" className="sr-only">{t('landing.featuresTitle')}</h2>
          <div
            className={`biz-landing-reveal biz-landing-gallery-stage${activeSection === 'biz-features' ? ' is-live' : ''}`}
            role="group"
            aria-roledescription="carousel"
            aria-label={t('landing.featuresTitle')}
          >
            <div key={`gallery-${slideKey}`} className={`biz-landing-gallery biz-landing-slide-${slideDir}`}>
              <button
                type="button"
                className="biz-landing-gallery-side biz-landing-gallery-prev"
                onClick={() => shiftFeature(-1)}
                aria-label={t('landing.gallery.prev')}
              >
                <FeaturePreview feature={prevFeature} muted />
              </button>

              <article className="biz-landing-gallery-focus">
                <div className="biz-landing-preview">
                  <div className="biz-landing-preview-chrome" aria-hidden="true">
                    <span /><span /><span />
                  </div>
                  <div className="biz-landing-preview-body">
                    <ActiveIcon className="biz-landing-preview-icon" aria-hidden="true" />
                    <p className="biz-landing-preview-label">{t(`landing.feature.${active.key}.title`)}</p>
                  </div>
                </div>
                <h3 className="biz-landing-gallery-title">{t(`landing.feature.${active.key}.title`)}</h3>
                <p className="biz-landing-gallery-body">{t(`landing.feature.${active.key}.body`)}</p>
                <button type="button" className="biz-landing-soft-btn" onClick={signIn} disabled={busy}>
                  {t('landing.viewFeature')}
                </button>
              </article>

              <button
                type="button"
                className="biz-landing-gallery-side biz-landing-gallery-next"
                onClick={() => shiftFeature(1)}
                aria-label={t('landing.gallery.next')}
              >
                <FeaturePreview feature={nextFeature} muted />
              </button>
            </div>
          </div>
          <div className="biz-landing-dots" role="tablist" aria-label={t('landing.featuresTitle')}>
            {FEATURES.map((f, i) => (
              <button
                key={f.key}
                type="button"
                role="tab"
                aria-selected={i === featureIndex}
                className={`biz-landing-dot${i === featureIndex ? ' is-active' : ''}`}
                onClick={() => goFeature(i, i > featureIndex ? 'next' : 'prev')}
                aria-label={t(`landing.feature.${f.key}.title`)}
              />
            ))}
          </div>
        </section>

        <section
          id="biz-contact"
          className={`biz-landing-panel biz-landing-contact${activeSection === 'biz-contact' ? ' is-current' : ''}`}
          aria-labelledby="biz-contact-title"
        >
          <div className="biz-landing-reveal biz-landing-contact-grid">
            <div className="biz-landing-contact-copy">
              <h2 id="biz-contact-title" className="biz-landing-contact-heading">{t('landing.contact.title')}</h2>
              <p className="biz-landing-contact-lead">{t('landing.contact.lead')}</p>
              <dl className="biz-landing-contact-list">
                {PRINCIPLES.map(({ icon: Icon, key }) => (
                  <div key={key} className="biz-landing-contact-row">
                    <dt>
                      <Icon className="h-4 w-4 shrink-0 text-biz-accent-text" aria-hidden="true" />
                      <span>{t(`landing.principle.${key}.title`)}</span>
                    </dt>
                    <dd>{t(`landing.principle.${key}.body`)}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="biz-landing-form-card">
              <h3 className="biz-landing-form-title">{t('landing.contact.formTitle')}</h3>
              <p className="biz-landing-form-note">{t('landing.signInNote')}</p>
              <ul className="biz-landing-form-lines" aria-hidden="true">
                <li><span>{t('landing.contact.lineOrg')}</span></li>
                <li><span>{t('landing.contact.lineTeam')}</span></li>
                <li><span>{t('landing.contact.lineWork')}</span></li>
              </ul>
              {error && <p role="alert" className="biz-landing-error">{error}</p>}
              <button type="button" className="biz-landing-send" onClick={signIn} disabled={busy}>
                {t('landing.contact.send')}
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="biz-landing-footer">
        <div className="biz-landing-footer-inner">
          <span>© HIMMIH TRIP</span>
          <button type="button" onClick={() => navigateToTrustedBusinessOrigin(`${socialOrigin()}/terms`)}>{t('landing.terms')}</button>
          <button type="button" onClick={() => navigateToTrustedBusinessOrigin(`${socialOrigin()}/privacy`)}>{t('landing.privacy')}</button>
          <button type="button" onClick={() => navigateToTrustedBusinessOrigin(`${socialOrigin()}/`)}>immitrip.com</button>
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
  const { t } = useBusinessT();
  const Icon = feature.icon;
  return (
    <div className={`biz-landing-preview biz-landing-preview-side${muted ? ' is-muted' : ''}`}>
      <div className="biz-landing-preview-chrome" aria-hidden="true">
        <span /><span /><span />
      </div>
      <div className="biz-landing-preview-body">
        <Icon className="biz-landing-preview-icon" aria-hidden="true" />
        <p className="biz-landing-preview-label">{t(`landing.feature.${feature.key}.title`)}</p>
      </div>
    </div>
  );
}
