import { useNavigate } from 'react-router-dom';

/**
 * A header's Back that behaves as the browser's: one step back when this app has history behind
 * the page (so the page left returns to its place, see RouteScrollRestoration), otherwise `fallback`
 * — a page opened from a shared link or a new tab has nothing of the app behind it. The fallback
 * replaces the page instead of stacking on it: stacked, the fallback's own Back led back to the
 * page just left, and the two pages took turns forever.
 */
export function useGoBack(fallback: string) {
  const navigate = useNavigate();
  return () => {
    if (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) navigate(-1);
    else navigate(fallback, { replace: true });
  };
}
