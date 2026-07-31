import panfiloAvatarSrc from '../assets/images/panfilo-avatar.svg';
import { cn } from '../lib/utils';

interface PanfiloAvatarProps {
  className?: string;
  alt?: string;
}

/**
 * Panfilo.ai's face across the platform — chat bubbles, typing indicators, journey
 * cards, everywhere the old Sparkles/Bot icon used to stand in for "the AI".
 *
 * This is currently a placeholder illustration. To swap in the real Panfilo.ai
 * portrait, replace src/assets/images/panfilo-avatar.svg (or repoint the import
 * below to a .png/.jpg) — every call site updates automatically.
 */
export function PanfiloAvatar({ className, alt = 'Panfilo.ai' }: PanfiloAvatarProps) {
  return (
    <img
      src={panfiloAvatarSrc}
      alt={alt}
      className={cn('object-cover shrink-0 rounded-full', className)}
    />
  );
}
