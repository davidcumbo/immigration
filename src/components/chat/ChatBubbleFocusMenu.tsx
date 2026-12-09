import React, { useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { Plus } from 'lucide-react';
import { acquireScrollLock } from '../../lib/scrollLock';
import './chatBubbleFocus.css';

/* Reference stack: pill (widest) → air → bubble → air → menu (slightly narrower). */
const REACT_BAR_H = 42;
/* Even open air between pill ↔ bubble ↔ sheet (reference ~12–14px). */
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
 * above the bubble, action sheet under it. The stack is centred in the chat
 * frame with a safe inset so nothing clips; the real bubble shifts with
 * `--imsg-focus-dx` to keep the leading edge under the sheet.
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
    const line = frame.querySelector(
      `[data-message-id="${messageId}"]`,
    ) as HTMLElement | null;

    frame.setAttribute('data-imsg-focus', 'true');
    /* Document + chat list stay still while options are open (professional focus). */
    const releaseScrollLock = acquireScrollLock('ChatBubbleFocusMenu');

    const clearShift = () => {
      if (!line) return;
      line.style.removeProperty('--imsg-focus-dx');
      line.style.removeProperty('--imsg-focus-dy');
    };

    /* Pin every messages scroller inside the chat frame — overflow alone is not
       enough: the elevated focus bubble sits above the dim and lives inside the
       list, so a drag there would still scroll without this freeze. */
    const scrollers = Array.from(
      frame.querySelectorAll<HTMLElement>('.imsg-messages, .topic-messages'),
    );
    const lockedTop = new Map<HTMLElement, number>();
    const freezeScroller = (el: HTMLElement) => {
      const top = lockedTop.get(el);
      if (top !== undefined && el.scrollTop !== top) el.scrollTop = top;
    };
    const onScrollerScroll = (event: Event) => {
      const el = event.currentTarget as HTMLElement;
      freezeScroller(el);
    };
    for (const el of scrollers) {
      lockedTop.set(el, el.scrollTop);
      el.addEventListener('scroll', onScrollerScroll);
    }

    /* Wheel / touch must not move the chat under the dim (iOS ignores overflow). */
    const blockFrameScroll = (event: Event) => {
      if (!event.cancelable) return;
      event.preventDefault();
    };
    frame.addEventListener('wheel', blockFrameScroll, { passive: false });
    frame.addEventListener('touchmove', blockFrameScroll, { passive: false });

    const measure = () => {
      const bubble = frame.querySelector(
        `[data-message-id="${messageId}"] .imsg-bubble`,
      ) as HTMLElement | null;
      if (!bubble || !line) return;

      /* Measure the real card at rest, then seat it under the chrome slot. */
      line.style.setProperty('--imsg-focus-dx', '0px');
      line.style.setProperty('--imsg-focus-dy', '0px');
      const fr = frame.getBoundingClientRect();
      const br = bubble.getBoundingClientRect();
      const naturalTop = br.top - fr.top;
      const naturalLeft = br.left - fr.left;

      /* Left-aligned stepped stack: pill may run farther right than the bubble. */
      const maxWidth = Math.max(120, fr.width - FRAME_INSET - RIGHT_INSET);
      /* Prefer stepped-under-bubble width, but never below MENU_MIN_WIDTH. */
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
      /* Slot top in frame coords — the real bubble must land here (dx + dy). */
      let top = naturalTop;
      const chromeTop = top - (showReactions ? REACT_BAR_H + PILL_TO_BUBBLE_GAP : 0);
      if (chromeTop < FRAME_INSET) {
        top = FRAME_INSET + (showReactions ? REACT_BAR_H + PILL_TO_BUBBLE_GAP : 0);
      } else if (chromeTop + stackH > fr.height - FRAME_INSET) {
        top = Math.max(
          FRAME_INSET + (showReactions ? REACT_BAR_H + PILL_TO_BUBBLE_GAP : 0),
          fr.height - FRAME_INSET - stackH + (showReactions ? REACT_BAR_H + PILL_TO_BUBBLE_GAP : 0),
        );
      }

      /* Move the real card with the stack so the menu never covers it. */
      const dx = chromeLeft - naturalLeft;
      const dy = top - naturalTop;
      line.style.setProperty('--imsg-focus-dx', `${dx}px`);
      line.style.setProperty('--imsg-focus-dy', `${dy}px`);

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
      clearShift();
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
