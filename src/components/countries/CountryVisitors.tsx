import React from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Users } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { Avatar } from '../Avatar';
import { Skeleton } from '../ui/Skeleton';
import { fill, type CountryGuideText } from '../../lib/countryGuide';
import { formatCount } from '../../lib/formatCount';
import { queryKeys } from '../../lib/queryKeys';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { fetchCountryVisitors } from '../../lib/countryVisitorsClient';
import '../ui/listRows.css';

function formatVisitDay(value: string, language: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(language, { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * Country page Turismo tab — members who checked in (Visitas) in this country.
 * Public list; Worker-backed. Each row opens the visitor's profile.
 */
export function CountryVisitors({
  code,
  countryName,
  text,
}: {
  code: string;
  countryName: string;
  text: CountryGuideText;
}) {
  const { language } = useLanguage();
  const { session } = useAuth();
  const viewerId = session?.user.id ?? null;
  const query = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.reference.countryVisitors(viewerId, code),
    queryFn: () => fetchCountryVisitors(code),
    enabled: Boolean(code),
  });

  if (query.isLoading) {
    return (
      <div className="ui-card" aria-busy="true">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="ui-list-row"><Skeleton className="h-10 w-full" /></div>
        ))}
      </div>
    );
  }

  const visitors = query.data?.visitors ?? [];
  const total = query.data?.total ?? 0;

  if (query.isError || visitors.length === 0) {
    return (
      <div className="ui-card">
        <div className="ui-list-row">
          <Users className="ui-list-icon" aria-hidden="true" />
          <span className="ui-list-main">
            <span className="ui-list-title">
              {fill(query.isError ? text.turismoError : text.turismoEmpty, { country: countryName })}
            </span>
            <span className="ui-list-desc">{text.turismoEmptyHint}</span>
          </span>
        </div>
      </div>
    );
  }

  const countLabel = total === 1
    ? text.turismoVisitorsOne
    : text.turismoVisitorsMany.replace('{count}', formatCount(total, language));

  return (
    <div className="flex flex-col gap-4">
      <p className="country-note" aria-live="polite">{countLabel}</p>
      <ul className="ui-card" aria-label={fill(text.turismoVisitorsOf, { country: countryName })}>
        {visitors.map((visitor) => {
          const title = visitor.fullName || (visitor.username ? `@${visitor.username}` : '—');
          return (
            <li key={visitor.id}>
              <Link to={`/profile/${visitor.id}`} className="ui-list-row">
                <Avatar
                  src={visitor.avatarUrl}
                  userId={visitor.id}
                  className="h-10 w-10 shrink-0 rounded-full"
                  iconClassName="h-5 w-5"
                />
                <span className="ui-list-main min-w-0">
                  <span className="ui-list-title truncate">{title}</span>
                  <span className="ui-list-desc flex items-center gap-1.5 min-w-0">
                    <MapPin size={12} className="shrink-0 text-muted-foreground" aria-hidden />
                    <span className="truncate">{visitor.placeName}</span>
                    {formatVisitDay(visitor.visitedAt, language) ? (
                      <span className="shrink-0">· {formatVisitDay(visitor.visitedAt, language)}</span>
                    ) : null}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
