import React, { useId } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { FEED_SUGGESTION_INSET_X } from '../lib/feedSideInset';
import { Avatar } from './Avatar';
import { VerifiedBadge } from './VerifiedBadge';

export interface SuggestedSpecialist {
  id: string;
  owner_id: string;
  business_name: string | null;
  categories: string[] | null;
  logo_url: string | null;
  is_verified: boolean | null;
}

/**
 * Phone Home strip for recommended specialists — the desktop sidebar rail is
 * `hidden lg:flex`, so without this the owner never sees specialists on mobile.
 */
export function SpecialistsSuggestions({
  specialists,
  priority = false,
}: {
  specialists: readonly SuggestedSpecialist[];
  priority?: boolean;
}) {
  const { t, translateValue } = useLanguage();
  const navigate = useNavigate();
  const titleId = useId();
  if (specialists.length === 0) return null;
  return (
    <section aria-labelledby={titleId} className="min-w-0 overflow-hidden rounded-xl bg-background py-3 text-foreground">
      <div className={`mb-2 flex items-center justify-between gap-3 ${FEED_SUGGESTION_INSET_X}`}>
        <h2 id={titleId} className="text-base font-bold">{t('recommendedSpecialists')}</h2>
        <Link to="/specialists" className="shrink-0 text-sm font-bold text-accent hover:text-accent-hover">
          {t('viewAllPlural')}
        </Link>
      </div>
      <ul className={`suggestion-rail flex snap-x snap-mandatory gap-2.5 overflow-x-auto overscroll-x-contain ${FEED_SUGGESTION_INSET_X} pb-1 sm:gap-3`}>
        {specialists.map((spec, index) => (
          <li
            key={spec.id}
            className="w-[9.5rem] shrink-0 snap-start"
          >
            <button
              type="button"
              onClick={() => navigate(`/profile/${spec.owner_id}`)}
              className="flex h-full w-full flex-col items-center gap-2 rounded-2xl border border-border bg-surface-2 px-3 py-3 text-center"
            >
              <div className="h-14 w-14 overflow-hidden rounded-full border border-border/50 bg-background">
                <Avatar
                  src={spec.logo_url}
                  className="h-full w-full"
                  priority={priority && index < 3}
                />
              </div>
              <p className="line-clamp-2 w-full text-sm font-bold leading-snug text-foreground">
                <span className="inline-flex max-w-full items-center justify-center gap-1">
                  <span className="truncate">{spec.business_name || t('specialist') || 'Especialista'}</span>
                  {spec.is_verified ? (
                    <VerifiedBadge size={14} label={t('verified') || 'Verificado'} />
                  ) : null}
                </span>
              </p>
              <p className="line-clamp-2 w-full text-xs font-semibold text-muted-foreground">
                {spec.categories?.[0] ? translateValue(spec.categories[0]) : (t('specialist') || 'Especialista')}
              </p>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
