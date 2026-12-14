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

/**
 * Mode grounds (must match `src/index.css` / `THEME_CHROME` page canvas):
 * Escuro/mono → #000000, Claro → #FFFFFF, Rosa → #FDE7F0.
 * Opening fill always picks one of these; ⋯ can still change to any swatch.
 */
export const COMPOSE_MODE_COLORS = {
  black: '#000000',
  gray: '#FFFFFF',
  pink: '#FDE7F0',
} as const;

/** 32 readable page fills — owner asked for more than 30 eligible letter/background pairs. */
export const COMPOSE_EDITOR_COLORS: readonly ComposeEditorColor[] = [
  // Locked mode defaults (opening fill = mode page background)
  swatch('black', COMPOSE_MODE_COLORS.black),
  swatch('blue', '#0B2F6B'),
  swatch('gray', COMPOSE_MODE_COLORS.gray),
  swatch('pink', COMPOSE_MODE_COLORS.pink),
  swatch('blush', '#F5A8C8'),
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
 * Opening fill for `/compose` = the active mode's page background
 * (`--theme-background`). ⋯ can still change it afterwards.
 * Escuro/mono → black, Claro → white paper, Rosa → baby pink.
 */
export function composeEditorColorIdForDocument(root: HTMLElement = document.documentElement): ComposeEditorColorId {
  if (root.dataset.mode === 'pink') return 'pink';
  if (root.dataset.theme === 'light') return 'gray';
  return 'black';
}

/** Solid hex of the active mode page canvas — new Notes slides open on this fill. */
export function composeModeBackgroundHex(root: HTMLElement = document.documentElement): string {
  const id = composeEditorColorIdForDocument(root);
  if (id === 'pink') return COMPOSE_MODE_COLORS.pink;
  if (id === 'gray') return COMPOSE_MODE_COLORS.gray;
  return COMPOSE_MODE_COLORS.black;
}

/** Live `--theme-background` when the selected id is still the mode default. */
export function composeEditorColorForDocument(
  root: HTMLElement = document.documentElement,
  selectedId?: string | null,
): ComposeEditorColor {
  const modeId = composeEditorColorIdForDocument(root);
  const id = selectedId && isComposeEditorColorId(selectedId) ? selectedId : modeId;
  const base = composeEditorColor(id);
  if (id !== modeId || typeof getComputedStyle !== 'function') return base;
  const raw = getComputedStyle(root).getPropertyValue('--theme-background').trim();
  const bg = cssColorToHex(raw);
  if (!bg) return base;
  return { id, bg, ...pairForBg(bg) };
}

function cssColorToHex(value: string): string | null {
  if (!value) return null;
  if (/^#[0-9A-Fa-f]{6}$/.test(value)) return value;
  if (/^#[0-9A-Fa-f]{3}$/.test(value)) {
    const r = value[1];
    const g = value[2];
    const b = value[3];
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  const rgb = value.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
  if (!rgb) return null;
  const hex = (n: string) => Math.max(0, Math.min(255, Math.round(Number(n)))).toString(16).padStart(2, '0');
  return `#${hex(rgb[1])}${hex(rgb[2])}${hex(rgb[3])}`;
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
