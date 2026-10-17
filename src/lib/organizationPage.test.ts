import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';
import { organizationPath, toOrganizationPage } from './organizationPage';

const ORG = '33333333-3333-4333-8333-333333333333';
const PICTURE = `/media/org-branding/${ORG}/aaaaaaaa-0000-4000-8000-000000000001.webp`;

describe("an organization's page", () => {
  it('lives under one route, which the app declares, and is reached only through the Worker', () => {
    expect(organizationPath(ORG)).toBe(`/organization/${ORG}`);
    expect(organizationPath('a/b')).toBe('/organization/a%2Fb');
    expect(readSource('src/App.tsx')).toContain('<Route path="/organization/:id" element={<OrganizationPage />} />');
    const CLIENT = readSource('src/lib/organizationPage.ts');
    expect(CLIENT).toContain('/api/org/page?');
    // A table read is `.from('x')` with a quote; `Array.from(` is not one (the direct-db audit's own rule).
    expect(CLIENT).not.toMatch(/supabase|\.rpc\(|\.from\(['"`]/);
    expect(readSource('src/pages/OrganizationPage.tsx')).not.toMatch(/supabase|\.rpc\(|\.from\(['"`]/);
  });

  it('draws what the Worker sent and leaves out whatever is not what it should be', () => {
    const page = toOrganizationPage({
      organization: {
        id: ORG, name: 'The Kubiiko', org_type: 'COMPANY', industry: 'Retail', country_code: 'PT', city: 'Lisboa',
        website_url: 'https://kubiiko.example/shop', description: 'Watches and more.', verified: true,
        logo_url: PICTURE, cover_url: 'https://evil.example/cover.jpg',
      },
      viewer_is_member: false, shop_open: true,
      stats: { sales: 7, products: 2, open_jobs: -3 },
      categories: [{ id: 'relogios_acessorios', count: 2 }, { id: 'not_a_category', count: 9 }],
      products: [{ id: 'p1', name: 'Watch', price: 12, category: 'gastronomy', subcategory: 'relogios_acessorios', image: '/media/market-listings/x.jpg', is_mine: false, available: true }, 'junk'],
      has_more: true,
      jobs: [{ id: 'j1', title: 'Shop assistant', city: 'Lisboa', country_code: 'PT', workplace: 'ONSITE' }, { id: 7 }],
    }, '/fallback.png');
    expect(page.organization).toMatchObject({ id: ORG, name: 'The Kubiiko', orgType: 'COMPANY', countryCode: 'PT', verified: true, logoUrl: PICTURE });
    // A cover that is not one the organization uploaded is not drawn.
    expect(page.organization.coverUrl).toBeNull();
    expect(page.organization.websiteUrl).toBe('https://kubiiko.example/shop');
    expect(page.stats).toEqual({ sales: 7, products: 2, openJobs: 0 });
    expect(page.categories).toEqual([{ id: 'relogios_acessorios', count: 2 }]);
    expect(page.products).toHaveLength(1);
    expect(page.products[0]).toMatchObject({ id: 'p1', name: 'Watch', displayCategory: 'relogios_acessorios' });
    expect(page.hasMore).toBe(true);
    expect(page.jobs).toEqual([{ id: 'j1', title: 'Shop assistant', city: 'Lisboa', countryCode: 'PT', workplace: 'ONSITE' }]);
  });

  it('never links an address that is not https, and survives an empty or odd answer', () => {
    const page = toOrganizationPage({ organization: { id: ORG, name: 'X', website_url: 'javascript:alert(1)', org_type: 'ALIEN', country_code: 'portugal' } }, '/f.png');
    expect(page.organization.websiteUrl).toBeNull();
    expect(page.organization.orgType).toBeNull();
    expect(page.organization.countryCode).toBeNull();
    expect(toOrganizationPage({ organization: { website_url: 'http://plain.example' } }, '/f.png').organization.websiteUrl).toBeNull();
    expect(toOrganizationPage(null, '/f.png')).toMatchObject({ products: [], jobs: [], categories: [], hasMore: false, shopOpen: false });
  });

  it('opens from "Vendido por" on a product and from the organization on a job', () => {
    expect(readSource('src/pages/MarketPage.tsx')).toContain('<Link to={organizationPath(item.organization.id)} className="ui-row ui-row--media market-org-row">');
    expect(readSource('src/pages/JobsPage.tsx')).toContain('<OrganizationLine organization={job.organization} linked />');
  });

  // The owner's rules, written down so a later change cannot undo them quietly.
  it('lists the products right after the search, with the category in the filter and "Ver mais" only when there is more', () => {
    const PAGE = readSource('src/pages/OrganizationPage.tsx');
    // 2026-10-10 — "Os produtos devem estar mesmo aí fora" / "a categoria deve estar no botão de filtro": no category section.
    expect(PAGE).not.toContain('MarketCategoryGrid');
    expect(PAGE).toContain("<FilterDialog title={t('filters')} triggerLabel={t('filters')}>");
    // "Logo depois do botão de pesquisa, devem aparecer os produtos".
    const search = PAGE.indexOf('<MarketSearchBar');
    const grid = PAGE.indexOf('<MarketProductGrid ');
    expect(search).toBeGreaterThan(-1);
    expect(grid).toBeGreaterThan(search);
    expect(PAGE.slice(search, grid)).not.toContain('<UiSectionLabel');
    // "Se for ao descer, ponha ver mais": the platform's footer, only while another page exists and under the page cap.
    expect(PAGE).toContain('hasMore={canLoadMore}');
    expect(PAGE).toContain('(page.data?.pages.length ?? 0) < INFINITE_QUERY_MAX_PAGES.directory');
    // It does not load by itself as it is scrolled: the button is the way.
    expect(PAGE).not.toContain('useLoadMoreOnVisible');
  });

  it('draws its search and its products exactly as a category page does', () => {
    // 2026-10-17 — "os cards e o input de pesquisa, como a página de produtos dentro duma categoria": the
    // category page's own search (its words too), its own grid of cards with the cart on each picture, and
    // its own loading grid. One component each, so the two pages cannot drift apart.
    const PAGE = readSource('src/pages/OrganizationPage.tsx');
    const CATEGORY = readSource('src/pages/MarketPage.tsx');
    for (const source of [PAGE, CATEGORY]) {
      expect(source).toMatch(/<MarketSearchBar(?:(?!\/>)[\s\S])*label=\{t\('marketSearchPlaceholder'\)\}/);
      expect(source).toMatch(/<MarketProductGrid items=\{\w+\} saving=\{saving\} updating=\{[\w.]+\} \/>/);
      expect(source).toContain("<MarketProductGridSkeleton label={t('searchingRealAds')} />");
      expect(source).not.toContain('<MarketProductCard');
    }
    // No second form of the card, and nothing on the organization's page restyles the search or the cards.
    expect(readSource('src/components/market/MarketProductCard.tsx')).not.toMatch(/\btile\b/);
    expect(readSource('src/components/market/market.css')).not.toMatch(/--tiles?\b/);
    expect(readSource('src/components/organization/organization.css')).not.toMatch(/\.market-(search|grid|cell)/);
  });

  it('draws the cover from the top of the page, under the bar, with the hill at every width', () => {
    const CSS = readSource('src/components/organization/organization.css');
    expect(CSS).toContain('aspect-ratio: 375 / 152;');
    expect(CSS).toMatch(/\.org-cover::after \{[^}]*clip-path: polygon\(/);
    // "A curva do cover não aparece no computador, deve aparecer": never switched off on a wide screen.
    expect(CSS).not.toMatch(/\.org-cover::after\s*\{\s*display:\s*none/);
    // The bar floats over the cover (transparent while the name is on the page).
    expect(CSS).toMatch(/\.ui-bar\.org-bar\.org-bar--quiet \{\s*background: transparent;/);
    const PAGE = readSource('src/pages/OrganizationPage.tsx');
    expect(PAGE).toContain("cn('market-bar org-bar', !nameUnderBar && 'org-bar--quiet')");
  });
});
