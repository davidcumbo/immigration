# Looks and accessibility on immitrip.com

The owner asked for two more looks and a real accessibility system (2026-11-06): "Faça os modos PINK,
preto e branco e o sistema de acessibilidade".

## The four looks (Settings › Aparência)

| Look | `profiles.theme` | On `<html>` | What it is |
|---|---|---|---|
| Escuro | `dark` | `data-theme="dark"` | The platform's own dark theme. |
| Claro | `light` | `data-theme="light"` | The light (paper) theme. |
| Pink | `pink` | `data-theme="light" data-mode="pink"` | The light layout in rose: canvas `#FDE7F0`, cards `#FFF8FB`, accent `#D6337F` with black words, plum text `#4A1030`. |
| Preto e branco | `mono` | `data-theme="dark" data-mode="mono"` | The dark theme with every colour removed: `filter: grayscale(1)` on `<html>`, so photos, videos, stories, maps and adverts lose their colour on that screen only. |

- `src/lib/themeModes.ts` is the one mapping (look → base theme, mode, browser bar colour);
  `public/boot-splash.js` repeats it in plain JS so the first frame is right (`themeModes.test.ts` runs the
  script against it).
- The look follows the account (`profiles.theme`, widened by
  `supabase/migrations/20261106200000_profile_theme_pink_mono.sql`) and the device (`localStorage.theme`).
  HIMMIH Ads and Business only know dark/light: the handoff passes `baseTheme(...)`, and
  `business_bootstrap` already returns no theme for any other value.
- The menu's appearance tile cycles through the four (`nextTheme`).
- The previews in Settings are drawn from the same values (`appearancePalette.test.ts`).

## Settings › Acessibilidade › Visão

Kept on the device (like "reduce motion"), applied before the first paint by `startVisionPreferences()`:

- **Tamanho do texto** — 100%, 115%, 130%, 150%, 175%, 200%. Only the words change: every size on
  immitrip.com is `calc(size * var(--a11y-text, 1))` (`.text-*`, `fs-N`, the stylesheets' own sizes), so
  photos, icons and layouts keep their size and nothing scrolls sideways. Printing resets to 100%.
- **Espaço de leitura** — line height × 1.2 and WCAG 1.4.12's letter and word spacing.
- **Contraste alto** — near-black / soft-white grounds, stronger muted text and edges, solid surfaces instead
  of glass, underlined links in running text, a 3px focus ring. Works on every look. Also on while the
  operating system asks for more contrast (`prefers-contrast: more`).
- **Reduzir movimento** — as before (`src/lib/reduceMotion.ts`).

`src/lib/themeModes.test.ts` checks the WCAG ratios of Pink and of each high-contrast palette (text ≥ 4.5:1,
≥ 7:1 in high contrast; black on the accent ≥ 4.5:1; the error red on a card ≥ 4.5:1).

## Known limits

- At 175–200% on a narrow phone, a long word in a narrow box (e.g. "Português" in a two-column fact card)
  can break across lines; nothing is cut off and the page never scrolls sideways.
- Pinch-to-zoom stays limited by the viewport tag (as before); the text size setting is the in-app way to
  read larger.
- In Preto e branco the error messages are grey like everything else; they keep their ⚠ icon and wording.
