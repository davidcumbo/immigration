import { useCallback, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';

/**
 * The screen `?section=` names, or null (the page's list). Anything that is not one of the page's
 * screens is ignored, so a stale or hand-typed link lands on the list instead of on a blank page;
 * `aliases` maps an older value onto the screen that replaced it (Settings' "preferences").
 */
export function parseSection<T extends string>(
  section: string | null,
  screens: readonly T[],
  aliases: Readonly<Record<string, T>> = {},
): T | null {
  if (section === null) return null;
  if (Object.prototype.hasOwnProperty.call(aliases, section)) return aliases[section];
  return screens.find((screen) => screen === section) ?? null;
}

/**
 * A page made of one list and a screen per row, addressed by `?section=` (Settings, the Hub): Back
 * returns to the list and any other page can link straight to a screen (`params` ride along for a screen
 * that needs one, like a plan's id). Opening or leaving a screen
 * starts at the top — a page is always opened at its top (owner, 2026-10-06).
 */
export function useSectionScreen<T extends string>(
  screens: readonly T[],
  aliases: Readonly<Record<string, T>> = {},
): readonly [T | null, (next: T | null, params?: Readonly<Record<string, string>>) => void] {
  const [searchParams, setSearchParams] = useSearchParams();
  const screen = parseSection(searchParams.get('section'), screens, aliases);
  const open = useCallback(
    (next: T | null, params: Readonly<Record<string, string>> = {}) => setSearchParams(next ? { ...params, section: next } : {}),
    [setSearchParams],
  );
  const shown = useRef(screen);
  useEffect(() => {
    if (shown.current === screen) return;
    shown.current = screen;
    window.scrollTo(0, 0);
  }, [screen]);
  return [screen, open];
}
