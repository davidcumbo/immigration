import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';
import { matchDestinationCountry, OTHER_DESTINATION_KEY } from '../../lib/communityGeo';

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
        const destination = matchDestinationCountry(group.name);
        const key = destination?.key || OTHER_DESTINATION_KEY;
        if (!grouped[key]) {
          grouped[key] = {
            id: key,
            name: key, // Placeholder, translated label resolved in component
            flag: destination?.flag || '🌍',
            members: '0',
            groups: 0,
            trending: Math.floor(Math.random() * 10).toString(),
            subGroups: []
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

      return {
        countries: Object.values(grouped),
        totalUsers: usersRes.count || 0
      };
    },
    staleTime: 1000 * 60 * 10,
  });
}

interface CountryGroup {
  id: string;
  name: string;
  flag: string;
  members: string;
  groups: number;
  trending: string;
  subGroups: any[];
}
