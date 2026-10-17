import { describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({ supabase: {} }));

import { SPECIALIST_COLUMNS, summarizeReviews, toSpecialist } from './specialistsDirectory';
import { readSource } from '../test/readSource';

const row = (over: Partial<Parameters<typeof toSpecialist>[0]> = {}) => ({
  id: 'b1',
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

  it('the rating badge is drawn only when there are reviews, black on the blue accent', () => {
    expect(PAGE).toContain('{specialist.rating !== null && (');
    expect(PAGE).toContain('bg-accent text-black');
  });

  // The owner, 2026-10-17: "os cards e o input de pesquisa, como a página de produtos dentro duma
  // categoria"; "aí onde tem o carrinho no card, deve ter o símbolo de verificado (se for especialista
  // verificado)", "deve ser responsivo"; "os especialistas não têm preço, organize de acordo o que aí
  // existe"; and "não mandei editar nada no HIMMIH BUY".
  it('lays out its search and its cards like a category page, with what a specialist has', () => {
    // Its own search and cards: nothing from HIMMIH BUY is imported, so nothing there changes this page.
    expect(PAGE).not.toMatch(/components\/market|market\.css|Market[A-Z]\w*/);
    expect(PAGE).toContain('<SpecialistSearchBar');
    expect(PAGE).toContain('<div role="search" className="specialist-search">');
    expect(PAGE).toContain("<FilterDialog title={t('filters')} triggerLabel={t('filters')}>");
    expect(PAGE).not.toContain('PageFilterBar');
    expect(PAGE).toMatch(/className=\{cn\('specialist-grid transition-opacity'/);
    // The seal only for a verified specialist, in a round glass control at the photo's corner.
    expect(PAGE).toMatch(/\{specialist\.isVerified && \(\s*<span className="ui-control specialist-card-seal">\s*<VerifiedBadge label=\{t\('verified'\)\} \/>/);
    // No price: the name, the category, the place, and the two actions the directory always had.
    expect(PAGE).not.toMatch(/price/i);
    expect(PAGE).toContain('className="specialist-card-name"');
    expect(PAGE).toContain('{specialist.location && (');
    expect(PAGE).toContain("recordRecEvent({ type: 'booking_start', kind: 'specialist', id: specialist.id }, 'specialists');");
    expect(PAGE).toContain("{t('bookConsultation')}");
    expect(PAGE).toContain("<Link to={`${href}?tab=menu`}");
    const CSS = readSource('src/components/specialists/specialists.css');
    expect(CSS).not.toMatch(/\.market-/);
    expect(CSS).toMatch(/\.specialist-card \{\s*container-type: inline-size;/);
    expect(CSS).toMatch(/width: clamp\(32px, 21cqi, 38px\);/);
    // Black, bold letters on the blue (AGENTS.md).
    expect(CSS).toMatch(/\.specialist-card-book \{ border: 0; color: #000000; background: #1d9bf0; \}/);
  });
});
