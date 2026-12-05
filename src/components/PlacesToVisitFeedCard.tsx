import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bookmark } from 'lucide-react';
import { motion } from 'motion/react';
import { motionSprings } from '../lib/motion';
import { usePlatformReducedMotion } from './ui/PlatformMotion';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { countryTurismoPath } from '../lib/countryPaths';
import { flagEmoji } from '../lib/countryGuide';
import { countryByCode, geoLanguage } from '../lib/geo/countries';
import { CountryFlag } from './ui/CountryFlag';
import { formatCount } from '../lib/formatCount';
import { placeMapHref } from '../lib/placeMapHref';
import { openSafeExternalUrl } from '../lib/openSafeExternalUrl';
import {
  markPlacesToVisitFeedSeen,
  type PlacesToVisitCountry,
} from '../lib/placesToVisitFeed';
import { placeFeedCoverSrc, placeFeedMapsStaticSrc } from '../lib/placeFeedCover';
import { mediaSrc } from '../lib/platform';
import { markSuggestionRailShown } from '../lib/suggestionRailFocus';
import './placesToVisitFeed.css';

const SKIP_KEY = (viewerId: string) => `places-for-you-skip:${viewerId}`;

function readIdSet(key: string): Set<string> {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is string => typeof id === 'string'));
  } catch {
    return new Set();
  }
}

function writeIdSet(key: string, ids: Set<string>): void {
  try {
    sessionStorage.setItem(key, JSON.stringify([...ids]));
  } catch {
    /* Storage is optional. */
  }
}

function reasonTagKey(reason: string): string {
  switch (reason) {
    case 'in_destination':
      return 'placesToVisitTagDestination';
    case 'mutual_companions':
      return 'placesToVisitTagCompanions';
    case 'shared_community':
      return 'placesToVisitTagCommunity';
    case 'popular':
      return 'placesToVisitTagPopular';
    default:
      return 'placesToVisitTagLesserKnown';
  }
}

function coverForCountry(country: PlacesToVisitCountry): string {
  const first = country.places[0];
  const maps = placeFeedMapsStaticSrc({
    lat: first?.lat ?? null,
    lon: first?.lon ?? null,
  });
  if (maps) return maps;
  return placeFeedCoverSrc(`${country.countryCode}:${first?.placeNameNorm ?? country.id}`);
}

/** Overlapping visitor faces on the photo — companions / peers who checked in. */
function ProofStack({
  urls,
  failed,
  onFail,
  priority,
  overflow = 0,
}: {
  urls: string[];
  failed: ReadonlySet<string>;
  onFail: (url: string) => void;
  priority?: boolean;
  overflow?: number;
}) {
  const faces = urls.filter((url) => !failed.has(url));
  if (faces.length === 0) return null;
  return (
    <span className="places-for-you-proof-faces" aria-hidden>
      {faces.map((url, index) => (
        <img
          key={url}
          src={mediaSrc(url)}
          alt=""
          loading={priority && index === 0 ? 'eager' : 'lazy'}
          decoding="async"
          referrerPolicy="no-referrer"
          className="places-for-you-proof-face"
          onError={() => onFail(url)}
        />
      ))}
      {overflow > 0 && (
        <span className="places-for-you-proof-more">
          +{overflow > 99 ? 99 : overflow}
        </span>
      )}
    </span>
  );
}

/**
 * Home Feed Visitas rail — "Para si": full-bleed photo cards, neighbours peek,
 * covers load only once a slide is near the centre (swipe processes the rest).
 * Social-proof faces stay on the photo beside the place.
 */
