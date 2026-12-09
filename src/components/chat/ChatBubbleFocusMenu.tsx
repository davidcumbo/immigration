import React, { useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { Plus } from 'lucide-react';
import { acquireScrollLock } from '../../lib/scrollLock';
import './chatBubbleFocus.css';

/* Reference stack: pill (widest) → air → bubble → air → menu (slightly narrower). */
const REACT_BAR_H = 42;
/* Even open air between pill ↔ bubble ↔ sheet (never tuck under the bubble). */
const PILL_TO_BUBBLE_GAP = 14;
const BUBBLE_TO_MENU_GAP = 14;
/** Leading margin — reference stack sits ~15% from the left. */
const FRAME_INSET = 59;
/** Trailing margin for the wide pill — smaller so the pill can overshoot right. */
const RIGHT_INSET = 4;
/** Pill column wider than the bubble; menu sits under the bubble width. */
const PILL_OVERSHOOT = 68;
/** Menu / bubble ≈ 0.93 on the reference stack — only when the bubble is wide enough. */
const MENU_UNDERSHOOT = 22;
/**
 * Floor for the options sheet: short bubbles ("Hi") must NOT crush labels.
 * Fits “Responder em privado” + icon + padding on one line.
 */
const MENU_MIN_WIDTH = 280;
/** Pill column never thinner than the options sheet. */
const CHROME_MIN_WIDTH = 300;

export type ChatBubbleFocusAction = {
  key: string;
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
  /** Draw a hairline above this row (reference: only before the last group). */
  sepBefore?: boolean;
};

/**
 * Focus chrome shared by group topic chat and DMs: dim blur, reaction pill
 * above the bubble, action sheet under it. The REAL `.imsg-line` card rises
 * out of the scroller (`position: fixed`) so every message — forwarded,
 * inbound, outbound — sits in the stack exactly as drawn.
 */
export function ChatBubbleFocusMenu({
  messageId,
  frame,
  isOutgoing,
  onClose,
  optionsLabel,
  reactions,
  onReact,
  onMoreReactions,
  actions,
}: {
  messageId: string;
  frame: HTMLElement;
  isOutgoing: boolean;
  onClose: () => void;
  optionsLabel: string;
  reactions?: readonly string[];
  onReact?: (emoji: string) => void;
  onMoreReactions?: () => void;
  actions: ChatBubbleFocusAction[];
}) {
  const [box, setBox] = useState<{
    top: number;
    height: number;
    chromeLeft: number;
    chromeWidth: number;
    menuWidth: number;
  } | null>(null);
  const showReactions = Boolean(reactions?.length && onReact);
  const topOffset = showReactions ? REACT_BAR_H + PILL_TO_BUBBLE_GAP : 0;

  useLayoutEffect(() => {
    const host = frame.querySelector(
      `[data-message-id="${messageId}"]`,
    ) as HTMLElement | null;
    const line = host?.querySelector('.imsg-line') as HTMLElement | null;
    const bubble = host?.querySelector('.imsg-bubble') as HTMLElement | null;
    if (!host || !line || !bubble) return;

    frame.setAttribute('data-imsg-focus', 'true');
    /* Document + chat list stay still while options are open (professional focus). */
    const releaseScrollLock = acquireScrollLock('ChatBubbleFocusMenu');

    let spacer: HTMLDivElement | null = null;

    const clearLift = () => {
      if (spacer?.isConnected) spacer.remove();
      spacer = null;
      line.classList.remove('imsg-line--lifted');
      line.style.removeProperty('top');
      line.style.removeProperty('left');
      line.style.removeProperty('width');
    };

    /* Pin every messages scroller inside the chat frame. */
    const scrollers = Array.from(
      frame.querySelectorAll<HTMLElement>('.imsg-messages, .topic-messages'),
    );
    const lockedTop = new Map<HTMLElement, number>();
    const freezeScroller = (el: HTMLElement) => {
      const top = lockedTop.get(el);
      if (top !== undefined && el.scrollTop !== top) el.scrollTop = top;
    };
    const onScrollerScroll = (event: Event) => {
      freezeScroller(event.currentTarget as HTMLElement);
    };
    for (const el of scrollers) {
      lockedTop.set(el, el.scrollTop);
      el.addEventListener('scroll', onScrollerScroll);
    }

    const blockFrameScroll = (event: Event) => {
      if (!event.cancelable) return;
      event.preventDefault();
    };
    frame.addEventListener('wheel', blockFrameScroll, { passive: false });
    frame.addEventListener('touchmove', blockFrameScroll, { passive: false });

    const measure = () => {
      /* Measure the real card in-flow (drop any prior lift first). */
      clearLift();

      const fr = frame.getBoundingClientRect();
      const br = bubble.getBoundingClientRect();
      const lr = line.getBoundingClientRect();
      const naturalBubbleTop = br.top - fr.top;
      const bubbleInLineX = br.left - lr.left;
      const bubbleInLineY = br.top - lr.top;

      const maxWidth = Math.max(120, fr.width - FRAME_INSET - RIGHT_INSET);
      const preferredMenu = Math.max(br.width - MENU_UNDERSHOOT, MENU_MIN_WIDTH);
      const chromeWidth = Math.min(
        Math.max(br.width + PILL_OVERSHOOT, CHROME_MIN_WIDTH, preferredMenu),
        maxWidth,
      );
      const menuWidth = Math.min(preferredMenu, chromeWidth);
      let chromeLeft = FRAME_INSET;
      if (chromeLeft + chromeWidth > fr.width - RIGHT_INSET) {
        chromeLeft = Math.max(0, fr.width - chromeWidth - RIGHT_INSET);
      }

      const menuEstimate = Math.max(180, actions.length * 42 + 12);
      const stackH =
        (showReactions ? REACT_BAR_H + PILL_TO_BUBBLE_GAP : 0) +
        br.height +
        BUBBLE_TO_MENU_GAP +
        menuEstimate;
      /* Slot top in frame coords — the real bubble must land here. */
      let top = naturalBubbleTop;
      const chromeTop = top - (showReactions ? REACT_BAR_H + PILL_TO_BUBBLE_GAP : 0);
      if (chromeTop < FRAME_INSET) {
        top = FRAME_INSET + (showReactions ? REACT_BAR_H + PILL_TO_BUBBLE_GAP : 0);
      } else if (chromeTop + stackH > fr.height - FRAME_INSET) {
        top = Math.max(
          FRAME_INSET + (showReactions ? REACT_BAR_H + PILL_TO_BUBBLE_GAP : 0),
          fr.height - FRAME_INSET - stackH + (showReactions ? REACT_BAR_H + PILL_TO_BUBBLE_GAP : 0),
        );
      }

      /* Keep list layout: spacer takes the in-flow height the line leaves. */
      spacer = document.createElement('div');
      spacer.setAttribute('data-imsg-focus-spacer', 'true');
      spacer.style.height = `${Math.ceil(lr.height)}px`;
      spacer.style.pointerEvents = 'none';
      spacer.setAttribute('aria-hidden', 'true');
      line.parentNode?.insertBefore(spacer, line);

      /*
       * Rise the real line above the scroller clip + dim: fixed to the viewport
       * so the card sits in the chrome slot exactly as drawn (DM + group).
       */
      const focusLeft = fr.left + chromeLeft - bubbleInLineX;
      const focusTop = fr.top + top - bubbleInLineY;
      line.classList.add('imsg-line--lifted');
      line.style.top = `${focusTop}px`;
      line.style.left = `${focusLeft}px`;
      line.style.width = `${Math.ceil(lr.width)}px`;

      setBox({
        top,
        height: br.height,
        chromeLeft,
        chromeWidth,
        menuWidth,
      });
    };

    measure();
    const raf = window.requestAnimationFrame(() => measure());
    window.addEventListener('resize', measure);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', measure);
      frame.removeEventListener('wheel', blockFrameScroll);
      frame.removeEventListener('touchmove', blockFrameScroll);
      for (const el of scrollers) {
        el.removeEventListener('scroll', onScrollerScroll);
        freezeScroller(el);
      }
      lockedTop.clear();
      releaseScrollLock();
      frame.removeAttribute('data-imsg-focus');
      clearLift();
    };
  }, [frame, messageId, isOutgoing, showReactions, actions.length]);

  if (!box) return null;

  return createPortal(
    <div className="imsg-msg-focus" role="presentation" onClick={onClose}>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="imsg-msg-focus__dim"
      />
      <div
        className="imsg-msg-focus__chrome message-bubble"
        data-outgoing={isOutgoing ? 'true' : undefined}
        role="dialog"
        aria-modal="true"
        aria-label={optionsLabel}
        style={{
          top: Math.max(FRAME_INSET, box.top - topOffset),
          left: box.chromeLeft,
          width: box.chromeWidth,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {showReactions && reactions && onReact && (
          <div className="imsg-react-bar" role="group" aria-label={optionsLabel}>
            {reactions.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="imsg-react-bar__btn"
                onClick={() => onReact(emoji)}
              >
                {emoji}
              </button>
            ))}
            {onMoreReactions && (
              <button
                type="button"
                className="imsg-react-bar__more"
                aria-label={optionsLabel}
                onClick={onMoreReactions}
              >
                <Plus size={16} strokeWidth={2.6} />
              </button>
            )}
          </div>
        )}
        <div
          className="imsg-msg-focus__slot"
          style={{ height: box.height }}
          aria-hidden="true"
        />
        <motion.div
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.14 }}
          className="imsg-msg-menu"
          style={{ width: box.menuWidth, alignSelf: 'flex-start' }}
        >
          {actions.map((action) => (
            <button
              key={action.key}
              type="button"
              className={[
                'imsg-msg-menu__row',
                action.danger ? 'imsg-msg-menu__row--danger' : '',
                action.sepBefore ? 'imsg-msg-menu__row--sep' : '',
              ].filter(Boolean).join(' ')}
              onClick={action.onClick}
            >
              {action.icon}
              <span>{action.label}</span>
            </button>
          ))}
        </motion.div>
      </div>
    </div>,
    frame,
  );
}
