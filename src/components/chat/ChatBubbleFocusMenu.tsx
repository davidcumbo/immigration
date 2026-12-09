import React, { useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import './chatBubbleFocus.css';

const REACT_BAR_H = 56;
/* Small air between pill ↔ bubble and bubble ↔ menu (reference floating stack). */
const FOCUS_GAP = 14;

export type ChatBubbleFocusAction = {
  key: string;
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
};

/**
 * Focus chrome shared by group topic chat and DMs: dim blur, optional reaction
 * pill above the bubble, action list under it. Measures the (clamped) bubble
 * so the menu width matches the card.
 */
export function ChatBubbleFocusMenu({
  messageId,
  frame,
  isOutgoing,
  onClose,
  optionsLabel,
  reactions,
  onReact,
  actions,
}: {
  messageId: string;
  frame: HTMLElement;
  isOutgoing: boolean;
  onClose: () => void;
  optionsLabel: string;
  reactions?: readonly string[];
  onReact?: (emoji: string) => void;
  actions: ChatBubbleFocusAction[];
}) {
  const [box, setBox] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const showReactions = Boolean(reactions?.length && onReact);
  const topOffset = showReactions ? REACT_BAR_H + FOCUS_GAP : 0;

  useLayoutEffect(() => {
    const measure = () => {
      const bubble = frame.querySelector(`[data-message-id="${messageId}"] .imsg-bubble`) as HTMLElement | null;
      if (!bubble) return;
      const fr = frame.getBoundingClientRect();
      const br = bubble.getBoundingClientRect();
      /* Menu width matches the (possibly clamped) bubble — same width as the card. */
      const width = Math.min(Math.max(br.width, 160), fr.width - 16);
      const left = isOutgoing
        ? br.right - fr.left - width
        : br.left - fr.left;
      setBox({
        top: br.top - fr.top,
        left: Math.max(8, left),
        width,
        height: br.height,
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
        role="dialog"
        aria-modal="true"
        aria-label={optionsLabel}
        style={{
          top: Math.max(8, box.top - topOffset),
          left: box.left,
          width: box.width,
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
          </div>
        )}
        <div
          className="imsg-msg-focus__slot"
          style={{ height: box.height + FOCUS_GAP }}
          aria-hidden="true"
        />
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="imsg-msg-menu"
        >
          {actions.map((action) => (
            <button
              key={action.key}
              type="button"
              className={
                action.danger
                  ? 'imsg-msg-menu__row imsg-msg-menu__row--danger'
                  : 'imsg-msg-menu__row'
              }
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
