// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://ads.immitrip.com/" }
/**
 * ads.immitrip.com must render the HIMMIH Ads Manager shell and nothing of HIMMIH's social
 * shell. Three layers are pinned here:
 *
 *  1. Module graph — nothing reachable from the Ads entries (ads.html → src/ads/entry.tsx, and
 *     the host router's src/ads/main.tsx) is a social module, stylesheet or the Supabase
 *     client; and HIMMIH's own graph never reaches Ads Manager.
 *  2. Runtime — rendering the Ads app at /, /campaigns, /billing and /reports (a direct load
 *     of each URL) never imports a social shell module, even lazily.
 *  3. DOM — the Ads shell is present and the social navigation, stories, feed, news rail,
 *     social search and jobs/accommodation rails are absent.
 */
import fs from 'node:fs';
import path from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

// ── 2. Runtime probes: any import of a social shell module on the Ads host is recorded ──────
const socialImports = vi.hoisted(() => [] as string[]);
vi.mock('../App', () => { socialImports.push('App'); return {}; });
vi.mock('../socialMain', () => { socialImports.push('socialMain'); return {}; });
vi.mock('../components/Navigation', () => { socialImports.push('Navigation (Navbar/Sidebar/BottomNav)'); return {}; });
vi.mock('../components/AppRouteTree', () => { socialImports.push('AppRouteTree'); return {}; });
vi.mock('../components/Feed', () => { socialImports.push('Feed'); return {}; });
vi.mock('../components/Stories', () => { socialImports.push('Stories'); return {}; });
vi.mock('../components/StoriesCoverflow', () => { socialImports.push('StoriesCoverflow'); return {}; });
vi.mock('../lib/supabase', () => { socialImports.push('supabase client'); return {}; });

const ROOT = process.cwd();

// Index directory entries once instead of issuing thousands of exists/stat calls
// while traversing the same imports. Source contents are immutable for this run.
const sourceRoot = path.join(ROOT, 'src');
const sourceFiles = new Set<string>();
const sourceText = new Map<string, string>();
function indexSources(directory: string) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) indexSources(fullPath);
    else if (entry.isFile()) sourceFiles.add(fullPath);
  }
}
indexSources(sourceRoot);
function readModule(file: string) {
  let source = sourceText.get(file);
  if (source === undefined) { source = fs.readFileSync(file, 'utf8'); sourceText.set(file, source); }
  return source;
}


// ── 1. Static module graph ──────────────────────────────────────────────────────────────────
function specifiers(source: string, dynamic = true): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const found: string[] = [];
  const patterns = [/\bfrom\s*['"]([^'"]+)['"]/g, /\bimport\s*['"]([^'"]+)['"]/g];
  if (dynamic) patterns.push(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g);
  for (const re of patterns) {
    for (const match of code.matchAll(re)) found.push(match[1]);
  }
  return found;
}

function resolveLocal(fromFile: string, spec: string): string | null {
  const base = path.resolve(path.dirname(fromFile), spec.split('?')[0]);
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
    const insideSource = candidate.startsWith(sourceRoot + path.sep);
    if (insideSource ? sourceFiles.has(candidate) : fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/** Every local file and bare package reachable (statically or via import()) from the entries. */
function moduleGraph(entries: string[], dynamic = true): { files: Set<string>; packages: Set<string> } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const queue = entries.map((entry) => path.join(ROOT, entry));
  while (queue.length) {
    const file = queue.pop()!;
    if (files.has(file)) continue;
    files.add(file);
    if (!/\.(tsx?|mjs|js)$/.test(file)) continue;
    for (const spec of specifiers(readModule(file), dynamic)) {
      if (spec.startsWith('.')) {
        const resolved = resolveLocal(file, spec);
        expect(resolved, `${path.relative(ROOT, file)} imports unresolvable ${spec}`).not.toBeNull();
        queue.push(resolved!);
      } else {
        packages.add(spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]);
      }
    }
  }
  return { files, packages };
}

const rel = (files: Set<string>) => [...files].map((file) => path.relative(ROOT, file).split(path.sep).join('/')).sort();

