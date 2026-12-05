import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { usePlatformReducedMotion } from './PlatformMotion';
import { X } from 'lucide-react';
import { useScrollLock } from '../../lib/scrollLock';
import { motionDurations, motionSprings } from '../../lib/motion';
import { useLanguage } from '../../lib/LanguageContext';

/**
 * The stacking layer a Modal takes when its caller names none. A surface that sits above the usual
 * dialog layer (a sheet at z-[10000]) provides a higher one, so a dialog opened from inside it opens
 * above it instead of under it.
 */
export const ModalLayer = createContext('z-[100]');

/**
 * The open dialogs, oldest first: the last one is the one in front. Only it answers Escape, and while
 * it is open everything else directly under <body> is `inert`, so Tab cannot walk out of it onto the
 * page behind. A popover a dialog portals to <body> after it opened is added later and stays live.
 */
const openDialogs: HTMLElement[] = [];
let shielded: HTMLElement[] = [];

function shieldBehindFrontDialog() {
  for (const element of shielded) element.removeAttribute('inert');
  shielded = [];
  const front = openDialogs[openDialogs.length - 1];
  if (!front) return;
  for (const element of Array.from(document.body.children)) {
    // An element someone else made inert stays theirs to release.
    if (element === front || !(element instanceof HTMLElement) || element.hasAttribute('inert')) continue;
    element.setAttribute('inert', '');
    shielded.push(element);
  }
}

/**
 * Shared modal shell: fixed inset, dimmed and blurred page behind, bottom sheet on a phone /
 * centred card from 640px. The panel is the platform's liquid card (`ui-liquid-dialog`,
 * surface.css) with the reference's sheet head — title centred, round control right, one
 * hairline under it. Used platform-wide so every dialog looks and behaves the same way. It is
 * portalled to <body>: a dialog drawn inside a blurred or clipped surface would be measured against
 * that surface and cut by it.
 */
export function Modal({
  title,
  onClose,
  children,
  footer,
  wide,
  flush,
  layer,
  alert,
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
  /** A short question in a compact card with no head — the content brings its own heading (the permission ask). */
  alert?: boolean;
}) {
  const { t } = useLanguage();
  const reduceMotion = usePlatformReducedMotion();
  const inheritedLayer = useContext(ModalLayer);
  // The page behind is held by the platform's one scroll lock (lib/scrollLock.ts) for as long as
  // the modal is mounted. Escape reads onClose through a ref so the listener is attached once.
  useScrollLock(true, 'Modal');
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const hostRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // What opened the dialog is read while it renders: by the time an effect runs, a field inside it
  // may already have taken the focus through autoFocus.
  const [opener] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    openDialogs.push(host);
    shieldBehindFrontDialog();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && openDialogs[openDialogs.length - 1] === host) onCloseRef.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      openDialogs.splice(openDialogs.indexOf(host), 1);
      shieldBehindFrontDialog();
    };
  }, []);

  // A keyboard or screen-reader user is taken into the dialog and back to what opened it, never left
  // on the page under the overlay. The heading takes the focus, not a control, so nothing is pressed
  // by accident — unless a field inside already asked for it (autoFocus opens the phone's keyboard).
  useEffect(() => {
    if (!panelRef.current?.contains(document.activeElement)) (headingRef.current ?? panelRef.current)?.focus();
    return () => opener?.focus();
  }, [opener]);

  return createPortal(
    // stopPropagation here, not on the backdrop: a click still reaches the
    // backdrop's own onClose below (that fires first, as the actual target —
    // stopping the event afterward only blocks it from going further up). This
    // is what keeps a modal opened from inside a clickable row (a <Link> card,
    // a row with its own onClick) from also triggering that row's own handler,
    // since React re-bubbles through the component tree even out of a portal.
    <div
      ref={hostRef}
      className={`fixed inset-0 ${layer ?? inheritedLayer} flex items-end justify-center sm:items-center sm:p-4 lg:p-6`}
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
        ref={panelRef}
        initial={{ opacity: 0, y: reduceMotion ? 0 : 18, scale: reduceMotion ? 1 : 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: reduceMotion ? 0 : 10, scale: reduceMotion ? 1 : 0.995, transition: { duration: motionDurations.fast, ease: 'easeIn' } }}
        transition={reduceMotion ? { duration: motionDurations.fast } : { ...motionSprings.panel, opacity: { duration: motionDurations.fast } }}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        tabIndex={alert ? -1 : undefined}
        className={`ui-liquid-dialog ui-liquid-dialog--sheet relative flex max-h-[100dvh] w-full min-w-0 flex-col overflow-hidden sm:max-h-[calc(100dvh-2rem)] ${wide ? 'sm:max-w-4xl' : alert ? 'focus:outline-none sm:max-w-sm' : 'sm:max-w-xl'}`}
      >
        {!alert && (
          <div className="ui-sheet-head">
            <h3 ref={headingRef} tabIndex={-1} className="ui-section-label focus:outline-none">{title}</h3>
            <button type="button" onClick={onClose} aria-label={t('close')} className="ui-control ui-control--liquid">
              <X size={18} />
            </button>
          </div>
        )}
        <div className={`custom-scrollbar min-h-0 grow overflow-y-auto overflow-x-hidden overscroll-x-none ${flush ? '' : 'p-[14px] sm:p-5'}`}>{children}</div>
        {footer && (
          <div className="ui-dialog-foot flex shrink-0 flex-col-reverse gap-2 border-t border-border p-[14px] pb-[max(14px,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
            {footer}
          </div>
        )}
      </motion.div>
    </div>,
    document.body,
  );
}
