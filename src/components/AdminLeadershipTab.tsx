import React, { useEffect, useMemo, useState } from 'react';
import { Search, Globe, Users, Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { fetchAllCountries } from '../lib/referenceGeo';
import { useLanguage } from '../lib/LanguageContext';
import { matchDestinationCountry } from '../lib/communityGeo';
import { AdminLeadershipCountryDetail } from './AdminLeadershipCountryDetail';
import { CommunityOverviewTab } from './community/CommunityOverviewTab';

interface CountryRow {
  id: string;
  name: string;
  flag: string | null;
  leaderName: string | null;
  coordinatorCount: number;
}

export function AdminLeadershipTab() {
  const { t } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [countries, setCountries] = useState<CountryRow[]>([]);
  const [search, setSearch] = useState('');
  const [detailCountry, setDetailCountry] = useState<{ id: string; name: string; flag: string } | null>(null);

  const fetchList = async () => {
    setLoading(true);
    // The countries from the geography reference (already ordered by name), not a read of their own.
    const [countryRows, { data: leaderRows }, { data: coordRows }] = await Promise.all([
      fetchAllCountries(),
      supabase.from('profiles').select('leadership_country_id, full_name').eq('platform_role', 'leader'),
      supabase.from('profiles').select('leadership_country_id').eq('platform_role', 'coordinator'),
    ]);

    const leaderByCountry = new Map<string, string>();
    (leaderRows || []).forEach((l: any) => {
      if (l.leadership_country_id) leaderByCountry.set(l.leadership_country_id, l.full_name || '');
    });
    const coordCountByCountry = new Map<string, number>();
    (coordRows || []).forEach((c: any) => {
      if (c.leadership_country_id) coordCountByCountry.set(c.leadership_country_id, (coordCountByCountry.get(c.leadership_country_id) || 0) + 1);
    });

    const rows: CountryRow[] = countryRows.map((c) => ({
      id: c.id,
      name: c.name,
      flag: matchDestinationCountry(c.name)?.flag || null,
      leaderName: leaderByCountry.get(c.id) || null,
      coordinatorCount: coordCountByCountry.get(c.id) || 0,
    }));

    setCountries(rows);
    setLoading(false);
  };

  useEffect(() => {
    fetchList();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return countries;
    return countries.filter((c) => c.name.toLowerCase().includes(q));
  }, [countries, search]);

  if (detailCountry) {
    return (
      <AdminLeadershipCountryDetail
        countryId={detailCountry.id}
        countryName={detailCountry.name}
        countryFlag={detailCountry.flag}
        onBack={() => { setDetailCountry(null); fetchList(); }}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Platform-wide, not per-country: community_overview(null, null) is a
          real branch of that RPC (see its own null-scope path), not a country
          silently substituted in — a global admin gets a genuine aggregate
          across every country, not one country's numbers mislabelled. */}
      <CommunityOverviewTab scope={{ countryId: null, countryName: null, city: null }} />

      <div className="relative max-w-sm">
        <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('searchUserPlaceholder')}
          className="w-full pl-11 pr-4 py-3 bg-surface-2 border border-border rounded-sm text-sm text-foreground outline-none focus:border-accent/50 transition-all"
        />
      </div>

      <div className="bg-background border border-border rounded-sm overflow-hidden">
        {loading ? (
          <div className="flex justify-center py-12">
            <Loader2 size={24} className="animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-surface/60 text-xs font-semibold text-muted-foreground border-b border-border">
                  <th className="px-8 py-4">{t('country')}</th>
                  <th className="px-8 py-4">{t('nationalLeaderCard')}</th>
                  <th className="px-8 py-4">{t('coordinatorsListTitle')}</th>
                  <th className="px-8 py-4 text-right">&nbsp;</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-white/[0.01] transition-colors">
                    <td className="px-8 py-5 text-sm font-semibold text-foreground">
                      <span className="flex items-center gap-2">
                        {c.flag ? <span className="text-lg">{c.flag}</span> : <Globe size={16} className="text-muted-foreground" />}
                        {c.name}
                      </span>
                    </td>
                    <td className="px-8 py-5 text-sm text-foreground">
                      {c.leaderName || <span className="text-muted-foreground">{t('noLeaderAssigned')}</span>}
                    </td>
                    <td className="px-8 py-5 text-sm text-foreground">
                      <span className="flex items-center gap-1.5"><Users size={14} className="text-accent" /> {c.coordinatorCount}</span>
                    </td>
                    <td className="px-8 py-5 text-right">
                      <button
                        onClick={() => setDetailCountry({ id: c.id, name: c.name, flag: c.flag || '🌍' })}
                        className="px-4 py-2 bg-accent/10 hover:bg-accent/20 text-accent border border-accent/20 rounded-sm text-xs font-semibold transition-all"
                      >
                        {t('manage')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
