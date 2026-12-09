/**
 * Solid editor backgrounds for the Notes-style publication composer.
 * Chosen from the top ⋯ menu and painted on the whole `/compose` page.
 * Distinct from Canva photo covers (`background_id`), which are picked after writing.
 */
export type ComposeEditorColorId =
  | 'black'
  | 'blue'
  | 'gray'
  | 'pink'
  | 'yellow'
  | 'green'
  | 'purple';

export type ComposeEditorColor = {
  id: ComposeEditorColorId;
  /** Fill for the whole editor page. */
  bg: string;
  /** Body/prose colour that clears WCAG AA on `bg`. */
  fg: string;
  /** Muted placeholder / secondary on `bg`. */
  muted: string;
  /** Swatch chip in the ⋯ colour list. */
  swatch: string;
};

export const COMPOSE_EDITOR_COLORS: readonly ComposeEditorColor[] = [
  { id: 'black', bg: '#000000', fg: '#FFFFFF', muted: 'rgba(255,255,255,0.45)', swatch: '#000000' },
  { id: 'blue', bg: '#0B2F6B', fg: '#FFFFFF', muted: 'rgba(255,255,255,0.45)', swatch: '#0B2F6B' },
  { id: 'gray', bg: '#E9E9E6', fg: '#111113', muted: 'rgba(17,17,19,0.45)', swatch: '#E9E9E6' },
  { id: 'pink', bg: '#F5A8C8', fg: '#4A1030', muted: 'rgba(74,16,48,0.45)', swatch: '#F5A8C8' },
  { id: 'yellow', bg: '#F5E6A8', fg: '#3A2E00', muted: 'rgba(58,46,0,0.45)', swatch: '#F5E6A8' },
  { id: 'green', bg: '#1B4D3E', fg: '#FFFFFF', muted: 'rgba(255,255,255,0.45)', swatch: '#1B4D3E' },
  { id: 'purple', bg: '#3B1F5E', fg: '#FFFFFF', muted: 'rgba(255,255,255,0.45)', swatch: '#3B1F5E' },
] as const;

export const DEFAULT_COMPOSE_EDITOR_COLOR_ID: ComposeEditorColorId = 'black';

export function composeEditorColor(id: string | null | undefined): ComposeEditorColor {
  return COMPOSE_EDITOR_COLORS.find((c) => c.id === id) ?? COMPOSE_EDITOR_COLORS[0];
}

export function isComposeEditorColorId(value: unknown): value is ComposeEditorColorId {
  return typeof value === 'string' && COMPOSE_EDITOR_COLORS.some((c) => c.id === value);
}

/**
 * Opening fill for `/compose` from the active look (⋯ can still change it):
 * Escuro/mono → loaded blue, Claro → white-gray, Rosa → pink.
 */
export function composeEditorColorIdForDocument(root: HTMLElement = document.documentElement): ComposeEditorColorId {
  if (root.dataset.mode === 'pink') return 'pink';
  if (root.dataset.theme === 'light') return 'gray';
  return 'blue';
}
