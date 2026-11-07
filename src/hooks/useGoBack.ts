import { useCallback, useEffect, useMemo, useRef } from 'react';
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

/** The mark on the history step an open overlay holds (see useBackDismiss). */
const OVERLAY_STEP = 'overlayStep';
const onOverlayStep = () => Boolean((window.history.state as Record<string, unknown> | null)?.[OVERLAY_STEP]);

export interface BackDismiss {
  /** Whether the overlay's own history step is the current one: a link inside it then REPLACES that
   *  step instead of stacking the next page on it (Back from that page must return to the page under
   *  the overlay, not to an invisible copy of it). */
  holdsStep: () => boolean;
  /** Closes the overlay and runs `after` once its step is gone, so `after` may navigate or open
   *  something with the history already clean. */
  closeThen: (after: () => void) => void;
  /** The overlay's own Back button: the same step back the hardware key takes (popping the overlay's
   *  step closes it); a plain close when the step is not there to pop. */
  back: () => void;
}

/**
 * Back closes an overlay that has no address of its own — the platform menu — instead of leaving the
 * page under it. A phone's Back (the browser's, Android's gesture, the app's hardware key) is the way
 * out of a full-screen menu, and without this it took the member off the page they had opened the
 * menu over.
 *
 * While `open`, the overlay holds one history step: the same address, marked. Back pops that step and
 * the overlay closes; closing it any other way (its close button, Escape, the scrim) pops the step
 * itself, so a member never meets a dead Back that "does nothing". The step carries `idx` one ahead,
 * as BrowserRouter's own push would, so hasAppHistory() and the router's next step stay exact.
 *
 * Panels whose content is in the address (?section=, ?screen=) use useScreenBack instead; a panel that
 * must survive Back (an unsaved form) should not use this.
 */
export function useBackDismiss(open: boolean, onClose: () => void): BackDismiss {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const openRef = useRef(open);
  openRef.current = open;
  const after = useRef<(() => void) | null>(null);
  const generation = useRef(0);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const mine = ++generation.current;
    if (!onOverlayStep()) {
      const state = (window.history.state ?? {}) as { idx?: number };
      window.history.pushState({ ...state, idx: (state.idx ?? 0) + 1, [OVERLAY_STEP]: true }, '');
    }
    const onPop = () => { if (!onOverlayStep()) onCloseRef.current(); };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      // A microtask later, and only if the overlay did not open again meanwhile: StrictMode runs this
      // cleanup and the effect again back to back, and the step has to survive that.
      queueMicrotask(() => {
        if (generation.current !== mine) return;
        const run = after.current;
        after.current = null;
        // Already gone: Back closed it, or a link replaced it with the page it opened.
        if (!onOverlayStep()) { run?.(); return; }
        if (run) {
          let done = false;
          const go = () => {
            if (done) return;
            done = true;
            window.removeEventListener('popstate', go);
            run();
          };
          window.addEventListener('popstate', go);
          // A browser that never reports the step (none known) still runs it.
          window.setTimeout(go, 500);
        }
        window.history.back();
      });
    };
  }, [open]);

  const holdsStep = useCallback(() => openRef.current && onOverlayStep(), []);
  const closeThen = useCallback((run: () => void) => {
    if (openRef.current && onOverlayStep()) {
      after.current = run;
      onCloseRef.current();
    } else {
      onCloseRef.current();
      run();
    }
  }, []);
  const back = useCallback(() => {
    if (openRef.current && onOverlayStep()) window.history.back();
    else onCloseRef.current();
  }, []);
  return useMemo(() => ({ holdsStep, closeThen, back }), [holdsStep, closeThen, back]);
}
