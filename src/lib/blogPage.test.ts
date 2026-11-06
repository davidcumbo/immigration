import { describe, expect, it } from 'vitest';
import {
  absoluteImageUrl,
  articleBodyHtml,
  articleDescription,
  blogArticlePath,
  buildBlogHeadSeo,
  detectArticleLang,
  isBlogSlug,
  parseBlogArticle,
  renderBlogArticlePage,
} from './blogPage';

const INDEX_HTML = [
  '<!doctype html>',
  '<html lang="pt">',
  '  <head>',
  '    <title>HIMMIH TRIP — home</title>',
  '    <meta name="description" content="home description" />',
  '    <link rel="canonical" href="https://immitrip.com/" />',
  '    <meta property="og:title" content="home" />',
  '    <meta property="og:description" content="home" />',
  '    <meta property="og:image" content="https://immitrip.com/og/himmih.png" />',
  '    <meta property="og:url" content="https://immitrip.com/" />',
  '    <meta property="og:locale" content="pt_PT" />',
  '    <meta property="og:type" content="website" />',
  '    <meta name="twitter:title" content="home" />',
  '    <meta name="twitter:description" content="home" />',
  '    <meta name="twitter:image" content="https://immitrip.com/og/himmih.png" />',
  '  </head>',
  '  <body>',
  '    <div id="root"></div>',
  '  </body>',
  '</html>',
].join('\n');

const ROW = {
  id: 'b1',
  slug: 'angola-to-portugal-visa-options',
  title: 'Angola to Portugal: the visa options you have',
  content: '# Overview\n\nThe visa that you need depends on the reason for your move and the time that you plan to stay.\n\n- Work visa\n- Study visa\n\n1. Gather the documents\n2. Book the appointment\n\n> Check the official site before you pay.',
  summary: 'The main visa routes from Angola to Portugal, and what each one asks of you.',
  cover_image: 'https://images.example.com/cover.jpg',
  category: 'Vistos',
  author_name: 'Ana Costa',
  read_time: '6 min',
  created_at: '2026-03-02T10:00:00Z',
};

const article = () => parseBlogArticle(ROW)!;

describe('slugs', () => {
  it('accepts the platform slugs and nothing else', () => {
    expect(isBlogSlug('angola-to-portugal-visa-options')).toBe(true);
    expect(isBlogSlug('o-brasil-mtkrk30z')).toBe(true);
    for (const bad of ['', 'A-b', 'a b', 'a/b', '../x', 'a--b', '-a', 'a-', 'x'.repeat(201), 42, null, undefined]) {
      expect(isBlogSlug(bad)).toBe(false);
    }
  });

  it('builds the path of an article', () => {
    expect(blogArticlePath('a-b')).toBe('/blog/a-b');
  });
});

describe('parseBlogArticle', () => {
  it('reads a public answer', () => {
    expect(article()).toMatchObject({ slug: ROW.slug, title: ROW.title, category: 'Vistos', publishedAt: '2026-03-02T10:00:00.000Z' });
  });

  it('is null for anything that is not an article, and never throws', () => {
    for (const bad of [null, undefined, 'x', 5, [], {}, { ...ROW, slug: 'Bad Slug' }, { ...ROW, title: '  ' }, { ...ROW, content: '' }]) {
      expect(parseBlogArticle(bad)).toBeNull();
    }
  });

  it('drops a date that is not one', () => {
    expect(parseBlogArticle({ ...ROW, created_at: 'tomorrow-ish' })!.publishedAt).toBeNull();
  });
});

describe('detectArticleLang', () => {
  it('reads the language from the words', () => {
    expect(detectArticleLang('The visa that you need depends on the reason for your move and the time that you plan to stay in the country.')).toBe('en');
    expect(detectArticleLang('O visto que precisa depende do motivo da sua mudança e do tempo que pretende ficar no país, com os documentos certos.')).toBe('pt');
    expect(detectArticleLang('Le visa dont vous avez besoin dépend de la raison de votre départ et de la durée du séjour dans le pays pour les familles.')).toBe('fr');
    expect(detectArticleLang('El visado que necesita depende del motivo de su traslado y del tiempo que piensa quedarse en el país con los documentos.')).toBe('es');
    expect(detectArticleLang('Viza unayohitaji inategemea sababu ya kuhama kwako na muda ambao unapanga kukaa katika nchi hiyo pamoja na familia yako.')).toBe('sw');
  });

  it('falls back to Portuguese when there is too little to tell', () => {
    expect(detectArticleLang('Hello there')).toBe('pt');
    expect(detectArticleLang('')).toBe('pt');
  });
});

