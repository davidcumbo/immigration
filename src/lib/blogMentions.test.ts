import { describe, expect, it } from 'vitest';
import {
  applyBlogMentionAtCaret,
  blogMentionQueryAtCaret,
  blogMentionSegments,
  blogArticlePath,
  resolveBlogMentionRefs,
} from './blogMentions';
import type { BlogMentionCandidate } from './blogMentions';

const article: BlogMentionCandidate = {
  id: 'a1',
  title: 'Guia do NIF',
  slug: 'nif-guide',
  summary: null,
  coverImage: null,
  category: 'Docs',
  token: 'nif-guide',
};

describe('blogMentions', () => {
  it('detects an &query at the caret', () => {
    expect(blogMentionQueryAtCaret('lê &nif', 7)).toEqual({ query: 'nif', start: 3, end: 7 });
    expect(blogMentionQueryAtCaret('lê &', 4)).toEqual({ query: '', start: 3, end: 4 });
    expect(blogMentionQueryAtCaret('lê @maria', 9)).toBeNull();
  });

  it('inserts &slug from an open @ or & query', () => {
    expect(applyBlogMentionAtCaret('lê &ni', 6, 'nif-guide')).toEqual({
      text: 'lê &nif-guide ',
      caret: 14,
    });
    expect(applyBlogMentionAtCaret('lê @ni', 6, 'nif-guide')).toEqual({
      text: 'lê &nif-guide ',
      caret: 14,
    });
  });

  it('resolves and paints registered blog tokens', () => {
    const bySlug = new Map([['nif-guide', article]]);
    expect(resolveBlogMentionRefs('veja &nif-guide', bySlug)).toEqual([
      { articleId: 'a1', slug: 'nif-guide', title: 'Guia do NIF' },
    ]);
    expect(
      blogMentionSegments('veja &nif-guide', [
        { articleId: 'a1', slug: 'nif-guide', title: 'Guia do NIF' },
      ]),
    ).toEqual([
      { kind: 'text', value: 'veja ' },
      {
        kind: 'blog',
        value: 'Guia do NIF',
        articleId: 'a1',
        slug: 'nif-guide',
        title: 'Guia do NIF',
      },
    ]);
    expect(blogArticlePath('nif-guide')).toBe('/blog/nif-guide');
  });
});
