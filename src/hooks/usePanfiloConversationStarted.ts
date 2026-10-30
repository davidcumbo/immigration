import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../lib/AuthContext';
import { getJourneyConversation } from '../lib/aiAssistantClient';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { queryKeys } from '../lib/queryKeys';

/**
 * Whether the viewer has already begun the panel's conversation with Panfilo.ai — the Home's
 * "Continuar a organizar o processo" instead of "Organizar o meu processo de viagem".
 *
 * Asked only while the create menu is open (the one place the answer is drawn), as a single
 * request for the oldest line of the conversation: it carries no history. The server only creates
 * a conversation with the member's first message, so one that exists has been started. Anything
 * that goes wrong reads as "not started": the button then simply offers to begin.
 *
 * The Painel de Viagem invalidates this on the way out (MyJourneyPage), so coming back to the Home
 * after a first message shows "Continuar" at once.
 */
export function usePanfiloConversationStarted(enabled: boolean): boolean {
  const { user } = useAuth();
  const viewerId = user?.id ?? null;
  const { data } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.panfilo.conversationStarted(viewerId),
    enabled: enabled && Boolean(viewerId),
    retry: false,
    queryFn: async () => {
      const result = await getJourneyConversation('discovery', { messages: 1 });
      return result.available && result.conversation !== null;
    },
  });
  return data === true;
}