describe('head', () => {
  it('gives the article its own canonical, title, description and card', () => {
    const seo = buildBlogHeadSeo(article());
    expect(seo.canonical).toBe('https://immitrip.com/blog/angola-to-portugal-visa-options');
    expect(seo.title).toBe('Angola to Portugal: the visa options you have | HIMMIH TRIP');
    expect(seo.description).toBe(ROW.summary);
    expect(seo.imageUrl).toBe('https://images.example.com/cover.jpg');
    expect(seo.lang).toBe('en');
    expect(seo.ogLocale).toBe('en_US');
  });

  it('describes with the first real paragraph when there is no summary, in at most 160 characters', () => {
    const description = articleDescription({ ...article(), summary: null });
    expect(description.startsWith('The visa that you need depends')).toBe(true);
    expect(description.length).toBeLessThanOrEqual(160);
    expect(articleDescription({ ...article(), summary: 'x'.repeat(400) }).length).toBeLessThanOrEqual(160);
  });

  it('writes a schema.org Article with a breadcrumb', () => {
    const graph = (buildBlogHeadSeo(article()).jsonLd as { '@graph': Array<Record<string, unknown>> })['@graph'];
    const found = graph.find((node) => node['@type'] === 'Article')!;
    expect(found).toMatchObject({
      headline: ROW.title,
      datePublished: '2026-03-02T10:00:00.000Z',
      author: { '@type': 'Person', name: 'Ana Costa' },
      mainEntityOfPage: { '@id': 'https://immitrip.com/blog/angola-to-portugal-visa-options' },
    });
    expect(graph.find((node) => node['@type'] === 'BreadcrumbList')).toBeTruthy();
  });

  it('shares the platform card when the cover is not an https image', () => {
    expect(absoluteImageUrl('http://insecure.example/x.jpg')).toBeNull();
    expect(absoluteImageUrl('javascript:alert(1)')).toBeNull();
    expect(absoluteImageUrl('/blog-covers/x.jpg')).toBe('https://immitrip.com/blog-covers/x.jpg');
    expect(buildBlogHeadSeo({ ...article(), coverImage: 'data:image/png;base64,AAAA' }).imageUrl).toBe('https://immitrip.com/og/himmih.png');
  });
});

describe('body', () => {
  it('draws the shapes the page draws, with one h1 left to the title', () => {
    const html = articleBodyHtml(ROW.content);
    expect(html).toContain('<h2>Overview</h2>');
    expect(html).toContain('<ul><li>Work visa</li><li>Study visa</li></ul>');
    expect(html).toContain('<ol><li>Gather the documents</li><li>Book the appointment</li></ol>');
    expect(html).toContain('<blockquote>Check the official site before you pay.</blockquote>');
    expect(html).not.toContain('<h1>');
  });

  it('never lets member-written text become markup', () => {
    const html = articleBodyHtml('<script>alert(1)</script>\n\n- <img src=x onerror=alert(1)>\n\n> "quoted" & <b>bold</b>');
    expect(html).not.toMatch(/<script|<img|<b>/);
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&amp;');
  });
});

describe('the static page', () => {
  it('turns index.html into the article page, once for every part of the head', () => {
    const html = renderBlogArticlePage(INDEX_HTML, article());
    expect(html).toContain('<html lang="en" data-seo-page>');
    expect(html).toContain('<title>Angola to Portugal: the visa options you have | HIMMIH TRIP</title>');
    expect(html).toContain('<link rel="canonical" href="https://immitrip.com/blog/angola-to-portugal-visa-options" />');
    expect(html).toContain('<meta property="og:type" content="article" />');
    expect(html).not.toContain('content="website"');
    expect(html).toContain('"@type":"Article"');
    expect(html.match(/id="seo-static"/g)).toHaveLength(1);
    expect(html.match(/<h1>/g)).toHaveLength(1);
    expect(html.indexOf('id="seo-static"')).toBeLessThan(html.indexOf('<div id="root"></div>'));
    expect(html).not.toContain('https://immitrip.com/" />\n    <meta property="og:title"');
  });

  it('escapes a title that tries to break out of the head', () => {
    const hostile = parseBlogArticle({ ...ROW, title: 'A "quote" </title><script>alert(1)</script>' })!;
    const html = renderBlogArticlePage(INDEX_HTML, hostile);
    expect(html).not.toMatch(/<script>alert/);
    expect(html).not.toContain('</title><script');
  });

  it('keeps JSON-LD from closing its own script tag', () => {
    const hostile = parseBlogArticle({ ...ROW, summary: 'x </script><script>alert(1)</script>' })!;
    const html = renderBlogArticlePage(INDEX_HTML, hostile);
    expect(html).not.toContain('</script><script>alert');
  });

  it('fails loudly when index.html no longer has the shape it expects', () => {
    expect(() => renderBlogArticlePage(INDEX_HTML.replace('<div id="root"></div>', ''), article())).toThrow(/div id="root"/);
    expect(() => renderBlogArticlePage(INDEX_HTML.replace('<html lang="pt">', '<html lang="en">'), article())).toThrow(/html lang/);
  });
});
