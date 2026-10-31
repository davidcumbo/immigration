import React, { useEffect, useMemo, useState } from 'react';
import { Globe, Users } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { fetchAllCountries } from '../lib/referenceGeo';
import { useLanguage } from '../lib/LanguageContext';
import { matchDestinationCountry } from '../lib/communityGeo';
import { fillCopy } from '../lib/bookingTime';
import { DashCard, DashSearch } from '../dashboard/DashKit';
import { AdminLeadershipCountryDetail } from './AdminLeadershipCountryDetail';
import { CommunityOverviewTab } from './community/CommunityOverviewTab';
import '../dashboard/people.css';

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
  const [loadFailed, setLoadFailed] = useState(false);
  const [countries, setCountries] = useState<CountryRow[]>([]);
  const [search, setSearch] = useState('');
  const [detailCountry, setDetailCountry] = useState<{ id: string; name: string; flag: string } | null>(null);

  const fetchList = async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      // The countries from the geography reference (already ordered by name), not a read of their own.
      const [countryRows, { data: leaderRows, error: leaderError }, { data: coordRows, error: coordError }] = await Promise.all([
        fetchAllCountries(),
        supabase.from('profiles').select('leadership_country_id, full_name').eq('platform_role', 'leader'),
        supabase.from('profiles').select('leadership_country_id').eq('platform_role', 'coordinator'),
      ]);
      // A failed read must not look like "no leader anywhere".
      if (leaderError || coordError) throw leaderError ?? coordError;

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
    } catch (err) {
      console.error('Error loading the leadership list:', err);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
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
    <div className="dash-grid dash-people">
      {/* Platform-wide, not per-country: community_overview(null, null) is a
          real branch of that RPC (see its own null-scope path), not a country
          silently substituted in — a global admin gets a genuine aggregate
          across every country, not one country's numbers mislabelled. */}
      <div className="dash-span-12 dash-min0">
        <CommunityOverviewTab scope={{ countryId: null, countryName: null, city: null }} />
      </div>

      <DashCard span={12} index={0} title={t('countries')}>
        <div className="dash-toolbar">
          <DashSearch value={search} onChange={setSearch} label={t('searchUserPlaceholder')} />
        </div>

        {loading ? (
          <div className="dash-skeleton" style={{ height: 280 }} aria-busy="true" />
        ) : loadFailed ? (
          <p className="people-error text-error" role="alert">
            {t('adminDashLoadError')}
            <button type="button" className="dash-btn" onClick={() => void fetchList()}>{t('tryAgain')}</button>
          </p>
        ) : filtered.length === 0 ? (
          <p className="dash-empty">{t('adminNoPostsInFilter') || 'Nada para mostrar aqui.'}</p>
        ) : (
          <ul className="dash-rows">
            {filtered.map((c) => (
              <li key={c.id} className="dash-row dash-row--wrap">
                <span className="people-flag people-flag--sm" aria-hidden="true">
                  {c.flag ?? <Globe size={16} />}
                </span>
                <span className="dash-row-main">
                  <span className="dash-row-title">{c.name}</span>
                  <span className="dash-row-desc">{t('nationalLeaderCard')}: {c.leaderName || t('noLeaderAssigned')}</span>
                </span>
                <span className="dash-row-actions">
                  <span className="dash-chip">
                    <Users size={12} aria-hidden="true" />
                    <span className="dash-sr-only">{t('coordinatorsListTitle')}</span> {c.coordinatorCount}
                  </span>
                  <button
                    type="button"
                    className="dash-btn"
                    aria-label={fillCopy(t('consoleActionOn'), { action: t('manage'), name: c.name })}
                    onClick={() => setDetailCountry({ id: c.id, name: c.name, flag: c.flag || '🌍' })}
                  >
                    {t('manage')}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </DashCard>
    </div>
  );
}
