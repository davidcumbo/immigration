import panfiloAvatarSrc from '../assets/images/panfilo-avatar.webp';
import { cn } from '../lib/utils';

interface PanfiloAvatarProps {
  className?: string;
  alt?: string;
}

/**
 * Panfilo.ai's face across the platform — the chats' header and answers, the typing indicator,
 * the journey and relocation cards, the Programas tab.
 *
 * The portrait the owner chose (2026-10-30), cropped round the face to 256×256 WebP (under 8 KB):
 * one file, bundled and cached with the app, so every place updates together and nothing is
 * fetched per message. To change it, replace src/assets/images/panfilo-avatar.webp.
 */
export function PanfiloAvatar({ className, alt = 'Panfilo.ai' }: PanfiloAvatarProps) {
  return (
    <img
      src={panfiloAvatarSrc}
      alt={alt}
      width={256}
      height={256}
      decoding="async"
      draggable={false}
      className={cn('object-cover shrink-0 rounded-full', className)}
    />
  );
}
