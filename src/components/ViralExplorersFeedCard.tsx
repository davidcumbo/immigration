import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Flame, Footprints } from 'lucide-react';
import { motion } from 'motion/react';
import { motionSprings } from '../lib/motion';
import { usePlatformReducedMotion } from './ui/PlatformMotion';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { Avatar } from './Avatar';
import { countryByCode, geoLanguage } from '../lib/geo/countries';
import { flagEmoji } from '../lib/countryGuide';
import { formatCount } from '../lib/formatCount';
import { markSuggestionRailShown } from '../lib/suggestionRailFocus';
import { markViralExplorersFeedSeen, type ViralExplorer } from '../lib/viralExplorersFeed';
import { FEED_SIDE_INSET_MX, FEED_SIDE_INSET_X } from '../lib/feedSideInset';

/**
 * Home Feed "Exploradores virais" — Visitas leaderboard (no rank digits, no hint line).
 * Own discovery slot — never glued to a Locais para visitar card.
 */
export function ViralExplorersFeedCard({
  people,
  className,
  priority = false,
  viewerId,
}: {
  people: ViralExplorer[];
  className?: string;
  priority?: boolean;
  viewerId?: string;
}) {
  const reduceMotion = usePlatformReducedMotion();
  const { t, language } = useLanguage();
  const lang = geoLanguage(language);

  const hasPeople = people.length > 0;
  useEffect(() => {
    if (!viewerId || !hasPeople) return;
    markViralExplorersFeedSeen(viewerId);
    markSuggestionRailShown(viewerId, 'explorers');
  }, [viewerId, hasPeople]);

  if (people.length === 0) return null;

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
      <header className={`viral-explorers-head mb-3 ${FEED_SIDE_INSET_X}`}>
        <p className="flex items-center gap-2 text-[length:calc(16px*var(--a11y-text,1))] font-extrabold text-foreground">
          <Flame size={18} className="shrink-0 text-hashtag" aria-hidden />
          {t('viralExplorersTitle') || 'Exploradores virais'}
        </p>
      </header>

      {/* Same lateral inset as PostCard content (lib/feedSideInset.ts). */}
      <section className={`ui-card ${FEED_SIDE_INSET_MX} min-w-0 overflow-hidden border border-border`}>
        <ul className="divide-y divide-border">
          {people.map((person, index) => {
            const known = person.countryCode ? countryByCode(person.countryCode) : null;
            const countryLabel = known?.names[lang]
              || person.countryName
              || person.countryCode
              || '';
            const handle = person.username ? `@${person.username}` : '';
            const meta = [handle, countryLabel
              ? `${person.countryCode ? flagEmoji(person.countryCode) : ''} ${countryLabel}`.trim()
              : '']
              .filter(Boolean)
              .join(' · ');
            return (
              <li key={person.id}>
                <Link
                  to={`/profile/${encodeURIComponent(person.id)}`}
                  className="flex items-center gap-3 px-3 py-3 hover:bg-surface-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset"
                >
                  <Avatar
                    priority={priority && index < 2}
                    src={person.avatarUrl}
                    alt={person.fullName}
                    userId={person.id}
                    className="h-11 w-11 rounded-full"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-[length:calc(15px*var(--a11y-text,1))] font-bold text-foreground">
                        {person.fullName}
                      </span>
                      {index === 0 && (
                        <span className="shrink-0 rounded-md bg-[color:var(--color-hashtag)] px-1.5 py-0.5 text-[length:calc(10px*var(--a11y-text,1))] font-extrabold uppercase tracking-wide text-white">
                          {t('viralExplorersTopBadge') || 'Top viral'}
                        </span>
                      )}
                    </span>
                    {meta && (
                      <span className="mt-0.5 block truncate text-[length:calc(12px*var(--a11y-text,1))] text-muted-foreground">
                        {meta}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="flex items-center justify-end gap-1 text-[length:calc(15px*var(--a11y-text,1))] font-extrabold text-[color:var(--color-validated)]">
                      <Footprints size={14} aria-hidden />
                      {formatCount(person.visitCount, language)}
                    </span>
                    <span className="block text-[length:calc(11px*var(--a11y-text,1))] font-medium text-muted-foreground">
                      {t('viralExplorersVisits') || 'visitas'}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </motion.div>
  );
}
