/**
 * Ultra-black heavy + inside every accent create disc (sequence invite, events
 * create). Hard-coded #000000 in every look — never accent-text tokens (blue in
 * Escuro, deep blue in Claro). Filled bars, not a Lucide stroke (owner, 2026-12-06).
 */
export function CreateCirclePlus({ size = 36 }: { size?: number }) {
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
      {/* Vertical + horizontal — thick rounded bars (~7/24 of the glyph). */}
      <rect x="8.5" y="2.75" width="7" height="18.5" rx="3.5" />
      <rect x="2.75" y="8.5" width="18.5" height="7" rx="3.5" />
    </svg>
  );
}
