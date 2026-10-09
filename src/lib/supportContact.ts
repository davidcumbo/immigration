import type { QueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { queryKeys } from './queryKeys';
import { loadConfigBundle } from './configBundle';

/**
 * The account that support conversations are addressed to.
 *
 * Resolved server-side by `support_contact_id()`. Two screens (the dashboard's support chat
 * and the deactivated-account page) were still finding it the old way — selecting from
 * `profiles` by a hardcoded email. `profiles.email` stopped being readable from a session
 * when the PII columns were restricted, so that lookup returned nothing and both chats were
 * silently unable to load or send. One helper, so the next screen that needs the support
 * account cannot reintroduce it.
 *
 * Cached in the query client under the same key MessagesPage uses: the answer is the same
 * for everyone and for the whole session, so it is asked for at most once.
 */
export async function fetchSupportContactId(queryClient: QueryClient): Promise<string | null> {
  const cached = queryClient.getQueryData<string | null>(queryKeys.messages.supportContact());
  if (cached) return cached;

  // Rides on the configuration bundle when the Worker serves it (lib/configBundle.ts): the answer is
  // the same for everyone, so it comes from the Worker's shared cache instead of a query of its own.
  const bundle = await loadConfigBundle();
  let id: string | null;
  if (bundle) {
    id = bundle.supportContactId;
  } else {
    const { data } = await supabase.rpc('support_contact_id');
    id = (data as string | null) ?? null;
  }
  queryClient.setQueryData(queryKeys.messages.supportContact(), id);
  return id;
}
