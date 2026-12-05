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
import type { ViralExplorer } from '../lib/viralExplorersFeed';

/**
 * Home Feed "Exploradores virais" — ranked Visitas leaderboard (mock layout).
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

  useEffect(() => {
    if (viewerId) markSuggestionRailShown(viewerId, 'places');
  }, [viewerId, people.length]);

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
      <header className="viral-explorers-head px-1 mb-3">
        <p className="flex items-center gap-2 text-[length:calc(16px*var(--a11y-text,1))] font-extrabold text-foreground">
          <Flame size={18} className="shrink-0 text-hashtag" aria-hidden />
          {t('viralExplorersTitle') || 'Exploradores virais'}
        </p>
        <p className="mt-1 text-[length:calc(12px*var(--a11y-text,1))] font-medium leading-snug text-muted-foreground">
          {t('viralExplorersHint') || 'Quem mais visita sobe na plataforma — contas em bom estado, sem restrições nem más avaliações.'}
        </p>
      </header>

      <section className="ui-card overflow-hidden w-full min-w-0 border border-border">
        <ol className="divide-y divide-border">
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
                  <span className="w-5 shrink-0 text-center text-[length:calc(13px*var(--a11y-text,1))] font-bold text-muted-foreground">
                    {index + 1}
                  </span>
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
        </ol>
      </section>
    </motion.div>
  );
}
