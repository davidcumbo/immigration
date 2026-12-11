import { useLayoutEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Heart, Luggage, MapPin, Plane, Star } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { dismissMarketingLcp, marketingLcpShellPresent, removeMarketingLcp } from '../lib/dismissMarketingLcp';
import { mediaSrc } from '../lib/platform';
import { LanguageSymbolMenu } from './LanguageSymbolMenu';
import './publicLanding.css';

import himmihIcon from '../assets/images/himmih-icon-hd.png';

/**
 * What a signed-out visitor sees at `/` — the join screen, measured from the owner's reference
 * (2026-10-06), with city photographs instead of people: three story cards fanned out
 * (Paris in front — owner's call — New York and Lisbon behind), the reference's four stickers at its positions
 * (bubble, heart, badge, story ring — the platform's colours, no gradients, no red), and in the
 * free corners emigration and travel: two embassy visa stamps ("VISTO APROVADO!", "AUTORIZADO"),
 * a boarding pass and a luggage tag. Then the title, one line, "Get started" (→ create account),
 * "I already have an account" (→ sign in), and the brand mark at the foot.
 *
 * Static: no query runs here (see publicFeedGuard.test.ts). Hero bytes live under
 * `public/landing/` (AVIF + WebP, width-capped) so index.html can preload Paris for LCP
 * without waiting on the Vite hashed asset graph. Layout / copy / spacing unchanged.
 */
const PARIS_AVIF = '/landing/city-paris.avif';
const PARIS_WEBP = '/landing/city-paris.webp';
const NY_AVIF = '/landing/city-nova-iorque.avif';
const NY_WEBP = '/landing/city-nova-iorque.webp';
const LISBOA_AVIF = '/landing/city-lisboa.avif';
const LISBOA_WEBP = '/landing/city-lisboa.webp';
const LUANDA_AVIF = '/landing/city-luanda.avif';
const LUANDA_WEBP = '/landing/city-luanda.webp';

