import { Plus } from 'lucide-react';

/**
 * Thick plus inside every accent create circle — same weight as the Home create
 * control (owner, 2026-10-30 / 2026-12-06). Use inside a blue `.…-create-*-icon` disc.
 */
export function CreateCirclePlus({ size = 22 }: { size?: number }) {
  return <Plus size={size} strokeWidth={4.5} aria-hidden="true" />;
}
