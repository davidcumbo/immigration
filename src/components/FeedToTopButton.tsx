import { useEffect, useRef, useState } from 'react';
import { ArrowUp } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';

/** How far down (in screens) the reader must be before the arrow may appear. */
const SHOW_AFTER_SCREENS = 2;
/** How long the page must hold still before the arrow appears. */
const IDLE_MS = 700;

/**
 * The way back to the top of a long feed (the owner, 2026-10-30): once the reader is well down the
 * list and stops scrolling, a round arrow appears in the bottom-right corner; a tap takes them to
 * the top. It hides again as soon as they scroll or arrive. Above the bottom navigation on a phone.
 * Glass matches the footer pill (`ui-glass-float ui-glass-float--liquid`) — owner, 2026-12-09.
 */
export function FeedToTopButton() {
  const { t } = useLanguage();
  const [visible, setVisible] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const clear = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };
    const onScroll = () => {
      setVisible(false);
      clear();
      if (window.scrollY < window.innerHeight * SHOW_AFTER_SCREENS) return;
      timer.current = setTimeout(() => {
        if (window.scrollY >= window.innerHeight * SHOW_AFTER_SCREENS) setVisible(true);
      }, IDLE_MS);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); clear(); };
  }, []);

  if (!visible) return null;
  return (
    <button
      type="button"
      onClick={() => {
        setVisible(false);
        // A jump, not a glide: across thousands of pixels of cards that mount and unmount as they
        // pass, a smooth scroll stalls halfway when their heights settle.
        window.scrollTo({ top: 0, behavior: 'instant' });
      }}
      aria-label={t('feedBackToTop') || 'Voltar ao início'}
      title={t('feedBackToTop') || 'Voltar ao início'}
      className="feed-to-top ui-glass-float ui-glass-float--liquid"
    >
      <ArrowUp size={22} strokeWidth={2.8} aria-hidden="true" />
    </button>
  );
}
