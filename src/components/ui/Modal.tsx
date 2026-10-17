import React, { useEffect, useRef } from 'react';
import { motion } from 'motion/react';
import { usePlatformReducedMotion } from './PlatformMotion';
import { X } from 'lucide-react';
import { useScrollLock } from '../../lib/scrollLock';
import { motionDurations, motionSprings } from '../../lib/motion';
import { useLanguage } from '../../lib/LanguageContext';

/**
 * Shared modal shell: fixed inset, dimmed and blurred page behind, bottom sheet on a phone /
 * centred card from 640px. The panel is the platform's liquid card (`ui-liquid-dialog`,
 * surface.css) with the reference's sheet head — title centred, round control right, one
 * hairline under it. Used platform-wide so every dialog looks and behaves the same way.
 */
export function Modal({
  title,
  onClose,
  children,
  footer,
  wide,
  flush,
  layer = 'z-[100]',
}: {
  title: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
  /** The body is a list of rows that reach the panel's edges (hairlines between them). */
  flush?: boolean;
  /** Stacking layer. A dialog that can open over the Shorts viewer (z-[120]–[140]) needs more. */
  layer?: string;
}) {
  const { t } = useLanguage();
  const reduceMotion = usePlatformReducedMotion();
  // The page behind is held by the platform's one scroll lock (lib/scrollLock.ts) for as long as
  // the modal is mounted. Escape reads onClose through a ref so the listener is attached once.
  useScrollLock(true, 'Modal');
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
  // A keyboard or screen-reader user is taken into the dialog and back to what opened it, never left
  // on the page under the overlay. The heading takes the focus, not a control, so nothing is pressed
  // by accident. There is no Tab loop: a popover portalled from inside the dialog would be unreachable.
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    headingRef.current?.focus();
    return () => opener?.focus();
  }, []);

  return (
    // stopPropagation here, not on the backdrop: a click still reaches the
    // backdrop's own onClose below (that fires first, as the actual target —
    // stopping the event afterward only blocks it from going further up). This
    // is what keeps a modal opened from inside a clickable row (a <Link> card,
    // a row with its own onClick) from also triggering that row's own handler,
    // since React re-bubbles through the component tree even out of a portal.
    <div
      className={`fixed inset-0 ${layer} flex items-end justify-center sm:items-center sm:p-4 lg:p-6`}
      onClick={(e) => e.stopPropagation()}
    >
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: motionDurations.fast }}
        onClick={onClose}
        className="absolute inset-0 bg-black/80 backdrop-blur-sm"
      />
      <motion.div
        initial={{ opacity: 0, y: reduceMotion ? 0 : 18, scale: reduceMotion ? 1 : 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: reduceMotion ? 0 : 10, scale: reduceMotion ? 1 : 0.995, transition: { duration: motionDurations.fast, ease: 'easeIn' } }}
        transition={reduceMotion ? { duration: motionDurations.fast } : { ...motionSprings.panel, opacity: { duration: motionDurations.fast } }}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        className={`ui-liquid-dialog ui-liquid-dialog--sheet relative flex max-h-[100dvh] w-full min-w-0 flex-col overflow-hidden sm:max-h-[calc(100dvh-2rem)] ${wide ? 'sm:max-w-4xl' : 'sm:max-w-xl'}`}
      >
        <div className="ui-sheet-head">
          <h3 ref={headingRef} tabIndex={-1} className="ui-section-label focus:outline-none">{title}</h3>
          <button type="button" onClick={onClose} aria-label={t('close')} className="ui-control ui-control--liquid">
            <X size={18} />
          </button>
        </div>
        <div className={`custom-scrollbar min-h-0 grow overflow-y-auto ${flush ? '' : 'p-[14px] sm:p-5'}`}>{children}</div>
        {footer && (
          <div className="ui-dialog-foot flex shrink-0 flex-col-reverse gap-2 border-t border-border p-[14px] pb-[max(14px,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
            {footer}
          </div>
        )}
      </motion.div>
    </div>
  );
}
