/**
 * Full skeletons are only for a genuinely cold load. A background refetch can
 * update existing content, but must never replace it with loading UI.
 */
export function shouldShowInitialSkeleton<T>(
  data: T | null | undefined,
  isInitialLoading: boolean,
): boolean {
  return data == null && isInitialLoading;
}