describe('module graph isolation', () => {
  const adsHtml = fs.readFileSync(path.join(ROOT, 'ads.html'), 'utf8');
  const ads = moduleGraph(['src/ads/entry.tsx', 'src/ads/main.tsx']);
  const adsFiles = rel(ads.files);
  const socialFiles = rel(moduleGraph(['src/socialMain.tsx']).files);

  it('ads.html boots only the Ads entry', () => {
    const scripts = [...adsHtml.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]);
    expect(scripts).toContain('/src/ads/entry.tsx');
    expect(scripts.filter((src) => src.startsWith('/src/'))).toEqual(['/src/ads/entry.tsx']);
    expect(adsHtml).not.toMatch(/src\/main\.tsx|index\.css|fonts\.googleapis/);
  });

  it('reaches only Ads Manager code plus a short list of framework-free shared helpers', () => {
    const SHARED = new Set([
      'src/surface.ts',
      'src/lib/adsDestination.ts',
      'src/lib/adsHandoff.ts',
      // Catalogue language for Ads handoff / browser fallback (African UI → en/pt/fr/es/sw).
      'src/lib/i18n/officialLanguageFallback.ts',
      'src/lib/bootSplash.ts',
      'src/lib/bootSplashSession.ts',
      // Framework-free visual helpers, independent of all product shells.
      'src/lib/motion.ts',
      'src/lib/viewportMotion.ts',
      'src/lib/chunkRecovery.ts',
      // The platform's upload compression (AGENTS.md "Media Uploads"), loaded only when an
      // advertiser uploads. Framework-free by agreement with their owner: no React, Supabase,
      // React Query or motion may enter them, or this test fails.
      'src/lib/imageCompression.ts',
      'src/lib/shortsCompression.ts',
      'src/lib/shortsConfig.ts',
      // Compact engagement counts (`k`/`M`) used by Shorts preview fit helpers' sibling module.
      'src/lib/formatCount.ts',
      'src/lib/videoFile.ts',
      'src/lib/installTextInputSecurity.ts',
      'src/lib/noPageZoom.ts',
      'src/lib/safeUrl.ts',
      'src/lib/scrollLock.ts',
      // Pins Business/Ads dialogs to visualViewport while the soft keyboard is open.
      'src/lib/modalKeyboardFit.ts',
      'src/lib/textSecurity.ts',
      // The card-payment logic both apps share: wire types, the checkout host allowlist,
      // the navigation guard, the return-link reader and the confirm loop. No DOM framework, no
      // i18n and no Supabase may enter them; each app brings its own words and look.
      'src/lib/paymentContract.ts',
      'src/lib/trustedCheckout.ts',
      'src/lib/navigateToCheckout.ts',
      'src/lib/paymentReturn.ts',
      'src/lib/paymentSettle.ts',
      // The one uuid test the payment screens share; it imports nothing.
      'src/lib/isUuid.ts',
      // The bank-transfer reference search the staff queues share (HA- here); it imports nothing.
      'src/lib/paymentReferences.ts',
      // The account's look and Visão (text size, reading spacing, contrast, motion): framework-free.
      'src/lib/themeModes.ts',
      'src/lib/visionPreferences.ts',
      'src/lib/accountAccessibility.ts',
      'src/lib/reduceMotion.ts',
      // Platform UI face (Inter, self-hosted) — framework-free stylesheet injector.
      'src/lib/platformFonts.ts',
      // HIMMIH TRIP's own question before the browser's, and the bank-transfer evidence on the device (the location and
      // the selfie after a visible countdown): framework-free — no React, no Supabase, no app dictionary; the shell
      // brings its words (src/transferEvidence/, React and CSS only, is held to this same rule).
      'src/lib/permissionAsk.ts',
      'src/lib/devicePermissions.ts',
      'src/lib/nativeBridge.ts',
      'src/lib/deviceCapture.ts',
      'src/lib/transferEvidenceCapture.ts',
      // "Ver no mapa" opens the map the one way the platform opens anything outside it (the security gate's rule).
      'src/lib/openSafeExternalUrl.ts',
      // Where this bundle runs (a constant on the web): the evidence photo goes through mediaSrc() like every picture.
      'src/lib/platform.ts',
      // Consent-gated Google Analytics (config, consent store, copy): framework-free.
      'src/lib/analytics/ga4Config.ts',
      'src/lib/analytics/cookieConsent.ts',
      'src/lib/analytics/cookieConsentCopy.ts',
      'src/lib/analytics/ga4.ts',
      // Signed-out Ads landing shares the N'djili cinema scene with Business (React + CSS only).
      'src/lib/landing/LandingAirportScene.tsx',
      'src/lib/landing/sky.ts',
      'src/lib/landing/landing.css',
      // Platform version chip on Settings; framework-free helpers it needs.
      'src/lib/PlatformVersionFooter.tsx',
      'src/lib/platformVersion.ts',
      'src/lib/dataUsage.ts',
      // Frosted contain wash shared with stories/Shorts (platform.ts only).
      'src/components/media/ReflectiveMediaWash.tsx',
      // Pixel sharp story media (same math as the wash; platform.ts only).
      'src/components/media/StorySharpMedia.tsx',
    ]);
    // The dashboard kit, shared with HIMMIH Business and the staff console (React and CSS only).
    // And the bank-transfer evidence's question, selfie countdown and staff panel (React and CSS only, words from each app),
    // and the looks' pages (src/looks/: Aparência and Acessibilidade, React and CSS only, words from each app),
    // and the first-visit guide's engine (src/guide/: React and CSS only, words and data from each app) —
    // never its social side, src/guide/social/, which reaches the social app's client and dictionary.
    const outside = adsFiles.filter((file) => !file.startsWith('src/ads/') && !file.startsWith('src/dashboard/')
      && !file.startsWith('src/transferEvidence/') && !file.startsWith('src/looks/') && !file.startsWith('src/guide/') && !file.startsWith('src/analytics/') && !SHARED.has(file));
    expect(outside).toEqual([]);
    expect(adsFiles.filter((file) => file.startsWith('src/guide/social/'))).toEqual([]);
  });

  it('never reaches the social shell, feed, stories, the Supabase client or social CSS', () => {
    for (const forbidden of [
      'src/App.tsx', 'src/socialMain.tsx', 'src/components/Navigation.tsx', 'src/components/AppRouteTree.tsx',
      'src/components/Feed.tsx', 'src/components/Stories.tsx', 'src/components/StoriesCoverflow.tsx',
      'src/lib/supabase.ts', 'src/lib/AuthContext.tsx', 'src/lib/ThemeContext.tsx', 'src/index.css', 'src/components/ui/surface.css',
    ]) {
      expect(adsFiles).not.toContain(forbidden);
    }
    for (const pkg of ['@supabase/supabase-js', '@tanstack/react-query', 'motion', 'framer-motion']) {
      expect(ads.packages.has(pkg), `${pkg} reachable from the Ads entry`).toBe(false);
    }
  });

  it('keeps the charting library out of the first Ads chunk (the chart is lazy)', () => {
    const first = moduleGraph(['src/ads/main.tsx'], false);
    expect(first.packages.has('recharts')).toBe(false);
    expect(rel(first.files)).not.toContain('src/ads/pages/OverviewChart.tsx');
  });

  it('HIMMIH social never reaches Ads Manager code', () => {
    const social = socialFiles;
    expect(social).toContain('src/App.tsx');
    expect(social).toContain('src/components/Navigation.tsx');
    expect(social.filter((file) => file.startsWith('src/ads/'))).toEqual([]);
  });

  it('the host router imports no application module statically', () => {
    const main = fs.readFileSync(path.join(ROOT, 'src/main.tsx'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const staticImports = [...main.matchAll(/^import\s[^;]*?from\s*['"]([^'"]+)['"]/gm)].map((m) => m[1]);
    // platform.ts: where this bundle runs (the native app) — framework-free, loads nothing of either product.
    expect(staticImports.sort()).toEqual(['./lib/bootSplash', './lib/chunkRecovery', './lib/installTextInputSecurity', './lib/noPageZoom', './lib/platform', './surface']);
    expect(main).toContain("import('./socialMain')");
    expect(main).toContain("import('./ads/main')");
  });
});

// ── 2 + 3. Rendering the Ads app at direct URLs ─────────────────────────────────────────────
const ACCOUNT = '22222222-2222-4222-8222-222222222222';
const ACCOUNT_SUMMARY = {
  id: ACCOUNT, name: 'Escola Lisboa', tier: 'business', advertiser_type: 'SCHOOL', verification_level: 'BUSINESS_VERIFIED',
  status: 'active', role: 'OWNER', currency: 'EUR',
};
const RESPONSES: Record<string, unknown> = {
  ads_bootstrap: {
    access: {
      signed_in: true, user_id: 'u1', display_name: 'Ana Costa', is_staff: false, is_ads_admin: false, ads_enabled: true,
      can_open_manager: true, can_create_account: true, eligible_pages: [],
    },
    config: {
      settings: {},
      placements: [{ code: 'FEED', label: 'Feed', formats: ['IMAGE'], bookable: true }],
      contexts: [{ code: 'LANGUAGE_COURSES', label: 'Language courses', high_risk: false }],
    },
    accounts: [ACCOUNT_SUMMARY],
    invitations: [],
  },
  ads_account_summary: {
    account: { ...ACCOUNT_SUMMARY, country_code: 'PT', high_risk: false, business_page: null },
    role: 'OWNER', permissions: {},
    ledger: { available_cents: 0, reserved_cents: 0, spent_cents: 0, deposited_cents: 0, spent_this_month_cents: 0 },
    metrics_30d: null, campaign_counts: {}, pending_verification: false,
  },
  ads_account_timeseries: [],
  ads_list_campaigns: { items: [], limit: 25, offset: 0, total: 0 },
  ads_billing_overview: {
    ledger: { available_cents: 0, reserved_cents: 0, spent_cents: 0, deposited_cents: 0, currency: 'EUR' },
    entries: [], payments: [], limits: { min_deposit_cents: 2000, max_deposit_cents: 1000000 },
  },
  ads_report: {
    totals: { impressions: 0, viewable_impressions: 0, clicks: 0, conversions: 0, spend_cents: 0 }, rows: [], series: [],
  },
};

const PAGE_HEADINGS: Record<string, string> = { '/': 'Overview', '/campaigns': 'Campaigns', '/billing': 'Billing', '/reports': 'Reports' };

// This suite checks shell boundaries, not cold disk/transform latency. Import
// every real route under test before starting the DOM assertion deadlines;
// the social-import probes above remain active during these imports.
const [{ AdsApp }] = await Promise.all([
  import('./AdsApp'), import('./pages/Overview'), import('./pages/Campaigns'),
  import('./pages/Billing'), import('./pages/Reports'),
]);

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeAll(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // What startAdsApp's bootAdsLanguage() does before the first render; English, so the
  // assertions below read the same text a reader on an English device sees.
  const [{ setActiveAdsLanguage }, { default: en }] = await Promise.all([import('./i18n/runtime'), import('./i18n/en')]);
  setActiveAdsLanguage('en', en);
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/api/ads/session')) return Response.json({ authenticated: true, user_id: 'u1', csrf_token: 'csrf' });
    const name = decodeURIComponent(url.split('/api/ads/rpc/')[1] ?? '');
    return Response.json({ data: RESPONSES[name] ?? null });
  }));
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe.each(Object.keys(PAGE_HEADINGS))('direct load of ads.immitrip.com%s', (route) => {
  it('renders the Ads Manager shell and no social shell', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(createElement(MemoryRouter, { initialEntries: [route] }, createElement(AdsApp)));
    });
    await vi.waitFor(() => {
      expect(container!.querySelector('h1')?.textContent).toBe(PAGE_HEADINGS[route]);
    }, { timeout: 5000 });

    // The Ads shell and its navigation.
    const shell = container!.querySelector('[data-testid="ads-manager-shell"]');
    expect(shell).not.toBeNull();
    const navLabels = [...container!.querySelectorAll('nav[aria-label]')].map((nav) => nav.getAttribute('aria-label'));
    expect(navLabels).toContain('Ads Manager');
    for (const label of ['Overview', 'Campaigns', 'Ad sets', 'Ads', 'Creatives', 'Audiences', 'Reports', 'Billing', 'Team', 'Verification', 'Settings', 'Help']) {
      expect(container!.querySelector(`aside a[href]`) && [...container!.querySelectorAll('aside a')].some((a) => a.textContent === label), label).toBe(true);
    }
    // Staff-only administration is not offered to an advertiser.
    expect([...container!.querySelectorAll('a')].some((a) => a.getAttribute('href') === '/admin')).toBe(false);

    // Nothing of HIMMIH's social shell: no social modules were imported…
    expect(socialImports).toEqual([]);
    // …and none of its surfaces are in the DOM: sidebar, stories, feed, news rail, social search,
    // jobs and accommodation rails all link into HIMMIH routes that do not exist on this host.
    const hrefs = [...container!.querySelectorAll('a[href]')].map((a) => a.getAttribute('href') ?? '');
    for (const social of ['/feed', '/stories', '/news', '/search', '/jobs', '/accommodation', '/tourism', '/marketplace', '/messages', '/profile', '/shorts']) {
      expect(hrefs.some((href) => href === social || href.startsWith(`${social}/`) || href.startsWith(`${social}?`)), social).toBe(false);
    }
    const text = container!.textContent ?? '';
    expect(text).not.toMatch(/Pesquisar no HIMMIH|Search on HIMMIH|Buscar en HIMMIH|Rechercher sur HIMMIH|Search HIMMIH(?! Ads)|Stories|Empregos|Alojamento|Marketplace|Notícias/);
    // Overview keeps the shell topbar (Ads search only). Off Overview the general header is gone —
    // only the open page's chrome remains (owner: page-only header).
    const headerSearch = [...container!.querySelectorAll('header input')];
    if (route === '/') {
      expect(container!.querySelector('[data-testid="ads-shell-topbar"]')).not.toBeNull();
      expect(headerSearch.map((input) => input.getAttribute('placeholder'))).toEqual(['Search campaigns, creatives, pages']);
    } else {
      expect(container!.querySelector('[data-testid="ads-shell-topbar"]')).toBeNull();
      expect(headerSearch).toEqual([]);
    }
    for (const input of container!.querySelectorAll('input')) expect(input.getAttribute('placeholder') ?? '').not.toMatch(/HIMMIH/);
  });
});
