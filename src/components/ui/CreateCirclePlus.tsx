/**
 * Ultra-black heavy + inside every accent create disc (sequence invite, events
 * create). Hard-coded #000000 so Escuro/Claro accent-text tokens cannot wash it
 * out (those tokens are blue / deep blue — blue-on-blue looked empty).
 * Filled bars read heavier than a Lucide stroke on the blue disc (owner, 2026-12-06).
 */
export function CreateCirclePlus({ size = 30 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="#000000"
      focusable="false"
    >
      {/* Vertical + horizontal arms — thick rounded bars, not a thin stroke glyph. */}
      <rect x="9.25" y="3.5" width="5.5" height="17" rx="2.75" />
      <rect x="3.5" y="9.25" width="17" height="5.5" rx="2.75" />
    </svg>
  );
}
