# Version sync — GitHub · local · production

Owner's rule (2026-11-10): platform versions are controlled on **GitHub**. Local working
tree and production (Cloudflare Workers/Pages) must stay aligned with that tip.

- **1.0.0 is the first version of the entire platform** (declared 2026-11-10). Canonical
  record: `PLATFORM_VERSION.md`; keep `package.json` `"version"` identical.
- **Order for every shippable change:** (1) change locally → (2) commit, push, PR/merge on
  GitHub (bump/document version when it is a release) → (3) **always** deploy production from
  that GitHub commit in the same session → (4) confirm the live Worker/Pages version matches
  the git SHA and the site mounts (not a black empty `#root`). Never deploy uncommitted or
  unpushed code; never stop at “pushed” without deploy.
- **Web deploy smoke is mandatory:** `scripts/web-build-smoke.mjs` (wired into `pages:deploy`,
  `cf:deploy`, `build:web`) refuses a build without `VITE_SUPABASE_URL` / anon key /
  `VITE_TURNSTILE_SITE_KEY` in `.env` and refuses a `dist/` that does not embed them. A worktree
  without `.env` must not publish. After every web publish, run
  `node scripts/verify-turnstile-published.mjs` (and `--live` when checking production) — rule:
  `.cursor/rules/turnstile-deploy-verify.mdc` (alwaysApply).
- Do not leave shippable Worker/soak/capacity code only on disk or only on Cloudflare.
- Do not force-push `main` to overwrite remote history. If the three sites diverge, put the
  missing code on GitHub first, then redeploy from that tip.
- Do not erase another session’s commits or production: port onto `origin/main` so **both**
  stay on GitHub and live (`.cursor/rules/no-erase-other-sessions.mdc`).
- Secrets never go into Git; behaviour-defining code and config always do.
- **Cloud Agent secrets inject only at VM boot.** Dashboard may list `SUPABASE_ACCESS_TOKEN` while a long-lived agent process still lacks it. Before production SQL: `node scripts/cloud-agent-secrets.mjs --require-sql`; on exit 2, spawn a fresh `new_cloud_vm` Task on this environment (do not paste tokens into chat). Boot materialises gitignored `.mcp.json` / `.env` via `node scripts/cloud-agent-secrets.mjs --materialize`. Rule: `.cursor/rules/cloud-agent-secrets.mdc` (alwaysApply).
- Detail for agents: `.cursor/rules/version-sync-three-sites.mdc` (alwaysApply).
- **Canonical production deploy path (every session):** Pages project is **`immi7`**
  (never `immitrip`); worktree needs `.env` with `VITE_SUPABASE_*`; HEAD must equal
  `origin/main`; on Windows set `NODE_OPTIONS=--max-old-space-size=8192` before
  `npm run pages:deploy -- --project-name=immi7 --branch=main`. Full steps:
  `.cursor/rules/production-deploy-path.mdc` (alwaysApply).
- **Admin console is a separate deploy:** Painel de Administração is **not** on Pages.
  After any `AdminPage` / `Admin*.tsx` / console-build change: from the same GitHub tip run
  `npm run console:deploy` (needs gitignored `.env.console-secrets`). Never treat
  `pages:deploy` as the admin dashboard. Rule: `.cursor/rules/admin-console-deploy-path.mdc`
  (alwaysApply).

# Locked behaviours (never regress)

Owner locks in `.cursor/rules/` (`alwaysApply`). Do not undo them in later commits or deploys:

- **Stories swipe / cube / carousel** — `.cursor/rules/story-page-turn-cube.mdc` (1.0.144–1.0.147)
- **Home feed never blanks on empty degraded aggregator** — `.cursor/rules/home-feed-empty-never-blank.mdc` (1.0.148): `X-Home-Degraded: empty` → unavailable → fall through; empty ready feed shows retry
- **Deploy in parts when the batch is large** — `.cursor/rules/deploy-in-parts-when-large.mdc` (2026-12-04): one PR → merge → deploy → next; never parallel CI/deploy storms
- **Cloud Agent secrets at boot only** — `.cursor/rules/cloud-agent-secrets.mdc` (2026-12-05): missing `SUPABASE_ACCESS_TOKEN` in-process → fresh `new_cloud_vm`, never chat paste
- **Turnstile on every web publish** — `.cursor/rules/turnstile-deploy-verify.mdc` (2026-12-14): always materialize + `web-build-smoke`, then `verify-turnstile-published` after deploy; never ship Auth without the sitekey
- **No new direct database call** — `.cursor/rules/no-direct-database.mdc` (2026-11-25): the browser's `supabase.from` / `supabase.rpc` count is frozen at 711. Do not add one and do not raise `BASELINE`. A new read or write goes through the Worker. Lower the ceiling only when a direct call is removed.

