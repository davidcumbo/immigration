import { useNavigate } from 'react-router-dom';

/**
 * Whether this tab has a step of the app behind the current page: BrowserRouter writes the step it
 * is on into history.state.idx, 0 for the page the tab opened on (a shared link, a new tab, a reload
 * of the first page).
 */
export function hasAppHistory(): boolean {
  return ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0;
}

/**
 * Back, everywhere on the platform (the owner, 2026-11-06: "quando se recua, deve recuar na página
 * … donde o usuário vem"): one step back when this app has history behind the page (so the page left
 * returns to its place, see RouteScrollRestoration), otherwise `fallback` — a page opened from a
 * shared link or a new tab has nothing of the app behind it. With `replace` the fallback takes the
 * page's place instead of stacking on it: stacked, the fallback's own Back leads back to the page just
 * left, and the two take turns (HIMMIH BUY asks for it).
 */
export function useGoBack(fallback: string, options: { replace?: boolean } = {}) {
  const navigate = useNavigate();
  return () => {
    if (hasAppHistory()) navigate(-1);
    else navigate(fallback, { replace: options.replace ?? false });
  };
}

/**
 * Back from a screen that lives in the page's address (?section=…, ?screen=…): the step the member took
 * to reach it — the page's list, or the other page that linked straight to the screen — and `close`
 * (the page's own list) only when the screen is where the tab began.
 */
export function useScreenBack() {
  const navigate = useNavigate();
  return (close: () => void) => {
    if (hasAppHistory()) navigate(-1);
    else close();
  };
}
