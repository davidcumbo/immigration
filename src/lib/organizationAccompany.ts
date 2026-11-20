/**
 * Accompany a HIMMIH organization from its public page (/organization/:id).
 * Same client pattern as person-to-person accompany (follow_user): throw on failure
 * so the button can roll back its optimistic state.
 */
import { supabase } from './supabase';

export async function followOrganization(orgId: string): Promise<void> {
  const { error } = await supabase.rpc('follow_organization', { p_org_id: orgId });
  if (error) throw error;
}

export async function unfollowOrganization(orgId: string): Promise<void> {
  const { error } = await supabase.rpc('unfollow_organization', { p_org_id: orgId });
  if (error) throw error;
}
