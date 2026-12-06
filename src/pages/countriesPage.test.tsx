// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const community = vi.hoisted(() => ({
  data: {
    totalUsers: 10,
    countries: [
      {
        id: 'PT', name: 'PT', flag: '🇵🇹', members: 1530, groups: 3, eventsOrganized: 0, nextEvent: null,
        leader: { id: 'leader-1', full_name: 'Joana Líder', avatar_url: null },
        subGroups: [
          { id: 'g1', name: 'Brasileiros em Portugal', flag: '🇧🇷', member_count: 30 },
          { id: 'g2', name: 'Angolanos em Portugal', flag: '🇦🇴', member_count: 1200 },
          { id: 'g3', name: 'Cabo-verdianos em Portugal', flag: '🇨🇻', member_count: 300 },
        ],
      },
      { id: 'FR', name: 'FR', flag: '🇫🇷', members: 5, groups: 1, eventsOrganized: 0, nextEvent: null, leader: null, subGroups: [{ id: 'g9', name: 'Angolanos em França', flag: '🇦🇴', member_count: 5 }] },
    ],
  },
}));
// A country's page is public: the Comunidade tab (the only part that reads the database) needs a session.
const auth = vi.hoisted(() => ({ session: { user: { id: 'u1' } } as { user: { id: string } } | null }));
vi.mock('../lib/AuthContext', () => ({ useAuth: () => ({ session: auth.session }) }));
vi.mock('../hooks/queries/useCommunity', () => ({ useCommunityData: () => ({ data: community.data, isLoading: false, isError: false }) }));
vi.mock('../hooks/useMyGroupIds', () => ({ useMyGroupIds: () => new Set(['g1']) }));
vi.mock('../components/Avatar', () => ({ Avatar: () => <span data-testid="avatar" /> }));
const reader = vi.hoisted(() => ({ language: 'pt' }));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: reader.language }) }));
vi.mock('../components/ui/PageFilters', () => ({
  filterSelectClassName: '',
  PageFilterBar: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('../components/ui/PageHeader', () => ({
  PageHeader: ({
    title,
    search,
  }: {
    title: React.ReactNode;
    search?: {
      open: boolean;
      value: string;
      onValueChange: (value: string) => void;
      onOpenChange: (open: boolean) => void;
      label: string;
    };
  }) => (
    <header>
      <h1>{title}</h1>
      {search ? (
        search.open ? (
          <input
            aria-label="search"
            value={search.value}
            onChange={(event) => search.onValueChange(event.target.value)}
          />
        ) : (
          <button type="button" aria-label={search.label} onClick={() => search.onOpenChange(true)}>
            search
          </button>
        )
      ) : null}
    </header>
  ),
}));
vi.mock('../lib/savedCollections', () => ({
  fetchSavedEntry: async () => null,
  ensureSaved: async () => ({ savedItemId: 'saved-1', collectionIds: [] }),
  unsaveItems: async () => {},
}));
vi.mock('../lib/savePrompt', () => ({
  promptSaveToCollection: vi.fn(),
  dismissSavePrompt: vi.fn(),
}));
vi.mock('../lib/countryVisitorsClient', () => ({
  fetchCountryVisitors: async () => ({ total: 0, items: [] }),
}));

import { CountriesPage } from './CountriesPage';
import { CountryDetailPage } from './CountryDetailPage';
import { readSource } from '../test/readSource';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  auth.session = { user: { id: 'u1' } };
  reader.language = 'pt';
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

// The map files are static: serve them from public/, as the site does.
vi.stubGlobal('fetch', vi.fn(async (url: string) => {
  const file = `public${url}`;
  return fs.existsSync(file) ? new Response(fs.readFileSync(file, 'utf8')) : new Response('', { status: 404 });
}));

/** Waits for the map file to be read and drawn (a static fetch, then a render). */
async function waitFor(selector: string) {
  for (let attempt = 0; attempt < 50 && !host.querySelector(selector); attempt++) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
  }
}

function render(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => root.render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/countries" element={<CountriesPage />} />
          <Route path="/countries/:id" element={<CountryDetailPage />} />
          <Route path="/auth" element={<div data-testid="login" />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  ));
}

describe('Destinos: the list', () => {
  it('lists the 244 ISO countries under their continents, with no invented figure', () => {
    render('/countries');
    const rows = Array.from(host.querySelectorAll('a.ui-list-row'));
    expect(rows).toHaveLength(244);
    expect(host.textContent).toContain('244 países · 5 continentes');
    const portugal = rows.find((row) => row.getAttribute('href') === '/countries/pt')!;
    expect(portugal.textContent).toContain('Portugal');
    expect(portugal.textContent).toContain('Lisboa · Europa do Sul');
    expect(portugal.querySelector('.ui-list-badge')?.textContent).toBe('Guia');
    // Its flag, not its letters: a circle with no frame or background.
    const flag = portugal.querySelector('img')!;
    expect(flag.getAttribute('src')).toBe('https://flagcdn.com/w80/pt.png');
    expect(flag.className).toContain('rounded-full');
    expect(flag.className).toContain('object-cover');
    expect(portugal.querySelector('.my-group-flag')).toBeNull();
    expect(host.textContent).not.toMatch(/85%|successRate|hubStatistics/);
  });

  it('finds a country by its name in any language or by its capital', () => {
    render('/countries');
    const open = host.querySelector('button[aria-label="searchCountries"]') as HTMLButtonElement;
    act(() => { open.click(); });
    const input = host.querySelector('input[aria-label="search"]') as HTMLInputElement;
    const type = (value: string) => act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    type('luanda');
    expect(Array.from(host.querySelectorAll('a.ui-list-row')).map((row) => row.getAttribute('href'))).toEqual(['/countries/ao']);
    type('Germany');
    expect(Array.from(host.querySelectorAll('a.ui-list-row')).map((row) => row.getAttribute('href'))).toEqual(['/countries/de']);
  });
});

describe('Destinos: a country\'s page', () => {
  it('shows the practical guide in the reader\'s language: Kiswahili, English, French and Spanish', async () => {
    const expected: Record<string, string[]> = {
      sw: ['Mwongozo wa vitendo', 'Viza ya D7', '€800 - €1,200', 'Ureno', 'Mji mkuu'],
      en: ['Practical guide', 'D7 visa', '€800 - €1,200', 'Job seeker'],
      fr: ['Guide pratique', 'Visa D7', 'Recherche d\'emploi'],
      es: ['Guía práctica', 'Visado D7', 'Búsqueda de empleo'],
    };
    for (const [language, words] of Object.entries(expected)) {
      reader.language = language;
      render('/countries/pt');
      for (let attempt = 0; attempt < 50 && !(host.textContent ?? '').includes(words[1]); attempt++) {
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
      }
      const text = host.textContent ?? '';
      for (const word of words) expect(text, `${language}: ${word}`).toContain(word);
      expect(text, `${language}: no Portuguese guide text`).not.toContain('Procura de Trabalho');
    }
  });

  it('shows the facts, the agreements, the guide, the recommendations and the official sources', () => {
    render('/countries/pt');
    const text = host.textContent ?? '';
    for (const expected of ['Dados essenciais', 'Lisboa', '+351', 'Espanha', 'Espaço Schengen', 'CPLP', 'Guia prático', 'Recomendações para quem emigra', 'Fontes oficiais', 'vistos.mne.gov.pt']) {
      expect(text, expected).toContain(expected);
    }
    expect(host.querySelectorAll('ol.ui-card > li').length).toBeGreaterThanOrEqual(8);
    const external = host.querySelector('a[href^="https://vistos.mne.gov.pt"]')!;
    expect(external.getAttribute('rel')).toBe('noopener noreferrer');
    expect(host.querySelector('a[href="/countries/es"]')?.textContent).toBe('Espanha');
    expect(host.querySelector('a[href="/jobs?location=Portugal"]')).not.toBeNull();
  });

  it('is a page of its own, organized: the country\'s header, an index of its sections, then the sections', () => {
    render('/countries/pt');
    expect(host.querySelector('.country-hero .country-hero-name')?.textContent).toBe('Portugal');
    // Portugal's capital cover is the Commons Lisbon still (country-true).
    const heroMedia = host.querySelector('.country-hero-media') as HTMLImageElement | null;
    expect(heroMedia).not.toBeNull();
    const heroSrc = heroMedia?.getAttribute('src') || '';
    expect(heroSrc.toLowerCase()).toMatch(/lisbon|lisboa|wikimedia/);
    expect(host.querySelector('.country-hero')).not.toBeNull();
    expect(host.querySelector('.country-hero-slogan')).not.toBeNull();
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('DestinosGlobe');
    expect(readSource('src/components/countries/DestinosGlobe.tsx')).toContain("type: 'globe'");
    expect(readSource('src/components/countries/DestinosGlobe.tsx')).toContain('vertical-perspective');
    // Pull anywhere on the profile reveals the globe under the card; create-trip in footer.
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain("setSheetSnap('full')");
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('keepGlobeOpenOnNavigate');
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('pageCardRef');
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('country-pull-globe');
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('pullMapArmed');
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain("addEventListener('touchmove'");
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('country-globe-sheet--full');
    expect(readSource('src/lib/destinosGlobeSheet.ts')).toContain('SHEET_FULL_VH = 100');
    expect(readSource('src/lib/destinosGlobeSheet.ts')).toContain('SHEET_MINI_VH');
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('settleDestinosSheet');
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('country-globe-sheet--mini');
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('translate3d');
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('country-globe-sheet-card');
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('country-create-dock');
    expect(readSource('src/components/countries/DestinosGlobe.tsx')).toContain('destinos-country-line');
    expect(readSource('src/components/countries/DestinosGlobe.tsx')).toContain('#1d9bf0');
    // Delimitation is the map outline only — never a blue ring on the pin.
    expect(readSource('src/components/countries/DestinosGlobe.tsx')).toContain('centerActiveCountry');
    expect(readSource('src/components/countries/DestinosGlobe.tsx')).toContain('showGlobeOverview');
    expect(readSource('src/components/countries/DestinosGlobe.tsx')).toContain('destinosCameraEasing');
    expect(readSource('src/components/countries/DestinosGlobe.tsx')).not.toContain('destinos-globe-pin--active');
    expect(readSource('src/components/countries/destinosGlobe.css')).not.toContain('destinos-globe-pin--active');
    expect(readSource('src/components/countries/destinosGlobe.css')).toContain('destinos-globe--space');
    expect(readSource('src/lib/destinosGlobeCamera.ts')).toContain('visibleMapPadding');
    expect(readSource('src/lib/destinosGlobeCamera.ts')).toContain('GLOBE_OVERVIEW_ZOOM');
    expect(readSource('src/lib/destinosGlobeCamera.ts')).toContain('isGlobeOverviewSheet');
    // Globe pins: only in-view + larger countries until zoomed in; no ghosts under sheet.
    expect(readSource('src/components/countries/DestinosGlobe.tsx')).toContain('chooseVisibleDestinosPins');
    expect(readSource('src/components/countries/DestinosGlobe.tsx')).toContain('syncGlobePinVisibility');
    expect(readSource('src/components/countries/DestinosGlobe.tsx')).toContain('sheetBottomPadPx');
    expect(readSource('src/lib/destinosGlobePins.ts')).toContain('minAreaForGlobeZoom');
    expect(readSource('src/lib/destinosGlobePins.ts')).toContain('isFacingGlobeCamera');
    expect(readSource('src/lib/destinosGlobePins.ts')).toContain('maxPinsForZoom');
    expect(readSource('src/components/countries/destinosGlobe.css')).toContain('visibility: hidden');
    // Platform-wide: pure satellite, vivid/sharp raster; no POI teardrops.
    expect(readSource('src/components/countries/DestinosGlobe.tsx')).toContain('declutterHybridStyle');
    expect(readSource('src/components/countries/DestinosGlobe.tsx')).toContain('enhanceSatelliteImagery');
    expect(readSource('src/lib/maptilerPlatform.ts')).toContain('isPlatformPoiLayerId');
    expect(readSource('src/lib/maptilerPlatform.ts')).toContain("MAPTILER_INTERACTIVE_STYLE = 'satellite'");
    expect(readSource('src/lib/maptilerPlatform.ts')).toContain("MAPTILER_STATIC_STYLE = 'satellite'");
    expect(readSource('src/lib/maptilerPlatform.ts')).toContain('SATELLITE_RASTER_ENHANCE');
    expect(readSource('src/lib/placeFeedCover.ts')).toContain('MAPTILER_STATIC_STYLE');
    expect(readSource('src/pages/countryDetail.css')).toContain('.country-globe-sheet--full');
    expect(readSource('src/pages/countryDetail.css')).toContain('.country-globe-sheet--mini');
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('pullCornerRadius');
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('--country-pull-radius');
    // Pull-open settles at peek; second pull-down lands mini; swipe-up to full = same page.
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain("setSheetSnap('peek')");
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain("next === 'full'");
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('countryBelowHero');
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('slideCoverDown');
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('slideCoverUp');
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('country-cover-rail');
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('desktopLayout');
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('country-page-shell--globe');
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('desktopMiniFree');
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('country-globe-up-fab');
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('country-page-stage');
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('stageRef');
    expect(readSource('src/pages/countryDetail.css')).toContain('.country-cover-rail');
    expect(readSource('src/pages/countryDetail.css')).toContain('.country-page-shell--globe');
    expect(readSource('src/pages/countryDetail.css')).toContain('.country-globe-up-fab');
    expect(readSource('src/pages/countryDetail.css')).toContain('country-page-shell--globe-free');
    expect(readSource('src/pages/countryDetail.css')).toContain('.country-page-stage');
    expect(readSource('src/pages/countryDetail.css')).toContain('position: absolute !important');
    expect(readSource('src/lib/destinosGlobeSheet.ts')).toContain("return 'mini'");
    // Peek: facts card overlaps the capa bottom (mockup); other layouts untouched.
    expect(readSource('src/pages/countryDetail.css')).toContain('.country-globe-sheet--peek .country-globe-sheet-body');
    expect(readSource('src/pages/countryDetail.css')).toContain('margin-top: -3.75rem');
    expect(readSource('src/pages/countryDetail.css')).toContain('.country-page-card');
    expect(readSource('src/pages/countryDetail.css')).toContain('.country-pull-globe');
    expect(readSource('src/pages/countryDetail.css')).toContain('--country-pull-radius');
    expect(readSource('src/pages/countryDetail.css')).toContain('.country-create-dock');
    expect(readSource('src/pages/countryDetail.css')).toContain('.country-hero-back');
    expect(readSource('src/App.tsx')).toContain('isCountryDetailRoute');
    expect(host.querySelector('.country-hero-back')).not.toBeNull();
    expect(host.querySelector('.country-page-card')).not.toBeNull();
    expect(host.querySelector('.country-create-trip')?.textContent).toMatch(/viagem|trip|voyage|viaje/i);
    expect(host.querySelectorAll('.country-hero-action').length).toBe(2);
    const flag = host.querySelector('.country-hero-flag img')!;
    expect(flag.getAttribute('src')).toBe('https://flagcdn.com/w80/pt.png');
    expect(flag.getAttribute('srcset')).toBe('https://flagcdn.com/w160/pt.png 2x');
    expect(flag.className).toContain('rounded-full');
    expect(host.querySelector('.country-hero-flag')?.textContent).toBe('');
    expect(Array.from(host.querySelectorAll('.country-quick dt')).map((term) => term.textContent)).toEqual(['Capital', 'Línguas oficiais', 'Moeda', 'Visitantes']);
    const index = Array.from(host.querySelectorAll('nav.country-index a'));
    expect(index.map((link) => link.textContent)).toEqual(['Essenciais', 'Acordos', 'Guia prático', 'Recomendações', 'Fontes oficiais', 'Na HIMMIH TRIP']);
    for (const link of index) expect(host.querySelector(link.getAttribute('href')!), link.getAttribute('href')!).not.toBeNull();
    expect(host.querySelector('.country-main #country-recommendations')).not.toBeNull();
    expect(host.querySelector('.country-aside #country-essentials')).not.toBeNull();
  });

  it('each recommendation is expandable: its title shows, its advice opens on a tap', () => {
    render('/countries/pt');
    const items = Array.from(host.querySelectorAll('#country-recommendations ol > li > details')) as HTMLDetailsElement[];
    expect(items.length).toBeGreaterThanOrEqual(8);
    expect(items.every((item) => !item.open)).toBe(true);
    const first = items[0];
    expect(first.querySelector('summary')?.textContent).toContain('1');
    expect(first.querySelector('summary')?.textContent).toContain('Saiba se precisa de visto');
    expect(first.querySelector('summary')?.textContent).not.toContain('Se é cidadão da UE');
    expect(first.querySelector('.country-step-body')?.textContent).toContain('Se é cidadão da UE');
    act(() => { (first.querySelector('summary') as HTMLElement).click(); });
    expect(first.open).toBe(true);
  });

  it('has Visão geral, Turismo and Comunidade; the Comunidade tab lists every group of the country', () => {
    render('/countries/pt');
    const tabs = Array.from(host.querySelectorAll('[role="tab"]'));
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Visão geral', 'Turismo', 'Comunidade']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(host.querySelector('[data-testid="country-community-group"]')).toBeNull();

    act(() => { (tabs[2] as HTMLButtonElement).click(); });
    expect(host.querySelectorAll('[role="tab"]')[2].getAttribute('aria-selected')).toBe('true');
    const groups = Array.from(host.querySelectorAll('[data-testid="country-community-group"]'));
    expect(groups.map((row) => row.querySelector('.ui-list-title')?.textContent)).toEqual(['Angolanos em Portugal', 'Cabo-verdianos em Portugal', 'Brasileiros em Portugal']);
    expect(host.textContent).not.toContain('Angolanos em França');
    expect(host.textContent).toContain('Joana Líder');
    expect(host.textContent).toContain('officialNationalLeaderBadge');
    expect(host.textContent).toContain('0 eventsOrganizedCount — noUpcomingCommunityEvent');
    expect(groups[2].querySelector('button')?.textContent).toContain('groupOpen');
    expect(groups[0].querySelector('button')?.textContent).toContain('enterGroup');
    expect(host.querySelector('#country-recommendations')).toBeNull();
  });

  it('opens straight on the Comunidade tab from its link, and says so when a country has no group yet', () => {
    render('/countries/pt');
    expect(host.querySelector('a[href="/countries/pt?tab=comunidade"]')).not.toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    render('/countries/jp?tab=comunidade');
    expect(host.querySelectorAll('[role="tab"]')[2].getAttribute('aria-selected')).toBe('true');
    expect(host.textContent).toContain('Ainda não há grupos na Comunidade para este país.');
    expect(host.querySelector('a[href="/community"]')).not.toBeNull();
  });

  // The owner, 2026-10-30: the bars are there for everyone, and a visitor without a session who taps the
  // groups is asked to log in. The facts and the guide are the page — they are what search engines index.
  it('without a session the page keeps all tabs, and Comunidade asks for the login instead of reading the groups', () => {
    auth.session = null;
    render('/countries/pt');
    const tabs = Array.from(host.querySelectorAll('[role="tab"]'));
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Visão geral', 'Turismo', 'Comunidade']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(host.textContent).toContain('Lisboa');
    expect(host.textContent).toContain('Guia prático');
    expect(host.querySelector('#country-recommendations')).not.toBeNull();
    expect(host.querySelector('a.country-hero-back')?.getAttribute('href')).toBe('/');
    expect(host.querySelector('[data-testid="login"]')).toBeNull();

    act(() => { (tabs[2] as HTMLButtonElement).click(); });
    expect(host.querySelector('[data-testid="login"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="country-community-group"]')).toBeNull();
  });

  it('without a session, the link to the groups and a shared ?tab=comunidade address both lead to the login', () => {
    auth.session = null;
    render('/countries/pt');
    expect(host.querySelector('a[href="/countries/pt?tab=comunidade"]')).not.toBeNull();
    act(() => { (host.querySelector('a[href="/countries/pt?tab=comunidade"]') as HTMLAnchorElement).click(); });
    expect(host.querySelector('[data-testid="login"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="country-community-group"]')).toBeNull();

    act(() => root.unmount());
    root = createRoot(host);
    render('/countries/jp?tab=comunidade');
    expect(host.querySelector('[data-testid="login"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="country-community-group"]')).toBeNull();
  });

  it('owns the head on its path: the same title the server wrote, and the static layer goes once drawn', async () => {
    document.body.insertAdjacentHTML('beforeend', '<div id="seo-static"></div>');
    render('/countries/pt');
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 80)); });
    expect(document.title).toBe('Portugal: guia para imigrar | HIMMIH TRIP');
    expect(document.getElementById('seo-static')).toBeNull();
  });

  // The public-route list itself (and that the bare list is not in it) is pinned by publicRouteNarrowing.test.ts.
  it('the page owns its head on its path, which App\'s title hook leaves alone', () => {
    const app = readSource('src/App.tsx');
    // Country detail (and other pages with their own head) skip App's generic title hook.
    expect(app).toContain("location.pathname.startsWith('/countries/')");
    // Other SEO pages (formação) share the same early-return block; keep room for those lines.
    expect(app).toMatch(/startsWith\('\/countries\/'\)[\s\S]{0,400}return undefined;/);
  });

  it('the list and the country page are two routes, two pages', () => {
    const app = readSource('src/App.tsx');
    expect(app).toContain('<Route path="/countries" element={<CountriesPage />} />');
    expect(app).toContain('<Route path="/countries/:id" element={<CountryDetailPage />} />');
    expect(readSource('src/pages/CountriesPage.tsx')).not.toContain('countryGuides');
  });

  it('the overview starts with the country on its map, from its own small file', async () => {
    render('/countries/pt');
    await waitFor('.country-map svg');
    expect(fetch).toHaveBeenCalledWith('/geo/v1/maps/PT.json');
    const svg = host.querySelector('.country-main .country-map svg')!;
    expect(svg.getAttribute('aria-label')).toBe('Mapa de Portugal');
    expect(svg.querySelector('.country-map-country')?.getAttribute('d')?.length).toBeGreaterThan(50);
    expect(svg.querySelector('.country-map-land')?.getAttribute('d')?.length).toBeGreaterThan(50);
    // Overview body map leaves on Turismo; the globe opens only after a hero pull-down.
    act(() => { (host.querySelectorAll('[role="tab"]')[1] as HTMLButtonElement).click(); });
    expect(host.querySelector('.country-main .country-map')).toBeNull();
    expect(host.querySelector('.country-globe-stage')).toBeNull();
  });

  it('a microstate is drawn with a ring around it', async () => {
    render('/countries/va');
    await waitFor('.country-map svg');
    expect(host.querySelector('.country-map .country-map-ring')).not.toBeNull();
  });

  it('a country without a written guide still gets facts and recommendations', () => {
    render('/countries/AO');
    const text = host.textContent ?? '';
    expect(text).toContain('Luanda');
    expect(text).toContain('SADC');
    expect(text).not.toContain('Guia prático');
    expect(Array.from(host.querySelectorAll('nav.country-index a')).map((link) => link.textContent)).not.toContain('Guia prático');
    expect(host.querySelectorAll('ol.ui-card > li').length).toBeGreaterThanOrEqual(8);
  });

  it('a code outside the ISO list says so', () => {
    render('/countries/zz');
    expect(host.textContent).toContain('Este país não existe na lista ISO da plataforma.');
  });
});
