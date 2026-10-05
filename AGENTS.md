# Styling and Branding Guidelines

Always respect the following design instructions to maintain a cohesive, professional visual identity:

- **Primary Colors**:
  - Main Accent Color: Twitter/X Blue (`#1d9bf0`) and Hover Blue (`#1a8cd8`).
  - Text & Lettering: High-contrast Crisp White (`#ffffff`) and soft slate gray (`#818384` / `#d7dadc`) for secondary content.
  - Backgrounds: Ultra-dark, flat dark mode — pure black canvas (`#000000`) and `#131315` cards, with
    recessed fields at `#0A0A0B` and `#34353A` borders. The SAME in HIMMIH, HIMMIH Business and HIMMIH Ads
    (owner's rule, 2026-10-05: Business and Ads "devem ser ultra escura como da HIMMIH social"); the values
    live in `src/index.css`, `src/business/business.css` and `src/ads/ads.css` and must stay in step.

- **No Shining/Glowing Colors**:
  - **No Yellow/Gold**: Do not use any yellow or gold colors, indicators, or highlights.
  - **No Red — except error and warning messages**: Do not use red highlights, accents, buttons or decoration.
    **Error and warning messages are ALWAYS red** (owner's rule, 2026-10-05): validation errors, failed
    actions, alerts and warnings use red text, icons and borders — never a red fill or tint. Use the tokens,
    never a raw colour: `text-error` / `border-error` (HIMMIH, `--color-error`), `text-biz-danger`
    (Business), `text-ads-danger` (Ads) — `#ff5a5f` on dark backgrounds, `#c81e1e` on light (AA contrast).
    HIMMIH's `--color-danger` is NOT this: it means "destructive action" and stays grey.
  - **No Colorful Gradients or Neon Glows**: Do not use multi-color gradients (such as green-to-blue, purple-to-indigo) or glowing colored drop-shadows.

- **Contrast Rules**:
  - Always ensure a professional, highly readable contrast between black text and blue backgrounds (`#1d9bf0`). All lettering/icons on blue backgrounds must be black (`text-black`).
  - Use thick, bold weights (`font-bold`, `font-black`) for letters above the blue accent color to guarantee readability.

# Security Inheritance

- Treat every text field, chat, comment, review, rich-text block, link, AI prompt,
  upload, and API payload as untrusted.
- Reuse `src/lib/textSecurity.ts`, `src/lib/sanitize.ts`, and
  `src/lib/safeUrl.ts`; do not create local bypasses or duplicate weaker validators.
- New Worker JSON bodies must use `readBoundedJson`. New rich HTML sinks require
  sanitization at the render boundary and a regression test.
- New public Supabase tables must remain fail-closed under RLS and receive explicit
  least-privilege policies before client access. The database event trigger
  automatically attaches text/link validation to new or altered text columns.
- Run `npm run security:check`, lint, tests, and the production build before deploy.
- Do not weaken global CSP, validation limits, authentication, rate limits, upload
  signature checks, or the security gate to make a feature pass.
