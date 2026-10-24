import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';
import { PAGE_TITLE_ROUTES } from '../lib/pageTitles';
import { PAGE_ICON_ROUTES } from '../lib/pageIcons';

/**
 * Source rules for the Intelligent Immigration Dashboard (/relocation) and the AI
 * assessment (/assessment) — the same source-text approach as bundleSplitting.test.ts.
 *
 * The two pages read and write ONLY through the Worker (GET /api/relocation/dashboard,
 * POST /api/ai/tools/run, /api/ai/assessment): no direct Supabase call (the
 * direct-db-audit ceiling), every external link through safeExternalHref, and the
 * routes gated on a session like /my-journey.
 */

const APP_SOURCE = readSource('src/App.tsx');
const RELOCATION_SOURCES = [
  'src/pages/RelocationDashboardPage.tsx',
  'src/components/relocation/RelocationDashboardView.tsx',
  'src/components/relocation/RelocationDashboardSkeleton.tsx',
  'src/pages/AssessmentPage.tsx',
  'src/components/relocation/RelocationCards.tsx',
  'src/components/relocation/QuickActions.tsx',
  'src/components/relocation/DashboardAssistant.tsx',
  'src/components/relocation/dialogs.tsx',
  'src/lib/relocationClient.ts',
  'src/lib/assessmentClient.ts',
].map((file) => [file, readSource(file)] as const);

describe('relocation dashboard and assessment pages', () => {
  it('are lazy routes gated on a session, exactly like /my-journey', () => {
    expect(APP_SOURCE).toMatch(/const RelocationDashboardPage = lazy\(/);
    expect(APP_SOURCE).toMatch(/const AssessmentPage = lazy\(/);
    expect(APP_SOURCE).toContain('<Route path="/relocation" element={session ? <RelocationDashboardPage /> : <Navigate to="/auth" replace />} />');
    expect(APP_SOURCE).toContain('<Route path="/assessment" element={session ? <AssessmentPage /> : <Navigate to="/auth" replace />} />');
  });

  it('have a page title and a mobile header icon registered', () => {
    expect(PAGE_TITLE_ROUTES).toContainEqual(['/relocation', 'relocTitle']);
    expect(PAGE_TITLE_ROUTES).toContainEqual(['/assessment', 'assessTitle']);
    expect(PAGE_ICON_ROUTES.some(([route]) => route === '/relocation')).toBe(true);
    expect(PAGE_ICON_ROUTES.some(([route]) => route === '/assessment')).toBe(true);
  });

  it.each(RELOCATION_SOURCES)('%s never talks to the database directly', (_file, source) => {
    expect(source).not.toMatch(/supabase\.(from|rpc)\(/);
    expect(source).not.toMatch(/from ['.\/]+lib\/supabase'/);
  });

  it.each(RELOCATION_SOURCES)('%s only renders external links through safeExternalHref', (_file, source) => {
    const hrefs = Array.from(source.matchAll(/href=\{([^}]*)\}/g)).map((match) => match[1]);
    for (const href of hrefs) expect(href).toMatch(/^safeExternalHref\(/);
    expect(source).not.toMatch(/dangerouslySetInnerHTML/);
  });

  it('sends the Worker a bearer token minted by freshAccessToken, never a cached session', () => {
    for (const [file, source] of RELOCATION_SOURCES) {
      if (!file.endsWith('Client.ts')) continue;
      expect(source).toContain("from './freshAccessToken'");
      expect(source).not.toMatch(/getSession\(\)/);
    }
  });

  it('scrolls the assistant\'s chat box to its newest line, never the page around it', () => {
    // scrollIntoView moves every scrollable ancestor too: it threw the member down to the panel as soon as the conversation loaded.
    const assistant = readSource('src/components/relocation/DashboardAssistant.tsx');
    expect(assistant).not.toContain('scrollIntoView');
    expect(assistant).toContain('box.scrollTop = box.scrollHeight');
  });

  it('treats the member\'s own click as the confirmation of a write, and the assistant\'s proposal as pending until confirmed', () => {
    const view = readSource('src/components/relocation/RelocationDashboardView.tsx');
    expect(view).toContain('runConfirmedTool({ tool, args, language }, async () => true, userId)');
    const assistant = readSource('src/components/relocation/DashboardAssistant.tsx');
    expect(assistant).toContain('confirmToken: proposal.token');
    expect(assistant).toMatch(/onProposals:/);
  });
});
