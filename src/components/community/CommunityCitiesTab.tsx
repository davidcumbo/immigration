import React from 'react';
import { MapPin } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useCommunityCities } from '../../hooks/queries/useCommunityManagement';
import { UiEmptyState } from '../ui/Surface';
import type { CommunityTabProps } from './types';
import { EmptyState, ListRow, RowsSkeleton, SectionCard } from './CommunityShared';

export function CommunityCitiesTab({ scope }: CommunityTabProps) {
  const { t } = useLanguage();
  const { data, isLoading, error } = useCommunityCities(scope.countryId);
  const rows = data ?? [];

  if (!scope.countryId) return <UiEmptyState icon={<MapPin size={26} />} title={t('cmSelectCountry')} />;

  return (
    <div className="ui-list-page">
      <SectionCard title={t('cmTabCities')}>
        {isLoading ? (
          <RowsSkeleton rows={4} />
        ) : error ? (
          <EmptyState message={t('cmForbidden')} />
        ) : rows.length === 0 ? (
          <EmptyState message={t('cmNoCities')} />
        ) : (
          rows.map((row) => (
            <ListRow
              key={row.city_key}
              title={row.city}
              hints={[
                `${t('cmCityMembers')}: ${row.members} · ${t('cmCityEvents')}: ${row.events}`,
                `${t('cmCityLeaders')}: ${row.city_leaders}`,
              ]}
            />
          ))
        )}
      </SectionCard>
    </div>
  );
}
