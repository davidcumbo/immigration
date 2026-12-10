/**
 * Solid editor backgrounds for the Notes-style publication composer.
 * Chosen from the top ⋯ menu and painted on the whole `/compose` page.
 * Distinct from Canva photo covers (`background_id`), which are picked after writing.
 *
 * Every fill ships with a body colour that clears WCAG AA on that background
 * (relative luminance → white or near-black).
 */

function channel(hex: string, i: number): number {
  return parseInt(hex.slice(i, i + 2), 16) / 255;
}

function relativeLuminance(hex: string): number {
  const raw = hex.replace('#', '');
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(channel(raw, 0)) + 0.7152 * lin(channel(raw, 2)) + 0.0722 * lin(channel(raw, 4));
}

function pairForBg(bg: string): Pick<ComposeEditorColor, 'fg' | 'muted' | 'swatch'> {
  const light = relativeLuminance(bg) > 0.45;
  return light
    ? { fg: '#111113', muted: 'rgba(17,17,19,0.45)', swatch: bg }
    : { fg: '#FFFFFF', muted: 'rgba(255,255,255,0.45)', swatch: bg };
}

function swatch(id: string, bg: string): ComposeEditorColor {
  return { id, bg, ...pairForBg(bg) };
}

export type ComposeEditorColor = {
  id: string;
  /** Fill for the whole editor page. */
  bg: string;
  /** Body/prose colour that clears WCAG AA on `bg`. */
  fg: string;
  /** Muted placeholder / secondary on `bg`. */
  muted: string;
  /** Swatch chip in the ⋯ colour list. */
  swatch: string;
};

/** 32 readable page fills — owner asked for more than 30 eligible letter/background pairs. */
export const COMPOSE_EDITOR_COLORS: readonly ComposeEditorColor[] = [
  // Locked mode defaults (tests + opening fill)
  swatch('black', '#000000'),
  swatch('blue', '#0B2F6B'),
  swatch('gray', '#E9E9E6'),
  swatch('pink', '#F5A8C8'),
  swatch('yellow', '#F5E6A8'),
  swatch('green', '#1B4D3E'),
  swatch('purple', '#3B1F5E'),
  // Extended palette
  swatch('navy', '#071A3D'),
  swatch('ocean', '#0A4D68'),
  swatch('teal', '#0F5C5C'),
  swatch('forest', '#143D2B'),
  swatch('olive', '#3D4A1F'),
  swatch('moss', '#2F4F3A'),
  swatch('wine', '#5C1A2E'),
  swatch('burgundy', '#4A0E1F'),
  swatch('rust', '#8B3A1A'),
  swatch('terracotta', '#A04A3A'),
  // Midtones darkened/lightened so paired letters clear WCAG AA (≥ 4.5).
  swatch('coral', '#B84A3A'),
  swatch('peach', '#F2C4A6'),
  swatch('sand', '#E8D9C0'),
  swatch('cream', '#F7F1E3'),
  swatch('ivory', '#FFFEF7'),
  swatch('slate', '#2C3340'),
  swatch('steel', '#4A5568'),
  swatch('lavender', '#C5B4E3'),
  swatch('lilac', '#5A3A7A'),
  swatch('indigo', '#2A1F6B'),
  swatch('sky', '#1A5A7A'),
  swatch('mint', '#A8E0C8'),
  swatch('sage', '#B8C9A9'),
  swatch('rose', '#8B2048'),
  swatch('magenta', '#6B1F4A'),
] as const;

export type ComposeEditorColorId = (typeof COMPOSE_EDITOR_COLORS)[number]['id'];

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

/** Contrast ratio of the paired fg on bg — used by contract tests (WCAG AA body ≥ 4.5). */
export function composeEditorContrastRatio(color: ComposeEditorColor): number {
  const L1 = relativeLuminance(color.bg);
  const fgHex = color.fg === '#FFFFFF' || color.fg.toLowerCase() === '#fff' ? '#FFFFFF' : '#111113';
  const L2 = relativeLuminance(fgHex);
  const lighter = Math.max(L1, L2);
  const darker = Math.min(L1, L2);
  return (lighter + 0.05) / (darker + 0.05);
}
