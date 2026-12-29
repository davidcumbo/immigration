import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * What /blog reads, asserted on its source. The list used to bring the whole blog's text on
 * every visit (206 KB for 57 items on 2026-10-06, growing with every article) and write it to
 * the device's persisted cache, though a list never shows an article's body.
 */
const PAGE = readSource('src/pages/BlogPage.tsx');
const listColumns = PAGE.match(/const BLOG_LIST_COLUMNS = '([^']+)'/)?.[1] ?? '';

describe('the blog', () => {
  it('lists everything but the text', () => {
    expect(listColumns.split(', ')).not.toContain('content');
    for (const shown of ['id', 'title', 'slug', 'summary', 'cover_image', 'category', 'is_news', 'author_id']) {
      expect(listColumns.split(', '), shown).toContain(shown);
    }
    expect(PAGE).toContain('.select(BLOG_LIST_COLUMNS)');
    expect(PAGE).toContain("list.eq('is_published', true)");
    expect(PAGE).toContain('author_id.eq.');
    expect(PAGE).toContain("viewerScoped(['blog-posts'], user.id)");
    expect(PAGE).not.toMatch(/from\('blog_posts'\)\s*\.select\('\*'\)/);
  });

  it('reads the opened article\'s text through the edge-cached public endpoint', () => {
    expect(PAGE).toContain("queryKey: ['blog-post-slug', readingSlug]");
    expect(PAGE).toContain('fetchPublicBlogPost(readingSlug as string)');
  });

  it('edits from the article\'s current text, read from the table, never from the cached copy', () => {
    const edit = PAGE.slice(PAGE.indexOf('const openEditModal = async'), PAGE.indexOf('// Insert/update a `blog_posts` row'));
    expect(edit).toContain(".from('blog_posts')");
    expect(edit).toContain(".select('content')");
    expect(edit).toContain("content: current.content || ''");
  });

  it('the author reads what they just saved, not the cached version', () => {
    expect(PAGE).toContain("queryClient.setQueryData(['blog-post-slug', edited.slug]");
  });

  it('a body still on its way is a skeleton; a body that failed says so, in red', () => {
    expect(PAGE).toContain('<ArticleBodySkeleton />');
    expect(PAGE).toMatch(/role="alert" className="text-sm font-semibold text-error">\{t\('articleLoadError'\)/);
  });
});
