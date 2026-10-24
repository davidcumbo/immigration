import { cn } from '../lib/utils';
import './verifiedBadge.css';

/**
 * The verification seal — one mark for every place a verified specialist appears: the profile
 * avatar, the directory cards, the feed, posts, services and the Professional Hub.
 *
 * In blue it means one thing only: HIMMIH reviewed who is behind the page and approved it
 * (src/lib/specialistVerification.ts). The rosette is the HIMMIH blue with a black, heavy check
 * (AGENTS.md: lettering and icons on the blue are black). It sizes with the text beside it
 * (1.1em) unless given a size, so a name of any size carries a seal in proportion.
 *
 * `unverified` draws the same seal in grey: a specialist's profile always carries it, and it turns
 * blue once the verification is approved (the owner, 2026-10-24).
 * `ring` draws a dark outline round the rosette, to lift it off a photo (the profile avatar).
 */
// The rosette: eight arcs of radius 4 round a 24-unit box (the shape of lucide's badge-check,
// filled), so it reads as a seal at 12px and at 48px alike.
const SEAL_PATH = 'M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z';
const CHECK_PATH = 'm8.6 12.1 2.4 2.4 4.4-4.6';

export function VerifiedBadge({ label, size, ring = false, unverified = false, className }: {
  /** What a screen reader says ("Verificado"). Without it the seal is decorative (the text beside it says so). */
  label?: string;
  size?: number | string;
  ring?: boolean;
  unverified?: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size ?? '1.1em'}
      height={size ?? '1.1em'}
      className={cn('verified-badge', ring && 'verified-badge--ring', unverified && 'verified-badge--unverified', className)}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {label && <title>{label}</title>}
      <path className="verified-badge-seal" d={SEAL_PATH} />
      <path className="verified-badge-check" d={CHECK_PATH} />
    </svg>
  );
}
