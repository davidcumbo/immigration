/**
 * Ultra-black + inside every accent create disc (sequence invite, events create).
 * Hard-coded #000000 in every look — never accent-text tokens. Filled bars, not a
 * Lucide stroke (owner, 2026-12-06). Arms run nearly edge-to-edge; thickness is
 * deliberately a bit lighter than the first ultra-heavy cut (owner, 2026-12-06).
 */
export function CreateCirclePlus({ size = 40 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      // Inline + attribute so theme CSS cannot recolour the arms in any look.
      fill="#000000"
      style={{ fill: '#000000', color: '#000000' }}
    >
      {/* Slimmer arms (~5/24), longer span (~21/24) so the + reads taller/wider. */}
      <rect x="9.5" y="1.5" width="5" height="21" rx="2.5" />
      <rect x="1.5" y="9.5" width="21" height="5" rx="2.5" />
    </svg>
  );
}
