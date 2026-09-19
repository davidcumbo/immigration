import { useEffect, useState } from 'react';

/** The same breakpoint the rest of the navigation switches on (`md`, 768px). */
const PHONE = '(max-width: 767px)';

/**
 * Whether the viewport is a phone. The menu is one component with two shells — a full-screen
 * overlay on a phone, a floating panel beside the desktop rail — and this picks the shell, so
 * a drawer left "open" across a resize never shows the phone overlay on a desktop.
 */
export function useIsPhone(): boolean {
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia(PHONE).matches);
  useEffect(() => {
    const mq = window.matchMedia(PHONE);
    const sync = () => setPhone(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return phone;
}
