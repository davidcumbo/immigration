import React, { useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { Plus } from 'lucide-react';
import './chatBubbleFocus.css';

/* Reference stack: compact pill, bubble, then a sheet — always fully on-screen. */
const REACT_BAR_H = 44; /* matches .imsg-react-bar min-height */
const PILL_TO_BUBBLE_GAP = 8;
const BUBBLE_TO_MENU_GAP = 5;
/* Keep the floating stack clear of the screen edges (never clipped). */
const FRAME_INSET = 28;
/* Wide enough for six emoji + trailing “+” without hugging the margin. */
const CHROME_MIN_WIDTH = 268;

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
 * above the bubble, action sheet under it. The whole stack is centred in the
 * chat frame with a safe inset so nothing clips the screen edge; the real
 * bubble shifts with `--imsg-focus-dx` to stay under the sheet.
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
    const line = frame.querySelector(
      `[data-message-id="${messageId}"]`,
    ) as HTMLElement | null;

    const clearShift = () => {
      if (line) line.style.removeProperty('--imsg-focus-dx');
    };

    const measure = () => {
      const bubble = frame.querySelector(
        `[data-message-id="${messageId}"] .imsg-bubble`,
      ) as HTMLElement | null;
      if (!bubble || !line) return;

      /* Measure the unshifted bubble so we can compute a fresh centre each time. */
      line.style.setProperty('--imsg-focus-dx', '0px');
      const fr = frame.getBoundingClientRect();
      const br = bubble.getBoundingClientRect();

      const maxWidth = Math.max(120, fr.width - FRAME_INSET * 2);
      const chromeWidth = Math.min(
        Math.max(br.width, CHROME_MIN_WIDTH),
        maxWidth,
      );
      /* Always seat the stack in the horizontal centre of the frame. */
      let chromeLeft = (fr.width - chromeWidth) / 2;
      chromeLeft = Math.max(
        FRAME_INSET,
        Math.min(chromeLeft, fr.width - chromeWidth - FRAME_INSET),
      );

      const bubbleLeft = br.left - fr.left;
      const dx = chromeLeft - bubbleLeft;
      line.style.setProperty('--imsg-focus-dx', `${dx}px`);

      /* Keep the stack vertically inside the frame too. */
      const stackH =
        (showReactions ? REACT_BAR_H + PILL_TO_BUBBLE_GAP : 0) +
        br.height +
        BUBBLE_TO_MENU_GAP +
        220; /* menu estimate */
      let top = br.top - fr.top;
      const chromeTop = top - (showReactions ? REACT_BAR_H + PILL_TO_BUBBLE_GAP : 0);
      if (chromeTop < FRAME_INSET) {
        top = FRAME_INSET + (showReactions ? REACT_BAR_H + PILL_TO_BUBBLE_GAP : 0);
      } else if (chromeTop + stackH > fr.height - FRAME_INSET) {
        top = Math.max(
          FRAME_INSET + (showReactions ? REACT_BAR_H + PILL_TO_BUBBLE_GAP : 0),
          fr.height - FRAME_INSET - stackH + (showReactions ? REACT_BAR_H + PILL_TO_BUBBLE_GAP : 0),
        );
      }

      setBox({
        top,
        height: br.height,
        chromeLeft,
        chromeWidth,
      });
    };

    measure();
    const raf = window.requestAnimationFrame(() => measure());
    window.addEventListener('resize', measure);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', measure);
      clearShift();
    };
  }, [frame, messageId, isOutgoing, showReactions]);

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
