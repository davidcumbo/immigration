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

## The audit of every look (2026-11-07)

The owner: "Será que todos modos estão perfeitos em todas páginas da plataforma? … Verifica isso
detalhadamente". A headless pass over the public pages and the signed-in ones (feed with real-looking posts,
profile, messages, notifications, every Settings screen, groups, journeys, wallet…) in the four looks, high
contrast and text at 200%, measuring the contrast of every visible word against what is really behind it,
cut-off text, overlapping lines and sideways scrolling. What it changed:

- **Words in the accent** have their own token, `--theme-accent-text` (Tailwind's `--text-color-accent`, so
  `text-accent` and every variant of it read it; stylesheets write `color: var(--color-accent-text)`). It is
  the accent itself where that reads at 4.5:1 (Escuro, Preto e branco), a deeper shade where it does not —
  Claro `#0a6aad` (the blue is 3:1 on white), Pink `#B0125F`, high contrast `#0A55A3` / `#8E0E4B` (7:1+). Fills,
  borders and rings keep `--color-accent`, so buttons stay the brand colour with black words. Hover:
  `--theme-accent-text-hover`. Grounds that are black in every look — dark glass and `[data-always-dark]`
  (the Shorts card, story and Short adverts, the publicity viewer, the camera) — put the accent itself back
  (`src/components/ui/surface.css`). Tested in `themeModes.test.ts` for all eight looks.
- **Pages that ignored the look**: Descobrir pessoas and Descobrir comunidades were fixed dark (`#1a1a1b`),
  so in Claro and Pink their headings were dark on dark; they follow the tokens now (and pure black in Escuro,
  as AGENTS.md asks). The crash screen too. Words written in the theme's colour on grounds that are always
  black (the publicity viewer's caption, the upload spinner, the stay's photo placeholder) are white.
- **Messages** has its own iOS palette: it now has Pink and high contrast blocks, a secondary grey that reads
  on white (`#6c6c70`, 5.2:1), black words and arrow on the accent (links in a sent bubble, the send button,
  the badge), links in a received bubble in the accent-text colour, the platform's error red for a failed
  message, and line heights that grow with the text size.
- **Text size everywhere**: the responsive variants (`sm:text-sm`, `md:text-lg`…) and fixed line heights
  (`leading-3` … `leading-10`) now scale too (index.css `@theme`); before, a tablet or computer kept those at
  100%. The suggestion cards' `clamp()` sizes scale as well.

- **The dashboard kit** (`src/dashboard/`: the Business dashboard, the specialist's panel, the staff console, Ads'
  billing tabs): in the light theme its secondary grey was 3.2–3.7:1 and its green and red chips 2.8–3.8:1; they
  are `#66666d`, `#0e6b38` and `#ad242a` now (5:1 and more). Words on the orange are black (6.9:1; white was 3:1).
  It has a Pink palette (rose and plum; orange, green and red keep their meaning) and high contrast on each look.
- **Faded secondary words**: `text-muted-foreground` with an extra `opacity-50…80` (or `/70`) fell under 4.5:1
  (the stay's empty search, its "Anunciante" and Sim/Não, the terms gate's note, the poll's counter); the muted
  colour is already the quiet one, so the extra fading is gone.
- **Abrir Acessibilidade** in Business and Ads could not shrink, so at 200% text it pushed the page sideways on
  a phone; it wraps now (and so does immitrip.com's).

- **Words on a photo** (the owner's screenshot: a post cover's title, "VISITE ANGOLA", dark on the photo in Claro).
  `.ui-row-title` (surface.css) and every heading inside `<main>` (index.css) paint the theme's text colour from
  outside Tailwind's layers, so a plain `text-white` lost to them: dark words on the photo's dark scrim in Claro
  and Pink, invisible. Fixed with `!text-white` on the post cover's title and the blog article's title; the
  journey card's panel (a card inside a card, which surface.css makes transparent) is now a frosted dark veil
  with white words in every look; the publicity tiles write white. The audit now compares every word drawn on a
  photo across the looks — a word on a photo must not change colour with the look — and
  `src/lib/textOverPhotos.test.ts` keeps these in place.

Checked and left as they are (not faults): the profile's words are white over its cartaz photo in every look
by design; carousel slides off to the side; visually hidden tab names; the active tab of the dashboard and of the sign-in switch (its pill is drawn behind
it); post slides keep their author-chosen
colours (contrast guaranteed by `slideThemes.ts`). The "Pc" coin symbol (`CoinAmount`) is deliberately small
and faint (~3:1) and appears on the payment screens, which this change does not touch.

## Proof (2026-11-07)

- **Every Canvas template under a post cover's title, in every look**: the 191 templates × the four looks × the
  three positions of the words (top, centre, bottom) — 2,292 covers drawn by the real `PostCoverView` at the
  feed card's size. The title is white in all of them, as the browser computes it; and the contrast was measured
  from the screen's own pixels (each cover photographed with its words and without them, every pixel of the
  letters compared with the photo and scrim right behind it). The lowest tenth percentile is 4.74:1 (words
  centred), 9.89:1 at the top and 12.08:1 at the bottom — all above 4.5:1. Contact sheets of the 191 covers per
  look were sent to the owner.
- How to repeat it: a throwaway page that renders every template with `PostCoverView` (never committed), a
  Playwright pass per look and position, the two screenshots per cover and the pixel comparison.
- **Every route, signed in**: the 83 routes of `src/App.tsx` in the 9 combinations (the four looks; Escuro, Claro
  and Pink with high contrast; Pink at 200% with reading spacing; Escuro at 200%) — the contrast of every visible
  word against what is really behind it, cut and overlapping text, sideways scroll, and a picture of each page in
  the four looks. A detail page opened with a made-up id is seen in its empty or "not found" state.
- **Every modal**: every button of 31 routes pressed (never one that deletes, leaves, blocks or reports), 44
  windows, sheets and menus found, each reopened in the 9 combinations and measured inside. What it found, fixed:
  - the menu's quiet "Sair" was 3.6–3.8:1 in Claro and Pink (`--cc-text-dim` 0.64 → 0.8; the full ink in high
    contrast; `menuWords.test.ts`);
  - the Notificações filter wrote its chosen option in blue on a glass disc: under 3:1 in Escuro, Preto e branco
    and high contrast. The chosen option is now its blue frame and the check, its words the ink;
  - Publicar Alojamento's two switches sat on `bg-border` — 2.9–3.5:1 in high contrast, where the border is a strong
    line colour. Boxes with words are `bg-surface-2` now (`borderFills.test.ts`); hover fills of that colour, and the
    dialogs (they were still glass), are handled for high contrast in `src/index.css`;
  - the journey's share card (always dark) wrote "Jornada Interativa" in the raw accent: 3.8–4.1:1 in Pink and
    Claro with high contrast. Accent words on a black ground take `--theme-accent-on-dark` now
    (`themeModes.test.ts`); "Recomendado" over the cover photo is white on a dark scrim.
  After the fix: no finding in Claro, Pink or any high-contrast look. In Escuro and Preto e branco the probe still
  flags words on translucent glass and the emoji of the reaction bar, which it cannot composite; each was checked on
  a picture. The location question (it opens over the map) was measured on its pixels instead: 4.8:1 at the lowest,
  in Claro. "Guardado" and "Guardar em" (they open from a save, not a button) were opened that way and measured.
