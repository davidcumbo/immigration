// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://business.immitrip.com/" }
/**
 * business.immitrip.com must render HIMMIH Business and nothing of HIMMIH's social shell or of Ads
 * Manager. Three layers are pinned, as for Ads (src/ads/shellIsolation.test.ts):
 *
 *  1. Module graph — nothing reachable from the Business entries is a social or Ads module, a
 *     social stylesheet or the Supabase client; and neither HIMMIH nor Ads reaches Business code.
 *  2. Runtime — rendering Business at direct URLs never imports a social or Ads module.
 *  3. DOM — the Business shell is present; the social navigation is not.
 */
import fs from 'node:fs';
import path from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { dayPart } from '../dashboard/DashKit';

const foreignImports = vi.hoisted(() => [] as string[]);
vi.mock('../App', () => { foreignImports.push('App'); return {}; });
vi.mock('../socialMain', () => { foreignImports.push('socialMain'); return {}; });
vi.mock('../components/Navigation', () => { foreignImports.push('Navigation'); return {}; });
vi.mock('../components/Feed', () => { foreignImports.push('Feed'); return {}; });
vi.mock('../lib/supabase', () => { foreignImports.push('supabase client'); return {}; });
vi.mock('../ads/AdsApp', () => { foreignImports.push('AdsApp'); return {}; });
vi.mock('../ads/main', () => { foreignImports.push('ads/main'); return {}; });

const ROOT = process.cwd();

function specifiers(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const found: string[] = [];
  for (const re of [/\bfrom\s*['"]([^'"]+)['"]/g, /\bimport\s*['"]([^'"]+)['"]/g, /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g]) {
    for (const match of code.matchAll(re)) found.push(match[1]);
  }
  return found;
}

function resolveLocal(fromFile: string, spec: string): string | null {
  const base = path.resolve(path.dirname(fromFile), spec.split('?')[0]);
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function moduleGraph(entries: string[]): { files: string[]; packages: Set<string> } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const queue = entries.map((entry) => path.join(ROOT, entry));
  while (queue.length) {
    const file = queue.pop()!;
    if (files.has(file)) continue;
    files.add(file);
    if (!/\.(tsx?|mjs|js)$/.test(file)) continue;
    for (const spec of specifiers(fs.readFileSync(file, 'utf8'))) {
      if (spec.startsWith('.')) {
        const resolved = resolveLocal(file, spec);
        expect(resolved, `${path.relative(ROOT, file)} imports unresolvable ${spec}`).not.toBeNull();
        queue.push(resolved!);
      } else {
        packages.add(spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]);
      }
    }
  }
  return { files: [...files].map((file) => path.relative(ROOT, file).split(path.sep).join('/')).sort(), packages };
}

