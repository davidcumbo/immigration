import { describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({ supabase: {} }));

import { SPECIALIST_COLUMNS, summarizeReviews, toSpecialist } from './specialistsDirectory';
import { readSource } from '../test/readSource';

const row = (over: Partial<Parameters<typeof toSpecialist>[0]> = {}) => ({
  id: 'b1',
  owner_id: 'u1',
  business_name: 'Ana Advogada',
  categories: ['legal'],
  category: null,
  logo_url: null,
  address: 'Lisboa',
  is_verified: true,
  public_id: 'ana',
  ...over,
});

describe('a specialist card never shows what does not exist', () => {
  it('no reviews, no rating (it used to show an invented 4.8)', () => {
    const specialist = toSpecialist(row(), undefined);
    expect(specialist.rating).toBeNull();
    expect(specialist.reviews).toBe(0);
  });

  it('no address, no location (it used to say "Portugal")', () => {
    expect(toSpecialist(row({ address: null }), undefined).location).toBe('');
    expect(toSpecialist(row({ address: '   ' }), undefined).location).toBe('');
  });

  it('reviews, their average and their count', () => {
    const specialist = toSpecialist(row(), { rating: 4.3, reviews: 3 });
    expect(specialist.rating).toBe(4.3);
    expect(specialist.reviews).toBe(3);
  });

  it('a single legacy category counts as the list of one', () => {
    expect(toSpecialist(row({ categories: null, category: 'visa' }), undefined).categories).toEqual(['visa']);
  });
});

describe('one profile per person', () => {
  const PAGE = readSource('src/pages/SpecialistsPage.tsx');
  const MODULE = readSource('src/lib/specialistsDirectory.ts');

  it('a card carries the owner, whose profile it opens — the page is never a destination of its own', () => {
    expect(toSpecialist(row(), undefined).ownerId).toBe('u1');
    expect(SPECIALIST_COLUMNS.split(', ')).toContain('owner_id');
    expect(PAGE).toContain('const href = `/profile/${specialist.ownerId}`;');
    // No link is built to the page itself (the directory's own stylesheet lives under specialists/).
    expect(PAGE).not.toContain('`/specialists/');
  });

  it('lists pages with an owner only, on both reads: a page nobody owns has no profile to open', () => {
    expect(MODULE.split(".not('owner_id', 'is', null)")).toHaveLength(3);
    expect(MODULE).toContain('const owned = rows.filter(hasOwner);');
  });
});

describe('the fallback averages like the SQL function', () => {
  it('to one decimal, per specialist', () => {
    const summaries = summarizeReviews([
      { business_id: 'a', rating: 5 },
      { business_id: 'a', rating: 4 },
      { business_id: 'a', rating: 4 },
      { business_id: 'b', rating: 2 },
    ]);
    expect(summaries.get('a')).toEqual({ rating: 4.3, reviews: 3 });
    expect(summaries.get('b')).toEqual({ rating: 2, reviews: 1 });
    expect(summaries.has('c')).toBe(false);
  });
});

