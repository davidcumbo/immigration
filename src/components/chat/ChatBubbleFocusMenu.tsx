import React, { useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { Plus } from 'lucide-react';
import './chatBubbleFocus.css';

/* Reference stack: compact pill, bubble, then a sheet sharing the bubble’s edge. */
const REACT_BAR_H = 44; /* matches .imsg-react-bar min-height */
const PILL_TO_BUBBLE_GAP = 8;
const BUBBLE_TO_MENU_GAP = 5;
/* Sheet may be a little wider than the bubble; extra grows away from the curl. */
/* Sheet width tracks the bubble — reference keeps the same leading edge and width. */
const CHROME_OVERSHOOT = 0;
const CHROME_MIN_WIDTH = 0;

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
 * above the bubble, action sheet under it. Pill is content-sized; sheet shares
 * the bubble’s leading edge and may be slightly wider.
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
  /** Trailing “+” on the reaction pill (reference). */
  onMoreReactions?: () => void;
  actions: ChatBubbleFocusAction[];
}) {
  const [box, setBox] = useState<{
    top: number;
    height: number;
    chromeLeft: number;
    chromeWidth: number;
  } | null>(null);
  const showReactions = Boolean(reactions?.length && onReact);
  const topOffset = showReactions ? REACT_BAR_H + PILL_TO_BUBBLE_GAP : 0;

  useLayoutEffect(() => {
    const measure = () => {
      const bubble = frame.querySelector(`[data-message-id="${messageId}"] .imsg-bubble`) as HTMLElement | null;
      if (!bubble) return;
      const fr = frame.getBoundingClientRect();
      const br = bubble.getBoundingClientRect();
      const bubbleWidth = Math.min(Math.max(br.width, 120), fr.width - 16);
      const chromeWidth = Math.min(
        Math.max(bubbleWidth + CHROME_OVERSHOOT, CHROME_MIN_WIDTH, bubbleWidth),
        fr.width - 16,
      );
      /* Hang the sheet from the bubble’s leading edge (curl side stays flush). */
      let chromeLeft = isOutgoing
        ? br.right - fr.left - chromeWidth
        : br.left - fr.left;
      chromeLeft = Math.max(8, Math.min(chromeLeft, fr.width - chromeWidth - 8));
      setBox({
        top: br.top - fr.top,
        height: br.height,
        chromeLeft,
        chromeWidth,
      });
    };
    // Clamp CSS applies with --focus; measure again after paint so the slot
    // uses the ellipsis height, not the full long message.
    measure();
    const raf = window.requestAnimationFrame(() => measure());
    window.addEventListener('resize', measure);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', measure);
    };
  }, [frame, messageId, isOutgoing]);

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
          top: Math.max(8, box.top - topOffset),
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
          style={{ height: box.height + BUBBLE_TO_MENU_GAP }}
          aria-hidden="true"
        />
        <motion.div
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.14 }}
          className="imsg-msg-menu"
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