export function PlacesToVisitFeedCard({
  countries,
  /** @deprecated Prefer `countries` — kept for older call sites during the cutover. */
  country,
  className,
  priority = false,
  viewerId,
}: {
  countries?: readonly PlacesToVisitCountry[];
  country?: PlacesToVisitCountry;
  className?: string;
  priority?: boolean;
  viewerId?: string;
}) {
  const reduceMotion = usePlatformReducedMotion();
  const { t, language } = useLanguage();
  const lang = geoLanguage(language);
  const navigate = useNavigate();
  const railRef = useRef<HTMLDivElement | null>(null);
  const seed = countries && countries.length > 0
    ? countries
    : (country ? [country] : []);
  const [skipped, setSkipped] = useState<Set<string>>(() => (
    viewerId ? readIdSet(SKIP_KEY(viewerId)) : new Set()
  ));
  const visible = seed.filter((row) => !skipped.has(row.id));
  const [activated, setActivated] = useState<Set<string>>(() => {
    const first = visible[0]?.id;
    return first ? new Set([first]) : new Set();
  });
  const [failedAvatars, setFailedAvatars] = useState<Set<string>>(() => new Set());
  const reported = useRef(false);

  const markAvatarFailed = (url: string) => {
    setFailedAvatars((current) => {
      if (current.has(url)) return current;
      const next = new Set(current);
      next.add(url);
      return next;
    });
  };

  useEffect(() => {
    if (!viewerId) return;
    setSkipped(readIdSet(SKIP_KEY(viewerId)));
  }, [viewerId]);

  useEffect(() => {
    const first = visible[0]?.id;
    if (!first) return;
    setActivated((current) => {
      if (current.has(first)) return current;
      const next = new Set(current);
      next.add(first);
      return next;
    });
  }, [visible]);

  const markSeenOnce = () => {
    if (!viewerId || reported.current) return;
    reported.current = true;
    markPlacesToVisitFeedSeen(viewerId);
    markSuggestionRailShown(viewerId, 'places');
  };

  const activateNearCentre = () => {
    const rail = railRef.current;
    if (!rail) return;
    const mid = rail.scrollLeft + rail.clientWidth / 2;
    const cards = rail.querySelectorAll<HTMLElement>('[data-places-card]');
    setActivated((current) => {
      const next = new Set(current);
      let changed = false;
      cards.forEach((node) => {
        const id = node.dataset.placesCard;
        if (!id) return;
        const centre = node.offsetLeft + node.offsetWidth / 2;
        if (Math.abs(centre - mid) <= node.offsetWidth * 0.85 && !next.has(id)) {
          next.add(id);
          changed = true;
        }
      });
      return changed ? next : current;
    });
    if (rail.scrollLeft > 8) markSeenOnce();
  };

  const dismissCountry = (id: string) => {
    setSkipped((current) => {
      const next = new Set(current);
      next.add(id);
      if (viewerId) writeIdSet(SKIP_KEY(viewerId), next);
      return next;
    });
    markSeenOnce();
  };

  if (visible.length === 0) return null;

  return (
    <motion.div
      data-motion-reveal="managed"
      layout={reduceMotion ? false : 'position'}
      initial={reduceMotion || priority ? false : { opacity: 0, y: 22, scale: 0.985 }}
      animate={reduceMotion || priority ? { opacity: 1, y: 0, scale: 1 } : undefined}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 0.14 }}
      transition={reduceMotion ? { duration: 0 } : motionSprings.card}
      className={cn('places-for-you mb-4 w-full min-w-0', className)}
    >
      <h2 className="places-for-you-title">
        {t('placesToVisitForYou') || 'Para si'}
      </h2>

      <div
        ref={railRef}
        className="places-for-you-rail"
        onScroll={activateNearCentre}
      >
        {visible.map((row, index) => {
          const known = countryByCode(row.countryCode);
          const countryTitle = known?.names[lang] || row.countryName || row.countryCode;
          const tagKey = reasonTagKey(row.reason);
          const tagDefault = tagKey === 'placesToVisitTagLesserKnown'
            ? 'Pouco conhecidos'
            : 'Sugestão';
          const placesLabel = row.placeTotal === 1
            ? (t('visitsPlacesCountOne') || '1 local')
            : (t('visitsPlacesCount') || '{n} locais')
              .replace('{n}', formatCount(row.placeTotal, language));
          const ready = activated.has(row.id) || (priority && index === 0);
          const cover = ready ? coverForCountry(row) : null;
          const firstPlace = row.places[0];
          const placeTitle = firstPlace?.placeName?.trim() || '';
          const proofUrls = firstPlace?.proofAvatars ?? [];
          const proofFaces = proofUrls.filter((url) => !failedAvatars.has(url));
          const proofOverflow = firstPlace
            ? Math.max(0, firstPlace.proofCount - proofFaces.length)
            : 0;
          const peopleLabel = proofFaces.length > 0
            ? (proofOverflow > 0 || firstPlace.proofCount > 1
              ? (t('placesToVisitPeopleMany') || 'Pessoas que visitaram')
              : (t('placesToVisitPeopleOne') || 'Pessoa que visitou'))
            : '';
          const mapHref = firstPlace
            ? placeMapHref({
              placeName: firstPlace.placeName,
              countryName: countryTitle,
              lat: firstPlace.lat,
              lon: firstPlace.lon,
            })
            : null;
          return (
            <article
              key={row.id}
              data-places-card={row.id}
              className="places-for-you-card"
            >
              {cover ? (
                <img
                  src={mediaSrc(cover)}
                  alt=""
                  className="places-for-you-media"
                  loading={index === 0 && priority ? 'eager' : 'lazy'}
                  decoding="async"
                  referrerPolicy="no-referrer"
                  draggable={false}
                />
              ) : (
                <div className="places-for-you-media-fallback" aria-hidden />
              )}
              <div className="places-for-you-scrim" aria-hidden />

              <span className="places-for-you-flag">
                <CountryFlag
                  code={row.countryCode}
                  emoji={flagEmoji(row.countryCode)}
                  size="avatarXs"
                />
              </span>

              <div className="places-for-you-body">
                <button
                  type="button"
                  className="places-for-you-copy"
                  onClick={() => {
                    markSeenOnce();
                    if (mapHref) openSafeExternalUrl(mapHref);
                    else navigate(countryTurismoPath(row.countryCode));
                  }}
                  aria-label={placeTitle ? `${placeTitle}, ${countryTitle}` : countryTitle}
                >
                  <span className="places-for-you-tag">
                    {t(tagKey) || tagDefault}
                  </span>
                  <p className="places-for-you-name !text-white">{countryTitle}</p>
                  {placeTitle ? (
                    <p className="places-for-you-place">{placeTitle}</p>
                  ) : null}
                  <p className="places-for-you-count">{placesLabel}</p>
                  {proofFaces.length > 0 && (
                    <div className="places-for-you-proof">
                      <ProofStack
                        urls={proofUrls}
                        failed={failedAvatars}
                        onFail={markAvatarFailed}
                        priority={priority && index === 0}
                        overflow={proofOverflow}
                      />
                      {peopleLabel ? (
                        <p className="places-for-you-proof-label">{peopleLabel}</p>
                      ) : null}
                    </div>
                  )}
                </button>

                <button
                  type="button"
                  className="places-for-you-save"
                  aria-label={t('placesToVisitDismiss') || 'Ver outros locais'}
                  title={t('placesToVisitDismiss') || 'Ver outros locais'}
                  onClick={(event) => {
                    event.stopPropagation();
                    dismissCountry(row.id);
                  }}
                >
                  <Bookmark size={18} aria-hidden />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </motion.div>
  );
}
