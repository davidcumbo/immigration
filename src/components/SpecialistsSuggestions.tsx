import React, { useId } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { useBooking } from '../lib/BookingContext';
import { FEED_SUGGESTION_INSET_X } from '../lib/feedSideInset';
import type { SuggestedSpecialistPerson } from '../lib/specialistSuggestions';
import { SuggestedPersonCard } from './PeopleSuggestions';

/**
 * Phone Home strip for recommended specialists — same suggestion card chrome as
 * PeopleSuggestions (`feedStyle="card"`). Agendar opens BookingModal; dismiss is
 * persisted via markNotInterested(businessId, specialist).
 */
export function SpecialistsSuggestions({
  specialists,
  onDismiss,
  dismissingId,
  priority = false,
}: {
  specialists: readonly SuggestedSpecialistPerson[];
  onDismiss: (businessId: string) => void;
  dismissingId?: string;
  priority?: boolean;
}) {
  const { t } = useLanguage();
  const { session } = useAuth();
  const { openBooking } = useBooking();
  const navigate = useNavigate();
  const location = useLocation();
  const titleId = useId();
  const scheduleLabel = t('scheduleBtn') || 'Agendar';
  if (specialists.length === 0) return null;
  return (
    <section aria-labelledby={titleId} className="min-w-0 overflow-hidden rounded-xl bg-background py-3 text-foreground">
      <div className={`mb-2 flex items-center justify-between gap-3 ${FEED_SUGGESTION_INSET_X}`}>
        <h2 id={titleId} className="text-base font-bold">{t('recommendedSpecialists')}</h2>
        <Link to="/specialists" className="shrink-0 text-sm font-bold text-accent hover:text-accent-hover">
          {t('seeAll')}
        </Link>
      </div>
      <ul
        className={`suggestion-rail flex snap-x snap-mandatory gap-2.5 overflow-x-auto overscroll-x-contain ${FEED_SUGGESTION_INSET_X} pb-1 sm:gap-3`}
        style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-x pan-y' }}
      >
        {specialists.map((person, index) => (
          <SuggestedPersonCard
            key={person.businessId}
            person={person}
            priority={priority && index < 3}
            feedStyle="card"
            surface="home_feed_specialists"
            dismissingId={dismissingId === person.businessId ? person.id : undefined}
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
            onDismiss={() => onDismiss(person.businessId)}
          />
        ))}
      </ul>
    </section>
  );
}