# Styling and Branding Guidelines

Always respect the following design instructions to maintain a cohesive, professional visual identity:

- **Primary Colors**:
  - Main Accent Color: HIMMIH Blue (`#1d9bf0`) and Hover Blue (`#1a8cd8`).
  - Text & Lettering: High-contrast Crisp White (`#ffffff`) and soft slate gray (`#818384` / `#d7dadc`) for secondary content.
  - Backgrounds: Ultra-dark, flat dark mode — pure black canvas (`#000000`) and `#0a0a0b` cards, with
    recessed fields at `#050506` and `#2a2a2e` borders. The SAME in HIMMIH, HIMMIH Business and HIMMIH Ads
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
  - **Dashboards are the exception** (owner's rule, 2026-10-24: "Pode usar todas cores do vídeo no Dashboard,
    pois essas cores indicam uma informação"): the dashboard kit in `src/dashboard/` — the HIMMIH Business
    organization dashboard, the specialist's panel (owner, 2026-10-31: "O painel do especialista deve ter também
    Dashboard profissional … Com todas cores") and the staff console's admin and employee dashboards — uses its reference video's
    colours as information: orange `#f26b3a` for what needs attention or the main figure, black/white for the
    active control, green for a rise, red for a fall, and coloured initials circles (yellow included). Only
    inside `.dash`; everything else keeps the rules above.

- **Looks: Pink and Preto e branco are the owner's exceptions** (owner, 2026-11-06: "um novo modo que se
  decida mesmo a rosa", "nada tem cor, incluindo as imagens e vídeos"). immitrip.com has four looks in
  Settings › Aparência — Escuro, Claro, Pink, Preto e branco (`src/lib/themeModes.ts`). Pink is the light theme
  with `data-mode="pink"` (rose canvas, raspberry accent `#D6337F` carrying black words, plum text); Preto e
  branco is the dark theme with `data-mode="mono"` (a grayscale filter on <html>, photos and videos included).
  Their colours live only in `src/index.css`'s token blocks; never name `#1d9bf0` in a new HIMMIH TRIP
  component — use the tokens (`bg-accent`, `text-accent`, `var(--color-accent)`) so every look follows. Content
  colours (story palettes, group colours, maps, charts, canvas exports) stay literal.
  **Words in the accent** read `--theme-accent-text` (`text-accent` does through Tailwind's `--text-color-accent`;
  a stylesheet writes `color: var(--color-accent-text)`): the accent where it reads at 4.5:1, a deeper shade in
  Claro and Pink. Never `color: var(--color-accent)` for words. A ground that is black in every look (a video,
  the camera, the journey's share card) carries `data-always-dark` (or is dark glass), which gives its accent
  words `--theme-accent-on-dark` (the accent where it reads on black, a lighter rose in Pink, the light blue in
  high contrast); never write the
  theme's own text colour (`text-foreground`, `text-muted-foreground`) on such a ground — it is dark in Claro.
  **Words on a photo** (a post cover's title, a caption over a card's image, an article's title on its cover)
  are white in every look, on a dark scrim. `.ui-row-title` and headings inside `<main>` are coloured by rules
  outside Tailwind's layers that outweigh `text-white`: give them `!text-white` (`src/lib/textOverPhotos.test.ts`).
- **HIMMIH Business and HIMMIH Ads always follow the account's look** (owner, 2026-11-07: "Os modos do business
  e do ads devem obrigatoriamente seguir sempre o modo da conta do usuario"). All four looks, from
  `business_bootstrap` / `ads_account_preferences` at every load and when the tab comes back into view; a look
  chosen there is saved to the account (`business_set_preferences`, `ads_set_account_theme`,
  `20261107140000_looks_business_ads.sql`). Their colours per look are the `--biz-*` / `--ads-*` blocks in
  `business.css` / `ads.css`; their "Aparência" (`/appearance`) and "Acessibilidade" (`/accessibility`) pages are two
  separate pages built from the shared `src/looks/` (framework-free, like `src/panfiloChat`).

- **Contrast Rules**:
  - Always ensure a professional, highly readable contrast between black text and blue backgrounds (`#1d9bf0`). All lettering/icons on blue backgrounds must be black (`text-black`).
  - Use thick, bold weights (`font-bold`, `font-black`) for letters above the blue accent color to guarantee readability.

# Accessibility (Settings › Acessibilidade)

- **Visão** (`src/lib/visionPreferences.ts`, kept on the device like reduce motion): text size 100–200%,
  reading spacing and high contrast (also on while the system asks for `prefers-contrast: more`).
  On top, the **Ajuste padrão para a visão** (owner, 2026-11-07): one opt-in switch for text 150%, reading
  spacing and high contrast, with **REPOR AJUSTE PADRÃO** once changed; Aparência links to Acessibilidade.
- The same Visão exists on HIMMIH Business and HIMMIH Ads, on their own Acessibilidade page (`/accessibility`,
  `src/looks/`; owner, 2026-11-07: "Acessibilidade deve ficar mesmo na página acessibilidade"), kept on that device.
- **Every text size on immitrip.com, Business and Ads scales.** Write sizes through the scale: the `.text-*` utilities,
  `fs-N` for a one-off `N`px size (never a bare `text-[Npx]`), and `calc(Npx * var(--a11y-text, 1))` in a
  stylesheet (the responsive `sm:text-*` and `leading-N` utilities already scale; a `clamp()` size is wrapped
  in `calc(… * var(--a11y-text, 1))`). Line heights in rem/px take `var(--a11y-text, 1)` and
  `var(--a11y-leading, 1)` too. Only what is part of a picture
  (story text, canvas exports, chart ticks, the printed CV) keeps a fixed size.
- High contrast and the looks are checked by `src/lib/themeModes.test.ts` (WCAG ratios on the tokens):
  change a token and the test tells you if it still reads.
- In high contrast the border is a strong LINE colour, so `bg-border` is for lines only: a box that holds words
  is `bg-surface-2` (a dialog makes it its glass disc), a field `bg-input` (`src/lib/borderFills.test.ts`).
  Hover fills and dialogs are handled there in `src/index.css` (dialogs become solid glass).

# Panfilo.ai chats

- **Every Panfilo.ai chat looks the same** (owner's rule, 2026-10-30: "todo chat de Panfilo será
  assim"). Build it from the shared parts in `src/panfiloChat/PanfiloChatParts.tsx` — `PanfiloChatHeader`,
  `PanfiloAnswerHeader`, `PanfiloMessageActions`, `PanfiloComposer` — never a chat UI of its own: on
  immitrip.com through `src/components/ai/PanfiloChat.tsx` (its words, credits page and one-tap
  credits), on HIMMIH Business through its Panfilo.ai page. The shared folder stays framework-free
  (no app dictionary, no data client) so both products can draw it.
  Today: the Painel de Viagem chat (`MyJourneyPage`), the interview simulator (`JourneyPrepTab`) and
  Panfilo.ai for business (`src/business/panfilo/`).
  - Header: round glass controls; back on the left (when there is somewhere to go back to);
    **"Panfilo.ai" exactly in the centre**, with what the chat is about under it; on the right the
    avatar (a spinner while it writes) and "…" holding every other action.
  - Each answer: **Panfilo.ai's avatar and name above it** (or the agent it plays in an
    interview), plain large text, then copy / read aloud / star under it.
  - A blue status line while it writes.
  - Composer: one rounded box, the text on top; under it the **usage line of the current session**
    (not the week) — a thin bar, no number on screen (`PanfiloUsageLine`) — running **from the box's
    left edge to the microphone**, its colour moving **from the blue to red as it fills** (one colour
    at a time, never a gradient along the bar); then dictation and send. **Send is the platform's blue `#1d9bf0` with a black arrow. No "+" button.**
    (The usage banner still warns near and at the limit.)

# The native app (iPhone and Android)

- `docs/mobile-app.md` first. The app is the site's own code inside a Capacitor WebView with its
  own origin (`capacitor://app.immitrip.com`, `https://app.immitrip.com`); the site's build folds every
  native branch away (`__NATIVE_APP__`).
- **Every platform address goes through `src/lib/platform.ts`** — `platformUrl()` for what the code
  fetches, `mediaSrc()` for what a screen embeds, `platformSocketUrl()` for the chat socket,
  `siteUrl()` / `siteOrigin()` for a link handed to someone else. `src/lib/platformUrls.test.ts`
  refuses a relative `fetch`, a bare `<img src>` or a `window.location.origin`; keep it passing, never
  add an exception without a reason in the test.
- **What the phone does differently lives behind `src/lib/nativeBridge.ts`** (null on the web) and
  `src/native/` (never imported statically from the app). A Capacitor module anywhere else is a bug.
- **CORS exists for the app's two origins only, in `worker/appCors.ts`** (no credentials, never
  Ads/Business, never a cookie-setting response). The gate forbids the header everywhere else and
  checks that module's invariants.
- **The app sells nothing** (owner's rule, 2026-10-31: "O pagamento deve continuar no site"): no
  plan, credit pack or purchase link in the native app, and no text pointing at the site to buy.
  Consultations and the Market may open the system browser.
- The three migrations the app needs (`20261105130000_device_push_tokens.sql`,
  `20261105140000_account_delete_self.sql`, `20261106100000_notification_preferences.sql`) follow
  the same rehearsal rule as every other; until applied the Worker answers `404 PUSH_OFF` /
  `404 ACCOUNT_DELETE_OFF` / `404 NOTIFICATION_PREFERENCES_OFF` and the screens say so.
- **Settings is one list of grouped rows** (`src/pages/SettingsPage.tsx`): every row opens
  its own `?section=` screen or goes to the page that already does the job. A preference that
  decides what LEAVES the platform (push, e-mail) lives in `notification_preferences` and is
  honoured by the senders in the database; the list in /notifications is never filtered by it.

# HIMMIH Business plans

- **Passaport, Trip and VISA, in US dollars, with one free month per verified organization**
  (`20261106160000_himmih_business_plans.sql`, `docs/himmih-business.md` §4g). What a plan opens —
  inviting, opening a job, Talents, Panfilo.ai for business — is checked in the database
  (`business_plan_require`); the screens' notices (`src/business/plans/PlanGate.tsx`) are a courtesy.
  With `business.plans.enabled` off every check returns at once: keep it that way for anything new.
- **Paid only on business.immitrip.com** — bank transfer (request + reference, approved by a Business
  administrator) or card behind its own switch, the HIMMIH Ads deposit pattern: the database fixes
  the amount, only Stripe's signed webhook records it. A payment keeps its own price; nothing is
  deleted when a plan ends (the daily task pauses open jobs).
- **Panfilo.ai for business** (`20261106160100_himmih_business_panfilo.sql`, §4h) spends the
  ORGANIZATION's allowance — the platform's own session and weekly caps (`ai_plans`, one per Business
  plan) shared by its team, then credits bought in US dollars like the plans. Its turns run on the
  shared engine (`worker/ai/turn.ts`) with Business's own tools (`worker/business/panfilo/tools.ts`):
  reads as the member, changes only through a card the member confirms, and never a ranking or a
  decision about a person. A new tool keeps personal data out of what the model reads (`forModel`).
  Audience figures (`20261106160200_himmih_business_audience.sql`) come only from what members show
  on their profile, as totals of groups of 20 or more rounded down to tens — never `journey_profiles`,
  never a list of people; keep the Privacy page's sentence true when this changes.

# Jobs

- **HIMMIH Talent only** (owner's rule, 2026-10-22, "para evitar burlas"): every job a member or
  Panfilo.ai sees is an opening posted by an organization on the platform. No route, tool, feed or
  page reads an outside job board, aggregator or Google, and none may be added. HIMMIH's own jobs
  may be published outward (JobPosting structured data on the public job page); nothing comes in.

# Institutional pages (SEO)

- `/about`, `/terms`, `/privacy`, `/cookies` and `/accessibility` are one content model in
  `src/content/legal` (pt/en/fr/es), drawn by React and written as static HTML into `dist/` by
  `npm run build:seo` (part of every build), so Google reads each page without running JavaScript.
  Edit the content there — never hand-write these pages — and read `docs/institutional-pages.md` first.
- Legal text must say only what the code does: no outside job board, no deletion or export button that
  does not exist, and no company name, address or governing law until `LEGAL_ENTITY` in
  `src/content/legal/entity.ts` holds the real one. Tests enforce several of these; do not weaken them.
- Move a date in `src/content/legal/dates.ts` only with a real change to that page's text: it is the
  "Last updated" line, the structured-data `dateModified` and the sitemap `<lastmod>`.

# Production Pages deploy (immi7 / immitrip.com)

- **One tip only.** Production (`npm run pages:deploy -- --project-name=immi7 --branch=main`)
  must publish a **clean** checkout of **`origin/main`** — the same commit every agent shares.
  `scripts/pages-deploy.mjs` (via `pages-deploy-gate.mjs`) refuses dirty trees and any HEAD
  that is not `origin/main`, and it reads `--branch` itself so the flag cannot bypass the gate.
- **Merge first, then deploy.** Never `pages:deploy --branch=main` from a feature/release
  worktree or with uncommitted edits: that steals immitrip.com's aliases and drops the last
  shared release (owner, 2026-11-10). Preview branches (`--branch=feat/…`) stay previews.
- Do not set `PAGES_DEPLOY_ALLOW_DIRTY=1` in normal agent work.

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
- Production credentials never go into GitHub. The Supabase management token in the
  gitignored `.mcp.json` controls the whole Supabase account (SQL as postgres, the
  service-role key, deleting the project). CI runs only suites that need no production
  credential: `run_ads_db_tests.sh`, `run_business_db_tests.sh` and
  `run_platform_db_tests.sh`, each against a disposable database.
- Before applying a migration to production: rehearse it inside a transaction that is
  rolled back, and run the live-database suites locally (`supabase/tests/*.mjs` that read
  `.mcp.json`; each runs inside BEGIN … ROLLBACK). A suite that fails because the product
  rules changed gets its fixture fixed in the same change — never skipped.

# Media Uploads

Every image and video is compressed on the uploader's device AND validated on the server.
The compression is a courtesy; the server is the control. Never trust the client.

- **One client path.** Images, audio and documents go through `uploadToR2` /
  `uploadToSupabaseStorage` in `src/lib/storage.ts`, which call `prepareUpload` first
  (`src/lib/imageCompression.ts`, `src/lib/shortsCompression.ts`). Long video goes through
  `src/lib/resumableUpload.ts`. Do not call `/api/upload`, the `/upload/*` routes or
  `supabase.storage…upload` from anywhere else, and do not add a second upload helper.
- **The Worker measures the bytes.** Format, pixel dimensions, codec, bitrate and container
  layout are read out of the file itself — never from the declared MIME type, the file
  name or a request field.
  - Images: `worker/imageProfile.ts` (`measureImage` → `judgeImage`). In profile → stored
    as sent. Out of profile → re-encoded server-side through the `IMAGES` binding. Unreadable,
    a decompression bomb, or not re-encodable → refused. The oversized original is never a
    fallback.
  - Video: `checkDeliveryProfile` in `worker/shorts.ts`, applied in the Shorts, story and
    generic upload routes: H.264/AAC, non-fragmented, fast-start, ≤ 720p, ≤ 30 fps,
    ≤ 3.5 Mbps. Anything else is deleted before a row can point at it.
- **A new upload route or media type must do both** — compress in the browser, and measure
  and enforce in the Worker with a route-level test (see `worker/uploadProfile.test.ts`) —
  before it ships. Raising a ceiling is a product decision: change the client target and
  the server ceiling together, and keep the server's the higher of the two.
- **Watching must not query the database per video.** Serving bytes verifies an HMAC and
  reads R2 behind the edge cache; minting playback tokens reads the shared, cached playback
  facts (`worker/cache/playback.ts`) and applies the per-viewer block check once per batch.
  A cache entry holds only what is identical for every viewer — never whether THIS viewer
  may watch — and any failure falls back to the per-viewer database check, never to
  "allowed". Do not add a per-video query to a feed, token or media path.
- Supabase Storage buckets carry their own `file_size_limit` and `allowed_mime_types`; a
  new bucket must set both.
- `npm run security:check` enforces all of the above and runs before every deploy. If it
  fails on a media invariant, fix the code — do not edit the gate to make it pass.

# Security memory — defects found and closed (never again)

Every defect closed in an audit is recorded here as a rule, with where it is enforced. Before adding a
grant, a policy, a route, a parser or an upload path, read this list: each line is a mistake that already
reached production once. A rule that can be checked by a test or a gate is checked there; when you fix a
new class of defect, add its rule here in the same change.

## Database (2026-11-07 audit, `20261107150000_security_emergency_lockdown.sql`)

- **A client keeps only the privileges it uses.** `profiles` grants no INSERT or DELETE to clients: rows
  are created by `handle_new_user*()` and removed by `account_delete_self()` / `worker_manage_user()`.
  A member who could delete and re-insert their own row became an administrator and lifted their own ban.
- **A guard on privileged columns covers INSERT as well as UPDATE.** A BEFORE UPDATE trigger alone is
  bypassed by delete + insert.
- **Table-level grants override column revokes.** To let a client change one column, revoke the
  table-level privilege and grant that column (`grant update (is_read) on direct_messages`). Chat rows
  (`direct_messages`, `admin_user_messages`, `messages`) are never rewritable: their sender and text
  could be changed after sending.
- **"Is this person an administrator?" is answered by `is_admin()` (user_roles) only** — never by
  `profiles.role`, which a member's own row carries.
- **A policy written to narrow another is `AS RESTRICTIVE`.** Permissive policies are OR'ed:
  `comments_story_insert_visibility` was permissive and let any member comment under another
  member's `author_id`.
- **Money, credit and usage reversals are never executable by clients, and a reversal happens at most
  once per usage.** `refund_ai_usage` / `refund_ai_credits` were callable by members, and the credit
  refund never checked for an earlier refund — purchased credits could be restored without limit.
- **Production changes exist as migration files in this repository, committed the same day.** The
  2026-11-07 audit found 175 migrations recorded in production that are not in the repository; the
  permissive story-comment policy came from one of them. Rehearse, apply, record in
  `supabase_migrations.schema_migrations`, commit.

## Code (2026-11-07 audit — console, links, media on the device)

- **An endpoint with a side effect refuses anything that is not a top-level page load.** Check the
  method, `Sec-Fetch-Mode` (`navigate`) and `Sec-Fetch-Dest` (`document`): a stored relative URL
  (an avatar, a logo) can be turned into an `<img>` request on that origin. `GET /api/console/signout`
  signed every staff member out when a member set their avatar to it (`worker/console/index.test.ts`).
- **Judge a URL by what the parser resolves it to, never by its spelling.** Resolve with `new URL`,
  then compare origin and path prefix; refuse dot segments in every percent-encoded form (`%2e%2e`,
  `.%2E`). `safeMediaSrc` let `/media/%2e%2e/api/…` out of `/media/` (`src/lib/safeUrl.test.ts`).
- **A link is internal only if it resolves to the same origin.** Any href holding a character the
  parser rewrites or drops (tab, CR, LF, `\`) is refused, not trusted by its first characters:
  `/\evil.example` and `/&#9;/evil.example` rendered as internal links (`src/lib/sanitize.test.ts`).
- **Every `getUserMedia` stream, timer and object URL a component creates is released in its unmount
  cleanup**, placed before any early return, and also when the permission prompt is answered after the
  component has gone. The group chat's microphone stayed live after leaving the page
  (`src/pages/groupVoiceNoteRelease.test.ts`).

## Media (2026-11-07 audit — the measured store is the only way into the bucket)

- **Every route that writes a picture goes through the one measured store** (`storeMeasuredImage` in
  the Business gateway, `imageProfile` in the main Worker): measure the bytes, judge them, re-encode or
  refuse, charge the daily byte budget. A route never stores the raw request body or `file.stream()`.
  Partner-offer images were stored as sent after a 16-byte sniff; Short and story posters skipped the
  image profile (a 300-byte WebP declaring 16383×16383 pixels reached every viewer).
- **A stored format and extension come only from the measured bytes**, never from the declared MIME
  type or the file name, and must be ones the matching database check accepts.
- **Each client upload function compresses first** (`prepareImageForUpload`), and the gate's count of
  those calls rises with every new upload function (`scripts/security-gate.mjs`).
- **The gate allows exactly one `MEDIA.put` across the Business Worker modules**, the one inside the
  measured store, and it must store the measured bytes under the measured type.

## Worker routes (2026-11-07 audit — media, bodies, parsers, caches)

- **A public media route serves only keys with no gate of their own**, and refuses every token-gated
  or quarantine prefix (`private/`, `shorts/`, `stories/video/`, `stories/temp/`) before the edge cache
  and the bucket are read. `/media/` served Short and story videos, including moderated and quarantined
  copies, with no token (`worker/mediaRoute.test.ts`).
- **A request body is always read through the route's own byte cap** (`readBoundedBody`): a
  Content-Length check sees only what the client declared, and a chunked body has none. No
  `request.arrayBuffer()`/`json()`/`text()` in `worker/index.ts` (gate).
- **A size read from inside an uploaded file is never a read or allocation size without a fixed
  ceiling** (`MAX_MOOF_BYTES` in `worker/shorts.ts`).
- **A parser of uploaded bytes answers malformed input with a refusal and never throws**, so every
  caller's cleanup runs (`withinBounds` in `worker/shorts.ts`): a truncated box left unvalidated
  objects in the bucket.
- **A key containing the member's id does not make it theirs.** Storage that staff keep
  (`private/transfer-evidence/`) is refused by prefix on member routes.
- **Any per-item database fallback on a token or feed path is deduplicated, then charged to a per-user,
  cost-weighted budget** (`shorts-token-lookup`). The token route made one `shorts_get_one` call per
  unknown id.
- **Every cached route whose key the caller chooses checks the key's shape (and normalises it) before
  the cache, and has a per-user rate limit.** One account could fill the shared-read queue with
  made-up cursors and starve every other member's feed (`worker/feedPage.test.ts` and siblings).

## Panfilo.ai billing (2026-11-07 audit)

- **Every way out of a paid turn settles the usage already spent** (member left, timeout, failed or
  empty answer, exception); the whole hold is released only when no tokens were used, and a cancelled
  call is waited for a bounded time only. Tool rounds were free whenever the turn ended before the first
  visible word (`worker/ai/turn.test.ts`).
- **No model call is sent with an output limit the turn's hold does not cover.** Each round's limit is
  the hold minus what was already spent; a call whose usage is not yet known counts at its full limit;
  the hold stays under `ai_settings.max_output_tokens` and the answer always keeps a full answer's room.
  Change the reservation, the per-call limits and their tests together (`worker/ai/toolTurn.test.ts`).
- **A tool whose result holds text typed by a third party ships with a `forModel`** that lists the
  allowed fields one by one (`worker/ai/tools/registry.test.ts`).
- **Only the Worker refunds a failed call.** `refund_ai_usage_signed()` takes the Worker's HMAC
  (`worker/ai/refundSignature.ts`, Vault key `journey_ai_review_signing_key`), refunds only the caller's
  own event, once, within an hour of the charge. No reversal function is ever granted to clients.
- **A migration version is taken after reading `supabase_migrations.schema_migrations` in production.**
  Other sessions apply migrations too (`20261107180000_first_visit_guide` arrived while this audit ran);
  the next version must be higher than the highest recorded, and the file is committed the same day.

# The platform's own vocabulary (owner's rule, 2026-11-07)

"Nada pode passar a impressão que foi copiado ou tem palavras de outras plataformas e nem que foi feito com a IA."
- **No other product's name in our code, comments, docs, file names, identifiers, CSS classes or test names.**
  Describe HIMMIH TRIP's own behaviour in its own terms ("the story tray", "external video link",
  "member links", "external share targets", the premium / second-tier / third-tier chat models). Never write
  a comparison ("as on …", "…-style").
- **Real integrations keep working under internal names.** The service's name stays only where it is
  required: its URL or API host, a protocol-mandated name (social card meta tags, crawler user-agents, CSP
  origins), a vendor model id or price row, the label a member sees on that button, a production database
  column or RPC (renaming needs a migration), third-party data. Each such use is an entry in
  `scripts/vocabulary-allowlist.mjs` (file + exact token + reason); `npm run security:check` runs
  `scripts/vocabulary-audit.mjs` and fails on anything else, and on an allowlist entry that no longer matches.
- **No AI-tool traces**: no "generated by …", no asset named after a generator, no commit trailers naming an AI.
- `supabase/migrations/` is excluded as a whole: applied files are never edited.

## Database (2026-11-07 hardening, applied: 20261107190500, 20261107191000, 20261107192000)

- **A counter a client can write is pinned by a trigger** (posts, comments, stories, journeys, profiles,
  events): a column revoke is void while a table-level UPDATE grant exists.
- **Private columns are never in a column grant to every member** (birth date and gender only through the
  owner's own reads).
- **A function that answers a question about two people answers only those two** (`users_are_blocked`), and
  every list of people honours blocks in both directions.
- **A message to "support" can only reach staff**, never an arbitrary member, and never someone who blocked
  the sender.
- **An invitation never reveals whether an e-mail has an account**: a row is always created, managers see
  the e-mail they typed, never the profile behind it.
- **Every caller-supplied size is bounded in the function** (page limits, progress lists, counters,
  audit/statistics writes), and quota checks take an advisory lock before counting.
- **Nobody approves, funds or moderates their own item** (community help, menus, pages, accommodations).
- **Irreversible member actions require the second factor in the database** when one is enrolled
  (`require_second_factor()`, `require_live_session()` in `account_delete_self`, `push_register_device`,
  `request_mfa_reset`); a staff account's second factor is never removed by e-mail.
- **RLS policies call `auth.uid()`, `is_admin()`, `worker_has_permission()` through `(select …)`** so they
  run once per statement, not once per row.
- **Large migration payloads are sent from a file** (`curl -d @file`), and a version is recorded in
  `schema_migrations` in the same transaction as the change.

## Staff, HIMMIH Ads and HIMMIH Business (2026-11-07, applied: 20261107193000, 194000, 195000, 195100)

- **No staff power acts on its holder or on another staff account** (ban, deactivate, appoint, grant):
  only the administrator acts on staff, and nobody makes themselves administrator, CEO or leader.
  `user_roles` has no client write path; `fin_set_employee_role` is the only writer.
- **A permission that creates value is capped and cited**: `ai_credits` grants at most 500 per call and
  2,000 a day, never to oneself, and must cite the member's request.
- **Money decisions follow separation of duties**: a finance employee never verifies their own claim; a
  verified amount never exceeds the claim and keeps its currency; an Ads administrator never confirms a
  deposit on an account they belong to; a refunded or disputed deposit never funds delivery.
- **A ban is enforced where the data lives**: the account is signed out (`banned_until`, sessions and
  refresh tokens removed) and restrictive policies refuse its writes.
- **Each staff permission reads only the member columns its own screen shows** (`profiles_private` masks
  per tier). When a later migration adds a column to `profiles_private`, it adds the mask and updates
  193000's column-count self-check pattern in its own self-check.
- **Every staff predicate (`is_admin`, `worker_has_permission`, Ads/Business staff) requires the second
  factor when the account has one** (`staff_second_factor_ok()`); accounts without one keep working until
  the administrator sets the enrolment deadline (`admin_set_staff_second_factor_deadline`).
- **Public inventories carry no competitor data** (bids, budgets, pacing); a job closes when its
  organization loses verification; an application link stays on the platform.
- **Before restating a view or function, re-read production right before applying**: another session may
  have changed it the same day (the `accessibility` column arrived in `profiles_private` during this audit).
- **A new migration is followed by the whole test suite, not only the database suites**: the Ads and
  Business dictionaries are checked against every message and audit action the SQL writes
  (`src/ads/i18n/serverErrors.test.ts`, `src/business/i18n/dictionaries.test.ts`). A new `raise` or audit
  action ships with its text in all five languages in the same change.

## Console sections and employees (owner's rule, 2026-11-07)

- **Every console section has its own worker permission.** The administrator grants any section to any
  employee; a worker acts only on the sections granted. The database functions behind a section check that
  section's permission (`himmih_business_section_allowed()` for "HIMMIH Business"), never a broader staff
  role — `business_is_staff`, `ads_is_staff`, `ads_is_admin` are never widened for a section.
- **Every HIMMIH Business and HIMMIH Ads request is decided in the "HIMMIH Business" section**
  (`src/components/console/HimmihBusinessSection.tsx`): plan and credit payments, deposits, verifications,
  partners, offers, campaigns, advertisers, reports.
- **A section worker never decides on anything they belong to**: their own request, an organization or ad
  account they are a member or creator of, one held by their organization or their business page, a
  campaign they created, a report they filed (`himmih_business_section_refuse_own()`). Every decision is
  also written to `worker_action_log`. Senior-reviewer campaigns and ENTERPRISE verifications stay with an
  Ads administrator.
