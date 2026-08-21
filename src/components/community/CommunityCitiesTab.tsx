import React from 'react';
import { MapPin } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useCommunityCities } from '../../hooks/queries/useCommunityManagement';
import { Skeleton } from '../ui/Skeleton';
import type { CommunityTabProps } from './types';
import { EmptyState, MobileList, ResponsiveTable, SectionCard } from './CommunityShared';

export function CommunityCitiesTab({ scope }: CommunityTabProps) {
  const { t } = useLanguage();
  const { data, isLoading, error } = useCommunityCities(scope.countryId);
  const rows = data ?? [];

  if (!scope.countryId) return <EmptyState message={t('cmSelectCountry')} />;

  return (
    <SectionCard title={t('cmTabCities')} icon={<MapPin size={16} className="text-accent shrink-0" />}>
      {isLoading ? (
        <div className="p-4 space-y-3">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
        </div>
      ) : error ? (
        <EmptyState message={t('cmForbidden')} />
      ) : rows.length === 0 ? (
        <EmptyState message={t('cmNoCities')} />
      ) : (
        <>
          <ResponsiveTable
            head={
              <>
                <th className="px-6 py-3">{t('city')}</th>
                <th className="px-6 py-3 text-right">{t('cmCityMembers')}</th>
                <th className="px-6 py-3 text-right">{t('cmCityEvents')}</th>
                <th className="px-6 py-3 text-right">{t('cmCityLeaders')}</th>
              </>
            }
          >
            {rows.map((row) => (
              <tr key={row.city_key}>
                <td className="px-6 py-4 text-sm font-semibold text-foreground">{row.city}</td>
                <td className="px-6 py-4 text-sm font-semibold text-foreground text-right">{row.members}</td>
                <td className="px-6 py-4 text-sm font-semibold text-foreground text-right">{row.events}</td>
                <td className="px-6 py-4 text-sm font-semibold text-accent text-right">{row.city_leaders}</td>
              </tr>
            ))}
          </ResponsiveTable>

          <MobileList>
            {rows.map((row) => (
              <div key={row.city_key} className="p-4 flex items-center justify-between gap-3">
                <p className="text-sm font-semibold text-foreground truncate">{row.city}</p>
                <p className="text-xs font-bold text-muted-foreground shrink-0">
                  {row.members} · {row.events} · {row.city_leaders}
                </p>
              </div>
            ))}
          </MobileList>
        </>
      )}
    </SectionCard>
  );
}
