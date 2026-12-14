/**
 * Body size steps for the Notes `/compose` Aa panel.
 * Typeface stays the platform system stack — only size is choosable.
 */

export type ComposeEditorSize = {
  id: string;
  /** Short chip label (S / M / L / XL). */
  label: string;
  /** CSS font-size for the writing canvas. */
  rem: string;
};

export const COMPOSE_EDITOR_SIZES: readonly ComposeEditorSize[] = [
  { id: 'sm', label: 'S', rem: '1rem' },
  { id: 'md', label: 'M', rem: '1.1875rem' },
  { id: 'lg', label: 'L', rem: '1.5rem' },
  { id: 'xl', label: 'XL', rem: '1.875rem' },
] as const;

export type ComposeEditorSizeId = (typeof COMPOSE_EDITOR_SIZES)[number]['id'];

export const DEFAULT_COMPOSE_EDITOR_SIZE_ID: ComposeEditorSizeId = 'md';

export function composeEditorSize(id: string | null | undefined): ComposeEditorSize {
  return COMPOSE_EDITOR_SIZES.find((s) => s.id === id) ?? COMPOSE_EDITOR_SIZES[1];
}

export function isComposeEditorSizeId(value: unknown): value is ComposeEditorSizeId {
  return typeof value === 'string' && COMPOSE_EDITOR_SIZES.some((s) => s.id === value);
}
