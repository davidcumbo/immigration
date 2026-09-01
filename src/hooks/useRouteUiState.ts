import { useEffect, useState } from 'react';
import {
  getRouteUiState,
  setRouteUiState,
  type RouteStateOwner,
  type SafeRouteValue,
} from '../lib/routeState';

/**
 * React binding for the bounded memory-only route state. Callers provide an
 * explicit validator, so a field can never restore an unsupported tab/value.
 */
export function useRouteUiState<T extends SafeRouteValue>(
  owner: RouteStateOwner,
  route: string,
  field: string,
  fallback: T,
  isValid: (value: unknown) => value is T,
): [T, React.Dispatch<React.SetStateAction<T>>] {
  const read = () => {
    const cached = getRouteUiState(owner, route, field);
    return isValid(cached) ? cached : fallback;
  };
  const [value, setValue] = useState<T>(read);

  useEffect(() => {
    setValue(read());
    // The validator and fallback are intentionally construction-time inputs;
    // route ownership/identity are the only reasons to restore another value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, route, field]);

  useEffect(() => {
    setRouteUiState(owner, route, field, value);
  }, [field, owner, route, value]);

  return [value, setValue];
}
