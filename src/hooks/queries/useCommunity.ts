import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';
import { matchDestinationCountry, getDestinationDbName, OTHER_DESTINATION_KEY } from '../../lib/communityGeo';

export function useCommunityData() {
  return useQuery({
    queryKey: ['community', 'data'],
    queryFn: async () => {
      const [groupsRes, usersRes] = await Promise.all([
        supabase.from('community_groups').select('*'),
        supabase.from('profiles').select('id', { count: 'exact', head: true })
      ]);

      if (groupsRes.error) throw groupsRes.error;

      const grouped: { [key: string]: CountryGroup } = {};
      groupsRes.data.forEach((group: any) => {
        // The database link first (host_country_code); the name only for a row from before it.
        const destination = matchDestinationCountry(group.name, group.host_country_code);
        const key = destination?.key || OTHER_DESTINATION_KEY;
        if (!grouped[key]) {
          grouped[key] = {
            id: key,
            name: key, // Placeholder, translated label resolved in component
            flag: destination?.flag || '🌍',
            members: '0',
            groups: 0,
            trending: Math.floor(Math.random() * 10).toString(),
            subGroups: [],
            leader: null,
            eventsOrganized: 0,
            nextEvent: null
          };
        }
        grouped[key].subGroups.push({
          id: group.id,
          name: group.name,
          country_code: group.country_code,
          flag: group.flag,
          member_count: group.members_count || 0
        });
        grouped[key].groups += 1;
        grouped[key].members = (parseInt(grouped[key].members.replace(/\D/g, '') || '0') + (group.members_count || 0)).toLocaleString();
      });

      // Resolve each destination key to its `countries` row so we can pull the
      // official leader + event stats for that country (best-effort: a key with
      // no countries-table match, e.g. Congo-Brazzaville, just stays without one).
      const dbNameByKey: { [key: string]: string } = {};
      Object.keys(grouped).forEach((key) => {
        if (key === OTHER_DESTINATION_KEY) return;
        const dbName = getDestinationDbName(key);
        if (dbName) dbNameByKey[key] = dbName;
      });
      const dbNames = Array.from(new Set(Object.values(dbNameByKey)));

      if (dbNames.length > 0) {
        const countriesRes = await supabase.from('countries').select('id, name').in('name', dbNames);
        const countryIdByName: { [name: string]: string } = {};
        (countriesRes.data || []).forEach((c: any) => { countryIdByName[c.name] = c.id; });
        const keyByCountryId: { [countryId: string]: string } = {};
        Object.entries(dbNameByKey).forEach(([key, name]) => {
          const id = countryIdByName[name];
          if (id) keyByCountryId[id] = key;
        });
        const countryIds = Object.keys(keyByCountryId);

        if (countryIds.length > 0) {
          const [leadersRes, eventsRes] = await Promise.all([
            supabase.from('profiles').select('id, full_name, avatar_url, leadership_country_id')
              .in('leadership_country_id', countryIds).eq('platform_role', 'leader'),
            supabase.from('events').select('id, title, event_date, city, country_id')
              .in('country_id', countryIds).order('event_date', { ascending: true }),
          ]);

          (leadersRes.data || []).forEach((leader: any) => {
            const key = keyByCountryId[leader.leadership_country_id];
            if (key && grouped[key]) grouped[key].leader = leader;
          });

          const todayISO = new Date().toISOString().slice(0, 10);
          (eventsRes.data || []).forEach((event: any) => {
            const key = keyByCountryId[event.country_id];
            if (!key || !grouped[key]) return;
            grouped[key].eventsOrganized += 1;
            if (!grouped[key].nextEvent && event.event_date >= todayISO) {
              grouped[key].nextEvent = event;
            }
          });
        }
      }

      return {
        countries: Object.values(grouped),
        totalUsers: usersRes.count || 0
      };
    },
    staleTime: 1000 * 60 * 10,
  });
}

interface CommunityLeader {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
}

interface CommunityEvent {
  id: string;
  title: string;
  event_date: string;
  city: string;
}

interface CountryGroup {
  id: string;
  name: string;
  flag: string;
  members: string;
  groups: number;
  trending: string;
  subGroups: any[];
  leader: CommunityLeader | null;
  eventsOrganized: number;
  nextEvent: CommunityEvent | null;
}
