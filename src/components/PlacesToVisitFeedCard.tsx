import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MapPin } from 'lucide-react';
import { motion } from 'motion/react';
import { motionSprings } from '../lib/motion';
import { usePlatformReducedMotion } from './ui/PlatformMotion';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { mediaSrc } from '../lib/platform';
import { countryPagePath } from '../lib/countryPaths';
import { countryByCode, geoLanguage } from '../lib/geo/countries';
import { flagEmoji } from '../lib/countryGuide';
import { CountryFlag } from './ui/CountryFlag';
import {
  markPlacesToVisitFeedSeen,
  type PlacesToVisitCountry,
} from '../lib/placesToVisitFeed';
import { recommendationProofText } from '../lib/recommendations/reasons';
import type { RecReasonCode } from '../lib/recommendations/types';
import { markSuggestionRailShown } from '../lib/suggestionRailFocus';

function asRecReason(reason: string): RecReasonCode | undefined {
  const known: RecReasonCode[] = [
    'mutual_companions',
    'shared_community',
    'in_destination',
    'same_destination',
    'discovery',
  ];
  return known.includes(reason as RecReasonCode) ? reason as RecReasonCode : 'discovery';
}

/**
 * One Visitas country card in the Home Feed: title "Locais para visitar em {país}",
 * listed places with companion social-proof avatars. Full column width like topics.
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
  const reason = asRecReason(country.reason);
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
      <section className="ui-card overflow-hidden w-full min-w-0 border border-border">
        <Link
          to={countryPagePath(country.countryCode.toLowerCase())}
          className="flex items-center gap-3 px-4 py-3 border-b border-border hover:bg-surface-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset"
        >
          <CountryFlag
            code={country.countryCode}
            emoji={flagEmoji(country.countryCode)}
            size="sm"
          />
          <div className="min-w-0 flex-1">
            <p className="text-[0.65rem] font-bold uppercase tracking-wide text-muted-foreground">
              {(t('placesToVisitEyebrow') || 'Sugestão').trim()}
            </p>
            <p className="ui-row-title truncate !font-bold text-[length:calc(15px*var(--a11y-text,1))]">
              {(t('placesToVisitTitle') || 'Locais para visitar em {country}')
                .replace('{country}', title)}
            </p>
          </div>
        </Link>

        <ul className="divide-y divide-border">
          {country.places.map((place) => {
            const faces = place.proofAvatars;
            const proofLine = recommendationProofText(reason, place.proofCount, t);
            return (
              <li key={place.placeNameNorm} className="px-4 py-3 flex items-start gap-3">
                <MapPin size={16} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-[length:calc(15px*var(--a11y-text,1))] font-bold text-foreground truncate">
                    {place.placeName}
                  </p>
                  {(faces.length > 0 || proofLine) && (
                    <div className="suggestion-proof mt-1.5 flex items-center gap-2 min-w-0">
                      {faces.length > 0 && (
                        <span className="flex items-center shrink-0" aria-hidden>
                          {faces.filter((url) => url !== failedAvatar).map((url, index) => (
                            <img
                              key={url}
                              src={mediaSrc(url)}
                              alt=""
                              loading={priority ? 'eager' : 'lazy'}
                              decoding="async"
                              referrerPolicy="no-referrer"
                              className={cn(
                                'h-4 w-4 rounded-full object-cover ring-1 ring-background',
                                index > 0 && '-ml-1.5',
                              )}
                              onError={() => setFailedAvatar(url)}
                            />
                          ))}
                        </span>
                      )}
                      {proofLine && (
                        <p className="text-[length:calc(12px*var(--a11y-text,1))] text-muted-foreground truncate">
                          {proofLine}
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
