/**
 * Page fonts for the Notes-style `/compose` editor.
 * System stacks only — readable on every phone without extra downloads.
 * Applied to the whole writing canvas via `--notes-font`.
 *
 * Must stay clear of the product-face denylist in typographyAudit.test.ts
 * (no second UI webfonts; Inter remains the platform face via --font-sans).
 */

export type ComposeEditorFont = {
  id: string;
  /** i18n key for the menu label. */
  labelKey: string;
  /** Fallback English / Portuguese label. */
  labelFallback: string;
  /** CSS font-family stack. */
  family: string;
};

export const COMPOSE_EDITOR_FONTS: readonly ComposeEditorFont[] = [
  {
    id: 'system',
    labelKey: 'composeFontSystem',
    labelFallback: 'Sistema',
    family: 'var(--font-sans), system-ui, -apple-system, "Segoe UI", sans-serif',
  },
  {
    id: 'rounded',
    labelKey: 'composeFontRounded',
    labelFallback: 'Arredondada',
    family: 'ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", system-ui, sans-serif',
  },
  {
    id: 'serif',
    labelKey: 'composeFontSerif',
    labelFallback: 'Serifada',
    family: 'ui-serif, Georgia, "Times New Roman", Times, serif',
  },
  {
    id: 'classic',
    labelKey: 'composeFontClassic',
    labelFallback: 'Clássica',
    family: 'Palatino, "Palatino Linotype", "Book Antiqua", Georgia, serif',
  },
  {
    id: 'news',
    labelKey: 'composeFontNews',
    labelFallback: 'Notícia',
    family: '"New York", Baskerville, Georgia, "Times New Roman", serif',
  },
  {
    id: 'humanist',
    labelKey: 'composeFontHumanist',
    labelFallback: 'Humanista',
    family: 'Optima, Candara, "Segoe UI", "Trebuchet MS", system-ui, sans-serif',
  },
  {
    id: 'slab',
    labelKey: 'composeFontSlab',
    labelFallback: 'Bloco',
    family: 'Rockwell, "Courier New", Georgia, serif',
  },
  {
    id: 'mono',
    labelKey: 'composeFontMono',
    labelFallback: 'Monoespaço',
    family: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
  },
] as const;

export type ComposeEditorFontId = (typeof COMPOSE_EDITOR_FONTS)[number]['id'];

export const DEFAULT_COMPOSE_EDITOR_FONT_ID: ComposeEditorFontId = 'system';

export function composeEditorFont(id: string | null | undefined): ComposeEditorFont {
  return COMPOSE_EDITOR_FONTS.find((f) => f.id === id) ?? COMPOSE_EDITOR_FONTS[0];
}

export function isComposeEditorFontId(value: unknown): value is ComposeEditorFontId {
  return typeof value === 'string' && COMPOSE_EDITOR_FONTS.some((f) => f.id === value);
}