export function PublicLanding() {
  const { t } = useLanguage();
  // While the static LCP shell still holds the hero photos, skip duplicate <img>
  // downloads in React (same crop/size — design unchanged).
  const [shellPhotos, setShellPhotos] = useState(() => marketingLcpShellPresent());

  useLayoutEffect(() => {
    dismissMarketingLcp();
    setShellPhotos(marketingLcpShellPresent());
    return () => { removeMarketingLcp(); };
  }, []);

  return (
    <div className={shellPhotos ? 'landing landing--lcp-shell' : 'landing'}>
      <div className="landing-top">
        <LanguageSymbolMenu />
      </div>

      <div className="landing-body">
        <div
          className={shellPhotos ? 'landing-collage landing-collage--lcp-shell' : 'landing-collage'}
          aria-hidden="true"
        >
          <figure className="landing-card landing-card--left">
            {!shellPhotos ? (
              <picture>
                <source srcSet={mediaSrc(NY_AVIF)} type="image/avif" />
                <img src={mediaSrc(NY_WEBP)} alt="" width={420} height={746} decoding="async" />
              </picture>
            ) : null}
          </figure>
          <figure className="landing-card landing-card--right">
            {!shellPhotos ? (
              <picture>
                <source srcSet={mediaSrc(LISBOA_AVIF)} type="image/avif" />
                <img src={mediaSrc(LISBOA_WEBP)} alt="" width={420} height={746} decoding="async" />
              </picture>
            ) : null}
          </figure>
          <figure className="landing-card landing-card--center">
            {!shellPhotos ? (
              <picture>
                <source srcSet={mediaSrc(PARIS_AVIF)} type="image/avif" />
                <img
                  src={mediaSrc(PARIS_WEBP)}
                  alt=""
                  width={540}
                  height={960}
                  fetchPriority="high"
                  decoding="async"
                />
              </picture>
            ) : null}
            <span className="landing-progress"><span /></span>
            <span className="landing-reply" />
            <Heart className="landing-like" strokeWidth={2.2} />
          </figure>

          {/* The reference's four stickers, at its positions, in the platform's colours. */}
          <span className="landing-sticker landing-bubble">
            <Plane strokeWidth={2.4} />
            <MapPin className="landing-blue" fill="currentColor" strokeWidth={1.5} />
            <Heart className="landing-blue" fill="currentColor" strokeWidth={1.5} />
          </span>
          <span className="landing-sticker landing-bubble-tail" />
          <span className="landing-sticker landing-heart">
            <Heart fill="currentColor" strokeWidth={0} />
          </span>
          <span className="landing-sticker landing-badge">
            <Star fill="currentColor" strokeWidth={0} />
            <Check strokeWidth={3} />
          </span>
          <span className="landing-sticker landing-ring">
            <picture>
              <source srcSet={mediaSrc(LUANDA_AVIF)} type="image/avif" />
              <img src={mediaSrc(LUANDA_WEBP)} alt="" width={180} height={180} decoding="async" />
            </picture>
          </span>

          {/* Emigration and travel, in the free corners (owner, 2026-10-06): embassy visa stamps,
              a boarding pass and a luggage tag. */}
          <span className="landing-sticker landing-stamp landing-stamp--visa">
            <span className="landing-stamp-inner">
              <span className="landing-stamp-small">{t('landingStampVisa')}</span>
              <span className="landing-stamp-big">{t('landingStampApproved')}</span>
            </span>
          </span>
          <span className="landing-sticker landing-stamp--round">
            <svg viewBox="0 0 100 100">
              <defs>
                <path id="landing-arc-top" d="M 20,50 A 30,30 0 0 1 80,50" />
                <path id="landing-arc-bottom" d="M 13,50 A 37,37 0 0 0 87,50" />
              </defs>
              <circle cx="50" cy="50" r="48" fill="#ffffff" />
              <circle cx="50" cy="50" r="45" fill="none" stroke="currentColor" strokeWidth="3.5" />
              <circle cx="50" cy="50" r="40" fill="none" stroke="currentColor" strokeWidth="1.2" />
              <text className="landing-stamp-arc">
                <textPath href="#landing-arc-top" startOffset="50%" textAnchor="middle">{t('landingStampAuthorized')}</textPath>
              </text>
              <text className="landing-stamp-arc landing-stamp-arc--small">
                <textPath href="#landing-arc-bottom" startOffset="50%" textAnchor="middle">★ HIMMIH TRIP ★</textPath>
              </text>
              <g transform="translate(39 41) scale(0.92)" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z" />
              </g>
            </svg>
          </span>
          <span className="landing-sticker landing-ticket">
            <span className="landing-ticket-route">
              <b>LIS</b>
              <Plane className="landing-blue" strokeWidth={2.4} />
              <b>JFK</b>
            </span>
            <span className="landing-ticket-label">{t('landingBoardingPass')}</span>
          </span>
          <span className="landing-sticker landing-tag">
            <Luggage strokeWidth={2.2} />
          </span>
        </div>

        <div className="landing-copy">
          <h1>{t('landingJoinTitle')}</h1>
          <p>{t('landingJoinSubtitle')}</p>
        </div>
      </div>

      <div className="landing-actions">
        <Link to="/auth?mode=signup" className="landing-btn landing-btn--primary">
          {t('landingGetStarted')}
        </Link>
        <Link to="/auth" className="landing-btn landing-btn--secondary">
          {t('landingHaveAccount')}
        </Link>

        <div className="landing-brand">
          <img src={himmihIcon} alt="" width={493} height={146} />
          <span>HIMMIH TRIP</span>
        </div>

        <nav className="landing-legal" aria-label={t('authFooterTerms')}>
          <Link to="/about">{t('about')}</Link>
          <Link to="/platform">{t('landingPlatform')}</Link>
          <Link to="/investors">{t('landingInvestors')}</Link>
          <Link to="/terms">{t('terms')}</Link>
          <Link to="/privacy">{t('privacy')}</Link>
          <Link to="/cookies">{t('cookiePolicy')}</Link>
          <Link to="/accessibility">{t('authFooterAccessibility')}</Link>
        </nav>
      </div>
    </div>
  );
}
