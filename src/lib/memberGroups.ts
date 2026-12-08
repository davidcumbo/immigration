import { supabase } from './supabase';

/**
 * The community groups a member belongs to, in ONE request: their group_members rows with each
 * group embedded. It used to be two (the memberships, then the groups by id) on the profile card
 * and on "Meus Grupos". `!inner` leaves out a membership whose group the caller may not see
 * (community_groups' own policy decides) before the limit is applied, so a hidden group never
 * takes a place in the list.
 */
const MEMBER_GROUP_SELECT = 'group:community_groups!group_members_group_id_fkey!inner(id, name, flag, host_country_code, country_code, category, system_key)';

export interface MemberGroup {
  id: string;
  name: string;
  flag: string | null;
  host_country_code: string | null;
  country_code?: string | null;
  category?: string | null;
  system_key?: string | null;
}

export async function fetchMemberGroups(userId: string, limit?: number): Promise<MemberGroup[]> {
  const query = supabase.from('group_members').select(MEMBER_GROUP_SELECT).eq('user_id', userId);
  const { data, error } = await (limit === undefined ? query : query.limit(limit));
  if (error) throw error;
  // Hidden platform shells (CHAT DE EVENTO) never appear in Meus Grupos / profile.
  const groups: MemberGroup[] = [];
  for (const row of data ?? []) {
    const group = row.group;
    if (!group?.id || group.system_key) continue;
    groups.push({
      id: group.id,
      name: group.name,
      flag: group.flag,
      host_country_code: group.host_country_code,
      country_code: group.country_code,
      category: group.category,
      system_key: group.system_key,
    });
  }
  return groups;
}
