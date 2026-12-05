import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, MapPin, Sparkles } from 'lucide-react';
import { motion } from 'motion/react';
import { motionSprings } from '../lib/motion';
import { usePlatformReducedMotion } from './ui/PlatformMotion';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { mediaSrc } from '../lib/platform';
import { countryTurismoPath } from '../lib/countryPaths';
import { flagEmoji } from '../lib/countryGuide';
import { countryByCode, geoLanguage } from '../lib/geo/countries';
import { CountryFlag } from './ui/CountryFlag';
import { formatCount } from '../lib/formatCount';
import { placeMapHref } from '../lib/placeMapHref';
import { openSafeExternalUrl } from '../lib/openSafeExternalUrl';
import { safeExternalHref } from '../lib/safeUrl';
import {
  markPlacesToVisitFeedSeen,
  type PlacesToVisitCountry,
} from '../lib/placesToVisitFeed';
import { markSuggestionRailShown } from '../lib/suggestionRailFocus';

/** Overlapping visitor faces — companions first from the Worker, then peers. */
function ProofStack({
  urls,
  failed,
  onFail,
  priority,
  overflow = 0,
}: {
  urls: string[];
  failed?: string;
  onFail: (url: string) => void;
  priority?: boolean;
  overflow?: number;
}) {
  const faces = urls.filter((url) => url !== failed);
  if (faces.length === 0) return null;
  return (
    <span className="flex items-center" aria-hidden>
      {faces.map((url, index) => (
        <img
          key={url}
          src={mediaSrc(url)}
          alt=""
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          referrerPolicy="no-referrer"
          className={cn(
            'h-9 w-9 rounded-full object-cover ring-2 ring-[var(--color-surface)]',
            index > 0 && '-ml-2.5',
          )}
          onError={() => onFail(url)}
        />
      ))}
      {overflow > 0 && (
        <span
          className={cn(
            'grid h-9 w-9 place-items-center rounded-full bg-surface-2 text-[length:calc(11px*var(--a11y-text,1))] font-extrabold text-foreground ring-2 ring-[var(--color-surface)]',
            faces.length > 0 && '-ml-2.5',
          )}
        >
          +{overflow > 99 ? 99 : overflow}
        </span>
      )}
    </span>
  );
}

/**
 * Home Feed Visitas place card — place in focus; country (circular flag) as
 * the smaller description under it. Social-proof faces fill the lower card
 * space (companions / visitors who checked in there).
 */
export function PlacesToVisitFeedCard({
  country,
  className,
  priority = false,
  viewerId,
}: {
  country: PlacesToVisitCountry;
  className?: string;
  priority?: boolean;
  viewerId?: string;
}) {
  const reduceMotion = usePlatformReducedMotion();
  const { t, language } = useLanguage();
  const lang = geoLanguage(language);
  const known = countryByCode(country.countryCode);
  const countryTitle = known?.names[lang] || country.countryName || country.countryCode;
  const [failedAvatar, setFailedAvatar] = useState<string>();

  useEffect(() => {
    if (!viewerId) return;
    markPlacesToVisitFeedSeen(viewerId);
    markSuggestionRailShown(viewerId, 'places');
  }, [viewerId, country.id]);

  return (
    <motion.div
      data-motion-reveal="managed"
      layout={reduceMotion ? false : 'position'}
      initial={reduceMotion || priority ? false : { opacity: 0, y: 22, scale: 0.985 }}
      animate={reduceMotion || priority ? { opacity: 1, y: 0, scale: 1 } : undefined}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 0.14 }}
      transition={reduceMotion ? { duration: 0 } : motionSprings.card}
      className={cn('mb-4 w-full min-w-0', className)}
    >
      <header className="px-1 mb-3">
        <p className="flex items-center gap-2 text-[length:calc(16px*var(--a11y-text,1))] font-extrabold text-foreground">
          <Sparkles size={18} className="shrink-0 text-[color:var(--color-validated)]" aria-hidden />
          {t('placesToVisitSection') || 'Locais para visitar'}
        </p>
      </header>

      <section className="ui-card overflow-hidden w-full min-w-0 border border-border">
        <ul className="divide-y divide-border">
          {country.places.map((place) => {
            const placeVisits = place.visitCount > 0
              ? (place.visitCount === 1
                ? (t('placesToVisitNetworkOne') || '1 visita na rede')
                : (t('placesToVisitNetworkMany') || '{n} visitas na rede')
                  .replace('{n}', formatCount(place.visitCount, language)))
              : (place.proofCount > 0
                ? (t('placesToVisitNetworkMany') || '{n} visitas na rede')
                  .replace('{n}', formatCount(place.proofCount, language))
                : '');
            const mapHref = placeMapHref({
              placeName: place.placeName,
              countryName: countryTitle,
              lat: place.lat,
              lon: place.lon,
            });
            const faces = place.proofAvatars.filter((url) => url !== failedAvatar);
            const overflow = Math.max(0, place.proofCount - faces.length);
            const peopleLabel = faces.length > 0
              ? (overflow > 0 || place.proofCount > 1
                ? (t('placesToVisitPeopleMany') || 'Pessoas que visitaram')
                : (t('placesToVisitPeopleOne') || 'Pessoa que visitou'))
              : '';
            return (
              <li key={place.placeNameNorm} className="px-4 py-3">
                <div className="min-w-0">
                  <p className="text-[length:calc(17px*var(--a11y-text,1))] font-extrabold leading-snug text-foreground">
                    {place.placeName}
                  </p>
                  <Link
                    to={countryTurismoPath(country.countryCode)}
                    className="mt-1.5 inline-flex max-w-full items-center gap-2 rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <CountryFlag
                      code={country.countryCode}
                      emoji={flagEmoji(country.countryCode)}
                      size="avatarXs"
                    />
                    <span className="truncate text-[length:calc(13px*var(--a11y-text,1))] font-medium">
                      {countryTitle}
                    </span>
                  </Link>
                  {placeVisits && (
                    <p className="mt-1.5 flex items-center gap-1.5 text-[length:calc(12px*var(--a11y-text,1))] text-muted-foreground">
                      <MapPin size={14} className="shrink-0 text-[color:var(--color-validated)]" aria-hidden />
                      <span className="truncate">{placeVisits}</span>
                    </p>
                  )}
                  {mapHref && (
                    <a
                      href={safeExternalHref(mapHref)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1.5 inline-flex items-center gap-1 text-[length:calc(12px*var(--a11y-text,1))] font-bold text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-sm"
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        openSafeExternalUrl(mapHref);
                      }}
                    >
                      <ExternalLink size={12} aria-hidden />
                      {t('placesToVisitOpenMap') || 'Ver no Google Maps'}
                    </a>
                  )}
                  {faces.length > 0 && (
                    <div className="mt-3 flex items-center gap-3">
                      <ProofStack
                        urls={place.proofAvatars}
                        failed={failedAvatar}
                        onFail={setFailedAvatar}
                        priority={priority}
                        overflow={overflow}
                      />
                      {peopleLabel && (
                        <p className="min-w-0 truncate text-[length:calc(12px*var(--a11y-text,1))] text-muted-foreground">
                          {peopleLabel}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </motion.div>
  );
}
