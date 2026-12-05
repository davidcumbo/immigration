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
import { CONTINENT_LABEL, flagEmoji } from '../lib/countryGuide';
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

function ProofStack({
  urls,
  failed,
  onFail,
  priority,
  ringClass = 'ring-background',
}: {
  urls: string[];
  failed?: string;
  onFail: (url: string) => void;
  priority?: boolean;
  ringClass?: string;
}) {
  const faces = urls.filter((url) => url !== failed);
  if (faces.length === 0) return null;
  return (
    <span className="flex items-center shrink-0" aria-hidden>
      {faces.map((url, index) => (
        <img
          key={url}
          src={mediaSrc(url)}
          alt=""
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          referrerPolicy="no-referrer"
          className={cn(
            'h-7 w-7 rounded-full object-cover ring-2',
            ringClass,
            index > 0 && '-ml-2',
          )}
          onError={() => onFail(url)}
        />
      ))}
    </span>
  );
}

/**
 * Home Feed Visitas country card — mock layout: section title, viral eyebrow,
 * large country, nested places with green pin + network visit counts + faces.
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
  const title = known?.names[lang] || country.countryName || country.countryCode;
  const continentKey = known?.continent ? CONTINENT_LABEL[known.continent] : null;
  const continentLabel = continentKey ? (t(continentKey) || continentKey) : '';
  const visitTotal = Math.max(
    country.placeTotal,
    country.places.reduce((sum, place) => sum + place.visitCount, 0),
  );
  const countryFaces = (() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const place of country.places) {
      for (const url of place.proofAvatars) {
        if (seen.has(url)) continue;
        seen.add(url);
        out.push(url);
        if (out.length >= 3) return out;
      }
    }
    return out;
  })();
  const [failedAvatar, setFailedAvatar] = useState<string>();

  useEffect(() => {
    if (!viewerId) return;
    markPlacesToVisitFeedSeen(viewerId);
    markSuggestionRailShown(viewerId, 'places');
  }, [viewerId, country.id]);

  const visitsLabel = visitTotal === 1
    ? (t('placesToVisitVisitsOne') || '1 visita')
    : (t('placesToVisitVisitsMany') || '{n} visitas').replace('{n}', formatCount(visitTotal, language));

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
        <Link
          to={countryTurismoPath(country.countryCode)}
          className="block px-4 pt-4 pb-3 hover:bg-surface-2/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset"
        >
          <div className="flex items-start justify-between gap-3">
            <p className="text-[length:calc(11px*var(--a11y-text,1))] font-extrabold uppercase tracking-wide text-[color:var(--color-validated)]">
              {(t('placesToVisitViralEyebrow') || 'Mais viral · {n} visitas')
                .replace('{n}', formatCount(visitTotal, language))}
            </p>
            <ProofStack
              urls={countryFaces}
              failed={failedAvatar}
              onFail={setFailedAvatar}
              priority={priority}
              ringClass="ring-[var(--color-surface)]"
            />
          </div>
          <p className="mt-3 text-[length:calc(13px*var(--a11y-text,1))] font-medium text-muted-foreground">
            {t('placesToVisitInLabel') || 'Locais para visitar em'}
          </p>
          <p className="mt-1 flex items-center gap-2 min-w-0">
            <CountryFlag
              code={country.countryCode}
              emoji={flagEmoji(country.countryCode)}
              size="sm"
            />
            <span className="truncate text-[length:calc(22px*var(--a11y-text,1))] font-extrabold leading-tight text-foreground">
              {title}
            </span>
          </p>
          <p className="mt-1 text-[length:calc(12px*var(--a11y-text,1))] text-muted-foreground">
            {continentLabel
              ? (t('placesToVisitContinentViral') || 'Mais viral no continente · {visits}')
                .replace('{visits}', visitsLabel)
              : visitsLabel}
          </p>
        </Link>

        <ul className="border-t border-border divide-y divide-border">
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
              countryName: title,
              lat: place.lat,
              lon: place.lon,
            });
            const safeMapHref = mapHref ? safeExternalHref(mapHref) : undefined;
            return (
              <li key={place.placeNameNorm} className="px-4 py-3 flex items-center gap-3">
                <MapPin size={18} className="shrink-0 text-[color:var(--color-validated)]" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-[length:calc(15px*var(--a11y-text,1))] font-bold text-foreground truncate">
                    {place.placeName}
                  </p>
                  {placeVisits && (
                    <p className="text-[length:calc(12px*var(--a11y-text,1))] text-muted-foreground truncate">
                      {placeVisits}
                    </p>
                  )}
                  {safeMapHref && (
                    <a
                      href={safeMapHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1.5 inline-flex items-center gap-1 text-[length:calc(12px*var(--a11y-text,1))] font-bold text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-sm"
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        openSafeExternalUrl(safeMapHref);
                      }}
                    >
                      <ExternalLink size={12} aria-hidden />
                      {t('placesToVisitOpenMap') || 'Ver no Google Maps'}
                    </a>
                  )}
                </div>
                <ProofStack
                  urls={place.proofAvatars}
                  failed={failedAvatar}
                  onFail={setFailedAvatar}
                  priority={priority}
                  ringClass="ring-[var(--color-surface)]"
                />
              </li>
            );
          })}
        </ul>
      </section>
    </motion.div>
  );
}