describe('what /specialists reads', () => {
  const PAGE = readSource('src/pages/SpecialistsPage.tsx');
  const MODULE = readSource('src/lib/specialistsDirectory.ts');

  it('only the columns a card draws — no e-mail, phone, bio or moderation fields', () => {
    for (const column of ['email', 'phone', 'bio', 'admin_message', 'deactivation_reason', '*']) {
      expect(SPECIALIST_COLUMNS.split(', '), column).not.toContain(column);
    }
  });

  it('never every review on the platform: the ratings of the specialists listed', () => {
    expect(PAGE).not.toContain("from('reviews')");
    expect(MODULE).toContain("supabase.rpc('specialist_review_summaries'");
    expect(MODULE).toContain(".in('business_id', [...businessIds])");
  });

  it('a page of the directory at a time, searched by the platform search index', () => {
    expect(PAGE).toContain("searchType: 'business',");
    expect(PAGE).toContain('browse: (range) => fetchSpecialistsPage(range, filters),');
    expect(MODULE).toContain('.range(range.from, range.to);');
    // The category and location are applied by the database while browsing.
    expect(MODULE).toContain("if (filters.location) query = query.eq('address', filters.location);");
  });

  it('a later page never reorders the cards already shown (the personal order is per page)', () => {
    expect(PAGE).toContain('return directory.pages.flatMap((page) => {');
  });

  it('the rating is drawn only when there are reviews, as bare stars in the blue', () => {
    expect(PAGE).toContain('{specialist.rating !== null && (');
    expect(PAGE).toContain('<span className="specialist-card-rating" role="img"');
    expect(readSource('src/components/specialists/specialists.css')).toContain('.specialist-card-rating > svg.specialist-star-on { fill: var(--color-accent); }');
  });

  // The owner, 2026-10-17: "os cards e o input de pesquisa, como a página de produtos dentro duma
  // categoria"; "aí onde tem o carrinho no card, deve ter o símbolo de verificado (se for especialista
  // verificado)", "deve ser responsivo"; "os especialistas não têm preço, organize de acordo o que aí
  // existe"; and "não mandei editar nada no HIMMIH BUY".
  it('lays out its search and its cards like a category page, with what a specialist has', () => {
    // Its own search and cards: nothing from HIMMIH BUY is imported, so nothing there changes this page.
    expect(PAGE).not.toMatch(/components\/market|market\.css|Market[A-Z]\w*/);
    expect(PAGE).toContain('<DirectorySearchBar');
    expect(readSource('src/components/ui/DirectorySearchBar.tsx')).toContain('<div role="search" className={className ? `directory-search ${className}` : \'directory-search\'} data-guide="directory-search">');
    expect(PAGE).toContain("<FilterDialog title={t('filters')} triggerLabel={t('filters')}>");
    expect(PAGE).not.toContain('PageFilterBar');
    expect(PAGE).toMatch(/className=\{cn\('specialist-grid transition-opacity'/);
    // On the photo: the directory's gradient, the name at its foot, and at the top corner the rating
    // (when there are reviews) to the left of the bare seal (when HIMMIH verified the specialist).
    expect(PAGE).toContain('<span className="specialist-card-shade bg-gradient-to-t from-surface via-transparent to-black/40" aria-hidden="true" />');
    expect(PAGE).toContain('<span className="specialist-card-name">{specialist.name}</span>');
    const marks = PAGE.slice(PAGE.indexOf('<div className="specialist-card-marks">'));
    expect(marks.indexOf('specialist-card-rating')).toBeGreaterThan(-1);
    expect(marks.indexOf('specialist-card-rating')).toBeLessThan(marks.indexOf('<VerifiedBadge'));
    expect(PAGE).toContain("{specialist.isVerified && <VerifiedBadge className=\"specialist-card-seal\" label={t('verified')} />}");
    expect(PAGE).not.toMatch(/ui-control specialist-card-seal|VerifiedBadge[^>]*\bring\b/);
    // No price, and no booking button on the card: the category, the place, and the menu of services.
    expect(PAGE).not.toMatch(/price/i);
    expect(PAGE).not.toContain('openBooking');
    expect(PAGE).not.toContain("t('bookConsultation')");
    // Stars only, no number; the place under them.
    expect(PAGE).not.toContain('specialist.rating.toFixed(1)} (');
    expect(PAGE).toContain('<span className="specialist-card-place">');
    expect(PAGE).toContain("<Link to={`${href}?tab=services`}");
    const CSS = readSource('src/components/specialists/specialists.css');
    expect(CSS).not.toMatch(/\.market-/);
    expect(CSS).toMatch(/\.specialist-card \{\s*container-type: inline-size;/);
    // The name is sized from the card and held inside it: two lines at most, inset from every edge.
    expect(CSS).toMatch(/font-size: calc\(clamp\(13px, 8\.6cqi, 19px\) \* var\(--a11y-text, 1\)\);/);
    expect(CSS).toMatch(/body \.specialist-card-name \{[^}]*-webkit-line-clamp: 2;[^}]*overflow: hidden;/);
    expect(CSS).toMatch(/width: clamp\(20px, 14cqi, 26px\); height: clamp\(20px, 14cqi, 26px\);/);
  });
});
