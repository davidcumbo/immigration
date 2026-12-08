/**
 * Writes the static HTML of /about, /terms, /privacy, /cookies and /accessibility into the build:
 *
 *   tsx scripts/prerender-static-pages.ts dist
 *
 * Run after `vite build` (package.json: build, build:web, pages:deploy, cf:deploy). It reads the
 * built dist/index.html, so each page keeps the hashed bundles of that build, and writes
 * dist/about.html, dist/terms.html, ... — Cloudflare serves /about from about.html. Each file is
 * index.html with the page's own head (title, description, canonical, Open Graph, twitter:* card
 * tags, JSON-LD) and its whole article in the body; see src/lib/staticPages.ts for how and why.
 *
 * It fails (non-zero) rather than write a page with the wrong head: an index.html that no longer
 * matches what the transform expects, a missing stylesheet, or a missing public/seo-static.js.
 */
import { access, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildStaticPages } from '../src/lib/staticPages';
import { CREATOR_EDUCATION } from '../src/content/creatorEducation';
import { buildCreatorEducationStaticPage } from '../src/lib/creatorEducationSeo';
import {
  buildAdsEducationStaticPage,
  buildBusinessEducationStaticPage,
} from '../src/lib/productEducationSeo';

async function main(): Promise<void> {
  const distDir = path.resolve(process.argv[2] ?? 'dist');
  const indexHtml = await readFile(path.join(distDir, 'index.html'), 'utf8');
  const css = await readFile(path.resolve('src/components/legal/legal.css'), 'utf8');
  await access(path.join(distDir, 'seo-static.js'));

  const pages = buildStaticPages({ indexHtml, css, year: new Date().getUTCFullYear() });
  for (const { fileName, html } of pages) {
    await writeFile(path.join(distDir, fileName), html);
    console.log(`prerender: ${path.join(path.basename(distDir), fileName)} (${Math.round(html.length / 1024)} KB)`);
  }

  const creatorEducationHtml = buildCreatorEducationStaticPage(indexHtml, CREATOR_EDUCATION.pt);
  await writeFile(path.join(distDir, 'creator-education.html'), creatorEducationHtml);
  console.log(
    `prerender: ${path.join(path.basename(distDir), 'creator-education.html')} (${Math.round(creatorEducationHtml.length / 1024)} KB)`,
  );

  const businessEducationHtml = buildBusinessEducationStaticPage(indexHtml);
  await writeFile(path.join(distDir, 'business-education.html'), businessEducationHtml);
  console.log(
    `prerender: ${path.join(path.basename(distDir), 'business-education.html')} (${Math.round(businessEducationHtml.length / 1024)} KB)`,
  );

  const adsEducationHtml = buildAdsEducationStaticPage(indexHtml);
  await writeFile(path.join(distDir, 'ads-education.html'), adsEducationHtml);
  console.log(
    `prerender: ${path.join(path.basename(distDir), 'ads-education.html')} (${Math.round(adsEducationHtml.length / 1024)} KB)`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
