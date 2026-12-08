import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';
import { matchDestinationCountry, OTHER_DESTINATION_KEY } from '../../lib/communityGeo';
import { countryIdsByDestination, nationalLeadersByCountryId } from '../../lib/nationalLeaders';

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
        // Hidden platform shells (CHAT DE EVENTO) never appear in Comunidade.
        if (group?.system_key) return;
        // The database link first (host_country_code); the name only for a row from before it.
        const destination = matchDestinationCountry(group.name, group.host_country_code);
        const key = destination?.key || OTHER_DESTINATION_KEY;
        if (!grouped[key]) {
          grouped[key] = {
            id: key,
            name: key, // Placeholder, translated label resolved in component
            flag: destination?.flag || '🌍',
            members: 0,
            groups: 0,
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
          host_country_code: group.host_country_code,
          category: group.category,
          flag: group.flag,
          member_count: group.members_count || 0
        });
        grouped[key].groups += 1;
        // A number, summed as such — the page formats it in the reader's language.
        grouped[key].members += group.members_count || 0;
      });

      // Resolve each destination key to its `countries` row so we can pull the
      // official leader + event stats for that country (best-effort: a key with
      // no countries-table match, e.g. Congo-Brazzaville, just stays without one).
      // The leader comes from lib/nationalLeaders — the same lookup "Meus Grupos" uses.
      const countryIdByKey = await countryIdsByDestination(Object.keys(grouped));
      const keyByCountryId: { [countryId: string]: string } = {};
      Object.entries(countryIdByKey).forEach(([key, id]) => { keyByCountryId[id] = key; });
      const countryIds = Object.keys(keyByCountryId);

      if (countryIds.length > 0) {
        const [leaders, eventsRes] = await Promise.all([
          nationalLeadersByCountryId(countryIds),
          supabase.from('events').select('id, title, event_date, city, country_id')
            .in('country_id', countryIds).order('event_date', { ascending: true }),
        ]);

        Object.entries(leaders).forEach(([countryId, leader]) => {
          const key = keyByCountryId[countryId];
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
  /** The community's members: its groups' members_count, summed. */
  members: number;
  groups: number;
  subGroups: any[];
  leader: CommunityLeader | null;
  eventsOrganized: number;
  nextEvent: CommunityEvent | null;
}
