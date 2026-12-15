import React, { useId, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { useBooking } from '../lib/BookingContext';
import { FEED_SUGGESTION_INSET_X } from '../lib/feedSideInset';
import { safeHref } from '../lib/safeUrl';
import { normalizeUserText } from '../lib/textSecurity';
import type { SuggestedPerson } from '../lib/peopleSuggestions';
import { SuggestedPersonCard } from './PeopleSuggestions';

export interface SuggestedSpecialist {
  id: string;
  owner_id: string;
  business_name: string | null;
  categories: string[] | null;
  logo_url: string | null;
  is_verified: boolean | null;
}

type SpecialistPerson = SuggestedPerson & { businessId: string };

function specialistAsPerson(
  spec: SuggestedSpecialist,
  translateValue: (value: string) => string,
  specialistLabel: string,
): SpecialistPerson | null {
  const ownerId = normalizeUserText(spec.owner_id, 80).trim();
  const businessId = normalizeUserText(spec.id, 80).trim();
  if (!ownerId || !businessId) return null;
  const name = normalizeUserText(spec.business_name ?? '', 120).trim() || specialistLabel;
  const category = spec.categories?.[0]
    ? translateValue(String(spec.categories[0]))
    : specialistLabel;
  return {
    id: ownerId,
    businessId,
    name,
    avatarUrl: safeHref(spec.logo_url, { allowRelative: true }),
    reason: 'discovery',
    proofCount: 0,
    proofAvatars: [],
    reasonLabel: category,
  };
}

/**
 * Phone Home strip for recommended specialists — same suggestion card chrome as
 * PeopleSuggestions (`feedStyle="card"`). Only the tucked band label/action differs:
 * Agendar → BookingModal for that specialist page.
 */
export function SpecialistsSuggestions({
  specialists,
  priority = false,
}: {
  specialists: readonly SuggestedSpecialist[];
  priority?: boolean;
}) {
  const { t, translateValue } = useLanguage();
  const { session } = useAuth();
  const { openBooking } = useBooking();
  const navigate = useNavigate();
  const location = useLocation();
  const titleId = useId();
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const specialistLabel = t('specialist') || 'Especialista';
  const scheduleLabel = t('scheduleBtn') || 'Agendar';
  const people = useMemo(
    () => specialists
      .map((spec) => specialistAsPerson(spec, translateValue, specialistLabel))
      .filter((person): person is SpecialistPerson => Boolean(person))
      .filter((person) => !dismissed.has(person.id)),
    [specialists, translateValue, specialistLabel, dismissed],
  );
  if (people.length === 0) return null;
  return (
    <section aria-labelledby={titleId} className="min-w-0 overflow-hidden rounded-xl bg-background py-3 text-foreground">
      <div className={`mb-2 flex items-center justify-between gap-3 ${FEED_SUGGESTION_INSET_X}`}>
        <h2 id={titleId} className="text-base font-bold">{t('recommendedSpecialists')}</h2>
        <Link to="/specialists" className="shrink-0 text-sm font-bold text-accent hover:text-accent-hover">
          {t('seeAll')}
        </Link>
      </div>
      <ul className={`suggestion-rail flex snap-x snap-mandatory gap-2.5 overflow-x-auto overscroll-x-contain ${FEED_SUGGESTION_INSET_X} pb-1 sm:gap-3`}>
        {people.map((person, index) => (
          <SuggestedPersonCard
            key={person.id}
            person={person}
            priority={priority && index < 3}
            feedStyle="card"
            surface="home_feed_specialists"
            primaryAction={{
              label: scheduleLabel,
              ariaLabel: `${scheduleLabel}: ${person.name}`,
              onClick: () => {
                if (!session?.user?.id) {
                  navigate('/auth', { state: { from: location } });
                  return;
                }
                openBooking(person.businessId);
              },
            }}
            onDismiss={(id) => {
              setDismissed((prev) => {
                const next = new Set(prev);
                next.add(id);
                return next;
              });
            }}
          />
        ))}
      </ul>
    </section>
  );
}
