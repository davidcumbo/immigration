import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../lib/AuthContext';
import { queryKeys } from '../lib/queryKeys';
import { financialQueryOptions } from '../lib/queryOptions';
import { getMyPendingPurchaseRequest, getPackages } from '../lib/creditsClient';
import { getMyUsageStatus, getPlans } from '../lib/aiUsageClient';

/**
 * What the chat offers a member who is running out: the plans, the credit packs, the allowance and any request
 * already waiting for support — read once and shared by the modal and the composer's one-click offer (one cache
 * entry per viewer). Credits are financial state: always stale, re-read on every mount.
 */
export function useAiBuyOptions(enabled = true) {
  const { session } = useAuth();
  const viewerId = session?.user.id ?? '';
  return useQuery({
    ...financialQueryOptions(),
    queryKey: queryKeys.credits.buyOptions(viewerId),
    queryFn: async () => {
      const [plans, packages, usage, pendingPurchase] = await Promise.all([
        getPlans(), getPackages(), getMyUsageStatus(), getMyPendingPurchaseRequest(),
      ]);
      return { plans, packages, usage, pendingPurchase };
    },
    enabled: enabled && viewerId !== '',
  });
}
