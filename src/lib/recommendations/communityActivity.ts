import { supabase } from '../supabase';

/** Count this viewer's current memberships started during their local day.
 * Reads retain group_members RLS; failed reads never pretend there were no joins.
 */
export async function fetchDailyCommunityJoinCount(viewerId: string, start: string, end: string): Promise<number> {
  const { count, error } = await supabase.from('group_members')
    .select('group_id', { count: 'exact', head: true })
    .eq('user_id', viewerId).gte('joined_at', start).lt('joined_at', end);
  if (error) throw error;
  if (count == null) throw new Error('Daily community join count unavailable');
  return count;
}