describe('module graph isolation', () => {
  const business = moduleGraph(['src/business/entry.tsx', 'src/business/main.tsx']);

  it('business.html boots only the Business entry', () => {
    const html = fs.readFileSync(path.join(ROOT, 'business.html'), 'utf8');
    const scripts = [...html.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]);
    expect(scripts.filter((src) => src.startsWith('/src/'))).toEqual(['/src/business/entry.tsx']);
    expect(html).not.toMatch(/src\/main\.tsx|src\/ads\/|index\.css|fonts\.googleapis/);
  });

  it('reaches only Business code plus a short list of framework-free shared helpers', () => {
    const SHARED = new Set([
      'src/surface.ts',
      'src/lib/adsHandoff.ts',
      'src/lib/businessHandoff.ts',
      // Catalogue language for Business handoff / browser fallback (African UI → en/pt/fr/es/sw).
      'src/lib/i18n/officialLanguageFallback.ts',
      'src/lib/bootSplash.ts',
      'src/lib/bootSplashSession.ts',
      // Framework-free visual helpers, independent of all product shells.
      'src/lib/motion.ts',
      'src/lib/viewportMotion.ts',
      'src/lib/chunkRecovery.ts',
      // On-device image compression before a product photo is uploaded (the Worker measures it regardless).
      'src/lib/imageCompression.ts',
      'src/lib/installTextInputSecurity.ts',
      'src/lib/noPageZoom.ts',
      // Where this bundle runs and the addresses it must use there (the native app; a constant on the web).
      'src/lib/platform.ts',
      // Consent-gated Google Analytics (config, consent store, copy): framework-free.
      'src/lib/analytics/ga4Config.ts',
      'src/lib/analytics/cookieConsent.ts',
      'src/lib/analytics/cookieConsentCopy.ts',
      'src/lib/analytics/ga4.ts',
      'src/lib/safeUrl.ts',
      'src/lib/scrollLock.ts',
      // Pins Business/Ads dialogs to visualViewport while the soft keyboard is open.
      'src/lib/modalKeyboardFit.ts',
      'src/lib/textSecurity.ts',
      // The card-payment logic every app shares (plans and Panfilo.ai credits by card): wire types, the checkout host
      // allowlist, the navigation guard, the return-link reader, the confirm loop and the uuid test. No DOM framework,
      // no i18n and no Supabase may enter them; Business brings its own words and look (src/business/payments/card.tsx).
      'src/lib/paymentContract.ts',
      'src/lib/trustedCheckout.ts',
      'src/lib/navigateToCheckout.ts',
      'src/lib/paymentReturn.ts',
      'src/lib/paymentSettle.ts',
      'src/lib/isUuid.ts',
      // The account's look and Visão (text size, reading spacing, contrast, motion): framework-free.
      'src/lib/themeModes.ts',
      'src/lib/visionPreferences.ts',
      'src/lib/accountAccessibility.ts',
      'src/lib/reduceMotion.ts',
      // Platform UI face (Inter, self-hosted) — framework-free stylesheet injector.
      'src/lib/platformFonts.ts',
      // The bank-transfer reference parser and search the staff queues share (HB-/HC- here); it imports nothing.
      'src/lib/paymentReferences.ts',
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
      // Panfilo.ai's face in the shared chat (src/panfiloChat/PanfiloFace.tsx).
      'src/assets/images/panfilo-avatar.webp',
      // Platform version footer (Settings / Business / Ads) and its version string helper.
      'src/lib/PlatformVersionFooter.tsx',
      'src/lib/platformVersion.ts',
      // Shared assistant / Panfilo proposal helpers and data-usage preference (framework-free).
      'src/lib/assistantRuntime.ts',
      'src/lib/panfiloProposals.ts',
      'src/lib/dataUsage.ts',
      // Landing airport scene shared for Business boot splash atmosphere (no social shell).
      'src/lib/landing/LandingAirportScene.tsx',
      'src/lib/landing/sky.ts',
      // Card-kind constants the Business Panfilo Worker and client share (no DOM, no Supabase).
      'worker/business/panfilo/chatCardKinds.ts',
    ]);
    // The Professional Profile CV templates and HIMMIH BUY's vocabulary are shared with immitrip.com
    // on purpose: framework-free (no Supabase client, no app dictionary), and held to this same graph rule.
    // So is the dashboard kit, shared with the staff console's dashboards (React and CSS only), and the one
    // Panfilo.ai chat every product draws (AGENTS.md, "Panfilo.ai chats": React, the router and CSS only).
    // And the first-visit guide's engine (src/guide/: React and CSS only, words and data from each app) —
    // never its social side, src/guide/social/, which reaches the social app's client and dictionary.
    const SHARED_DIRS = ['src/business/', 'src/talentProfile/', 'src/market/', 'src/dashboard/', 'src/panfiloChat/', 'src/looks/', 'src/transferEvidence/', 'src/guide/', 'src/analytics/'];
    expect(business.files.filter((file) => !SHARED_DIRS.some((dir) => file.startsWith(dir)) && !SHARED.has(file))).toEqual([]);
    expect(business.files.filter((file) => file.startsWith('src/guide/social/'))).toEqual([]);
  });

  it('never reaches the social shell, Ads Manager, the Supabase client or social CSS', () => {
    expect(business.files.filter((file) => file.startsWith('src/ads/'))).toEqual([]);
    for (const forbidden of ['src/App.tsx', 'src/socialMain.tsx', 'src/lib/supabase.ts', 'src/lib/AuthContext.tsx', 'src/index.css', 'src/components/ui/surface.css']) {
      expect(business.files).not.toContain(forbidden);
    }
    for (const pkg of ['@supabase/supabase-js', '@tanstack/react-query', 'motion', 'recharts']) {
      expect(business.packages.has(pkg), `${pkg} reachable from the Business entry`).toBe(false);
    }
  });

  // Walks the whole social graph: slow on a loaded machine, so it gets its own time.
  it('neither HIMMIH social nor Ads Manager reaches Business code', () => {
    for (const entry of ['src/socialMain.tsx', 'src/ads/entry.tsx', 'src/ads/main.tsx']) {
      expect(moduleGraph([entry]).files.filter((file) => file.startsWith('src/business/')), entry).toEqual([]);
    }
  }, 60_000);

  it('the host router still imports no application module statically', () => {
    const main = fs.readFileSync(path.join(ROOT, 'src/main.tsx'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const staticImports = [...main.matchAll(/^import\s[^;]*?from\s*['"]([^'"]+)['"]/gm)].map((m) => m[1]);
    // platform.ts: where this bundle runs (the native app) — framework-free, loads nothing of either product.
    expect(staticImports.sort()).toEqual(['./lib/bootSplash', './lib/chunkRecovery', './lib/installTextInputSecurity', './lib/noPageZoom', './lib/platform', './surface']);
    expect(main).toContain("import('./business/main')");
  });
});

// ── 2 + 3. Rendering Business at direct URLs ─────────────────────────────────────────────
const ORG = '33333333-3333-4333-8333-333333333333';
const RESPONSES: Record<string, unknown> = {
  business_bootstrap: {
    access: {
      user_id: 'u1', display_name: 'Ana Costa', avatar_url: null, is_staff: false, is_business_admin: false,
      business_enabled: true, is_open: true, blocked: false, can_create_organization: true,
    },
    flags: { 'business.enabled': true, 'business.talent.enabled': false },
    organizations: [{ id: ORG, name: 'Escola Lisboa', org_type: 'SCHOOL', country_code: 'PT', status: 'active', verification_status: 'UNVERIFIED', role: 'OWNER' }],
    invitations: [],
  },
  business_get_organization: {
    id: ORG, name: 'Escola Lisboa', legal_name: 'Escola Lisboa Lda', org_type: 'SCHOOL', industry: null, size_band: null,
    country_code: 'PT', city: 'Lisboa', website_url: null, description: null, status: 'active', verification_status: 'UNVERIFIED',
    created_at: '2026-10-01T10:00:00Z', role: 'OWNER', tax_id: { country_code: 'PT', masked: '•••• 6789' }, member_count: 1,
    page: null, latest_verification: null,
  },
  business_list_members: { members: [{ user_id: 'u1', role: 'OWNER', created_at: '2026-10-01T10:00:00Z', full_name: 'Ana Costa', username: 'ana', avatar_url: null, is_self: true }], invitations: [] },
  business_my_pages: [],
};

// Talent's flag is off here, so Jobs and Talents (and the old /talent address, which now lands on
// Jobs) all show the product's "coming soon" page. The overview greets the member by first name.
const HEADINGS: Record<string, string> = {
  '/': `Good ${dayPart()}, Ana`, '/members': 'Team', '/organization': 'Organization', '/jobs': 'HIMMIH Talent', '/talents': 'HIMMIH Talent', '/talent': 'HIMMIH Talent',
};
let root: Root | null = null;
let container: HTMLDivElement | null = null;
const requested: string[] = [];

beforeAll(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const [{ setActiveBusinessLanguage }, { default: en }] = await Promise.all([import('./i18n/runtime'), import('./i18n/en')]);
  setActiveBusinessLanguage('en', en);
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    requested.push(url);
    if (url.endsWith('/api/biz/session')) return Response.json({ authenticated: true, user_id: 'u1', csrf_token: 'csrf' });
    const name = decodeURIComponent(url.split('/api/biz/rpc/')[1] ?? '');
    return Response.json({ data: RESPONSES[name] ?? null });
  }));
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe.each(Object.keys(HEADINGS))('direct load of business.immitrip.com%s', (route) => {
  it('renders the Business shell and nothing of HIMMIH social or Ads', async () => {
    const { BusinessApp } = await import('./BusinessApp');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(createElement(MemoryRouter, { initialEntries: [route] }, createElement(BusinessApp)));
    });
    await vi.waitFor(() => expect(container!.querySelector('main h1')?.textContent).toBe(HEADINGS[route]), { timeout: 5000 });

    expect(container!.querySelector('[data-testid="business-shell"]')).not.toBeNull();
    expect(foreignImports).toEqual([]);
    // Same-origin Business API only: never Supabase, never the Ads or social API.
    expect(requested.every((url) => url.startsWith('/api/biz/'))).toBe(true);
    const hrefs = [...container!.querySelectorAll('a[href]')].map((a) => a.getAttribute('href') ?? '');
    // (/jobs is Business's own Jobs area on this host, so it is not in this list.)
    for (const social of ['/feed', '/stories', '/saved', '/messages', '/profile', '/campaigns']) {
      expect(hrefs.some((href) => href === social || href.startsWith(`${social}/`)), social).toBe(false);
    }
    // Staff administration is not offered to a member.
    expect(hrefs).not.toContain('/admin');
    // The tax ID is only ever the masked value.
    expect(container!.textContent ?? '').not.toMatch(/123456789/);
  });
});
