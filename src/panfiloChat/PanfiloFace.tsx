import panfiloAvatarSrc from '../assets/images/panfilo-avatar.webp';

/**
 * Panfilo.ai's face in the shared chat (src/panfiloChat): the same portrait file as the platform's
 * PanfiloAvatar (src/components/PanfiloAvatar.tsx), without the social shell's helpers, so HIMMIH
 * Business draws the same chat. Plain CSS (`.pf-face`, `.pf-face--32` in panfiloChat.css), never a
 * utility class: HIMMIH Business's own Tailwind build does not scan this folder.
 */
export function PanfiloFace({ className, alt = 'Panfilo.ai' }: { className?: string; alt?: string }) {
  return (
    <img
      src={panfiloAvatarSrc}
      alt={alt}
      width={256}
      height={256}
      decoding="async"
      draggable={false}
      data-testid="panfilo-avatar"
      className={['pf-face', className].filter(Boolean).join(' ')}
    />
  );
}
