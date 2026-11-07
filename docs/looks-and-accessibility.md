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
  HIMMIH Business and HIMMIH Ads show the same four looks and **always follow the account** (below).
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

## HIMMIH Business and HIMMIH Ads (2026-11-07)

The owner: "Implementar também todos modos para funcionar no business e no ads"; "Os modos do business e do
ads devem obrigatoriamente seguir sempre o modo da conta do usuario"; Acessibilidade too.

- **The look follows the account.** immitrip.com passes it on the handoff link (`?theme=`, all four looks),
  then each product re-reads it at every load and whenever its tab comes back into view (at most every
  15 s): Business from `business_bootstrap`, Ads from `ads_account_preferences`. A look chosen in Business or
  Ads is saved to the account (`business_set_preferences`, `ads_set_account_theme`) — so it changes on
  immitrip.com too, which re-reads the profile when its tab comes back into view (at most once a minute).
  Migration: `supabase/migrations/20261107100000_looks_business_ads.sql` (suite: `looks_business_ads.sql`).
- **Where:** two pages in each product, as on immitrip.com (the owner: "Acessibilidade deve ficar mesmo na
  página acessibilidade") — **Aparência** (`/appearance`, the four looks) and **Acessibilidade**
  (`/accessibility`, Visão and reduce motion), both in the account menu (Business) / user menu (Ads) and linked
  from Ads › Settings. Business also has the four look buttons on the wide-screen rail; the landing pages'
  button goes through the four looks.
- **Shared parts:** `src/looks/LooksSettings.tsx` + `looks.css` (`LooksPicker` for Aparência, `VisionSettings` for Acessibilidade), with each product's
  words and colours; `src/looks/vision.css` holds the `data-*` switches both stylesheets import.
- **Colours:** `business.css` / `ads.css` carry `--biz-*` / `--ads-*` for Pink, Preto e branco and high contrast
  (dark, light, Pink, mono), the same values as immitrip.com.
- **Text size:** every Tailwind text size and every stylesheet size in Business and Ads is
  `calc(size * var(--a11y-text, 1))`; one-off sizes are `fs-N`.
- Visão is kept per device and per site (business.immitrip.com and ads.immitrip.com are other origins).

## Ajuste padrão para a visão and the way there (2026-11-07)

The owner: "na aparência … vai mostrar um botão para abrir acessibilidade, explicando se o usuario necessita
ajuste para a visão"; "um ajuste padrão de acessibilidade adequada … sem necessidade de ajustar manualmente,
se optar"; "se mexer, pode clicar no botão REPOR AJUSTE PADRÃO".

- **Aparência** (immitrip.com, Business, Ads) ends with "Precisa de ajuste para a visão?", a line on what
  Acessibilidade offers, and **Abrir Acessibilidade**.
- **Acessibilidade** starts with **Ajuste padrão para a visão**: one switch, off until the member opts in, that
  sets text at 150%, reading spacing and high contrast (`VISION_PRESET`, `applyVisionPreset`). Once the member
  changes any of the three, **REPOR AJUSTE PADRÃO** appears and puts the default back; switching the default
  off returns to the platform's own sizes and contrast (`clearVisionPreset`). Kept on the device, like the rest.
- Every button and heading on immitrip.com scales with the text size too (index.css `#root button`, `h1`–`h6`
  and the form sizes were the last fixed sizes).
