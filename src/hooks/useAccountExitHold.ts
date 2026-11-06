import { useQuery } from '@tanstack/react-query';
import { fetchAccountExitHold, type AccountExitHold } from '../lib/accountClient';
import { useAuth } from '../lib/AuthContext';
import { queryKeys } from '../lib/queryKeys';

/**
 * What holds the signed-in member's account: the confirmed services a specialist still has to perform (the owner's rule of
 * 2026-11-06; the database refuses the deletion all the same). Asked by the two Settings screens that end an account, only while
 * one of them is open. It changes the moment a booking is confirmed or ends, so it stays fresh for half a minute only; never
 * persisted ('account' is a private root) and purged at sign-out with the rest of the cache. `data` is null when it cannot be
 * known, which the screens treat as "nothing to explain".
 */
const HOLD_FRESH_MS = 30_000;

export function useAccountExitHold(enabled = true) {
  const { user } = useAuth();
  const viewerId = user?.id ?? '';
  return useQuery<AccountExitHold | null>({
    queryKey: queryKeys.account.exitHold(viewerId),
    queryFn: () => fetchAccountExitHold(viewerId),
    enabled: enabled && !!viewerId,
    staleTime: HOLD_FRESH_MS,
  });
}

/** True while the account is held: at least one confirmed service still to be performed. */
export function isHeld(hold: AccountExitHold | null | undefined): hold is AccountExitHold {
  return Boolean(hold) && (hold as AccountExitHold).count > 0;
}
