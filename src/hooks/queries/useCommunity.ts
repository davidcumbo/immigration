import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';

export function useCommunityData() {
  return useQuery({
    queryKey: ['community', 'data'],
    queryFn: async () => {
      const [groupsRes, usersRes] = await Promise.all([
        supabase.from('community_groups').select('*'),
        supabase.from('profiles').select('*', { count: 'exact', head: true })
      ]);

      if (groupsRes.error) throw groupsRes.error;

      const grouped: { [key: string]: CountryGroup } = {};
      groupsRes.data.forEach((group: any) => {
        const code = group.country_code;
        if (!grouped[code]) {
          grouped[code] = {
            id: code,
            name: code.toUpperCase(), // Placeholder, logic in component
            flag: group.flag || '🌍',
            members: '0',
            groups: 0,
            trending: Math.floor(Math.random() * 10).toString(),
            subGroups: []
          };
        }
        grouped[code].subGroups.push({
          id: group.id,
          name: group.name,
          country_code: group.country_code,
          flag: group.flag,
          member_count: group.member_count
        });
        grouped[code].groups += 1;
        grouped[code].members = (parseInt(grouped[code].members.replace(/\D/g, '') || '0') + group.member_count).toLocaleString();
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
